// SPDX-License-Identifier: Apache-2.0
// Perkules dual-spec Streamable HTTP MCP endpoint (/mcp) and RFC 9728 protected-resource card.

import {
  ALLOWED_AI_CLIENTS,
  CO_BRAND_LINE,
  type HubConfig,
  SAVINGS_TIERS,
  SERVICE_VERSION,
  computeSavingsVault,
  detectTraps,
  readBoundedText,
} from './domain.ts';
import { getHubConfig, getPerk, listPerks, type WorkerEnv } from './db.ts';
import { DEFAULT_MCP_URL, validateSafeMcpEndpoint } from '../../mcp/surfaces.ts';
import {
  DISCLOSURE,
  PERKULES_MCP_TOOLS,
  REGISTRY_NAMESPACE,
  SUPPORTED_PROTOCOL_VERSIONS,
  buildProtectedResourceMetadata,
  buildProtocolResponseHeaders,
  buildResponseMeta,
  buildServerDiscoverResult,
  extractMcpParamHeaders,
  extractRequestProtocolMetadata,
  negotiateProtocolVersion,
} from '../../mcp/core.ts';

export const MCP_TOOLS = PERKULES_MCP_TOOLS;

export const MCP_CORS_HEADERS: Readonly<Record<string, string>> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Accept, MCP-Protocol-Version, Mcp-Method, Mcp-Name, Authorization, X-Mcp-Header',
  'Access-Control-Expose-Headers': 'MCP-Protocol-Version, X-Perkules-Disclosure',
};

export function resolveSafeMcpUrl(env: WorkerEnv, requestUrl?: string): string {
  if (env.SITE_URL) {
    try {
      const candidate = `${env.SITE_URL.trim().replace(/\/+$/, '')}/mcp`;
      return validateSafeMcpEndpoint(candidate).toString();
    } catch {
      // fall through
    }
  }
  if (requestUrl) {
    try {
      const u = new URL(requestUrl);
      const candidate = `${u.origin}/mcp`;
      return validateSafeMcpEndpoint(candidate).toString();
    } catch {
      // fall through
    }
  }
  return DEFAULT_MCP_URL;
}

export function buildMcpCard(env: WorkerEnv, hubConfig?: HubConfig, requestUrl?: string): Record<string, unknown> {
  const mcpUrl = resolveSafeMcpUrl(env, requestUrl);
  return {
    service: 'perkules',
    registry_namespace: REGISTRY_NAMESPACE,
    version: SERVICE_VERSION,
    community: hubConfig?.hubName ?? env.COMMUNITY_NAME ?? 'Community Perks Hub',
    topic: hubConfig?.topic ?? env.HUB_TOPIC ?? '',
    co_brand_line: CO_BRAND_LINE,
    disclosure: DISCLOSURE,
    vault_mode: hubConfig?.vaultMode ?? 'dollar',
    mcp_protocol_version: env.MCP_PROTOCOL_VERSION || SUPPORTED_PROTOCOL_VERSIONS[0],
    supported_protocol_versions: [...SUPPORTED_PROTOCOL_VERSIONS],
    mcp_endpoint: mcpUrl,
    oauth_protected_resource: `${new URL(mcpUrl).origin}/.well-known/oauth-protected-resource`,
    stack: ['GitHub', 'Cloudflare Workers + D1', 'Dual-Spec MCP'],
    privacy: {
      member_redemption_codes_exposed: false,
    },
    savings_tiers: hubConfig?.tiers ?? SAVINGS_TIERS,
    tools: MCP_TOOLS.map((t) => ({ name: t.name, title: t.title, annotations: t.annotations })),
    allowed_ai_clients: ALLOWED_AI_CLIENTS,
  };
}

export function buildOAuthProtectedResourceResponse(
  env: WorkerEnv,
  hubConfig?: HubConfig,
  requestUrl?: string
): Response {
  const resourceUrl = resolveSafeMcpUrl(env, requestUrl);
  const metadata = buildProtectedResourceMetadata({
    resourceUrl,
    hubName: hubConfig?.hubName ?? env.COMMUNITY_NAME,
  });
  return new Response(JSON.stringify(metadata, null, 2), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=300',
      ...MCP_CORS_HEADERS,
    },
  });
}

function rpcOk(
  id: unknown,
  result: unknown,
  headers: Readonly<Record<string, string>>
): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: id ?? null, result }), {
    status: 200,
    headers: { ...headers, ...MCP_CORS_HEADERS },
  });
}

function rpcError(
  id: unknown,
  code: number,
  message: string,
  headers: Readonly<Record<string, string>>,
  httpStatus = 200,
  data?: unknown
): Response {
  const errObj = data === undefined ? { code, message } : { code, message, data };
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: id ?? null, error: errObj }), {
    status: httpStatus,
    headers: { ...headers, ...MCP_CORS_HEADERS },
  });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export async function handleMcpPost(
  request: Request,
  env: WorkerEnv,
  existingHubConfig?: HubConfig
): Promise<Response> {
  const headerVersion = request.headers.get('MCP-Protocol-Version');
  const mcpParams = extractMcpParamHeaders(request.headers);
  const defaultHeaders = buildProtocolResponseHeaders(SUPPORTED_PROTOCOL_VERSIONS[0], mcpParams);

  const bodyResult = await readBoundedText(request);
  if (!bodyResult.ok) {
    return rpcError(null, -32600, bodyResult.error, defaultHeaders, bodyResult.status);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyResult.text);
  } catch {
    return rpcError(null, -32700, 'Parse error', defaultHeaders, 400);
  }
  if (!isPlainObject(parsed)) {
    return rpcError(null, -32600, 'Invalid Request', defaultHeaders, 400);
  }

  const meta = extractRequestProtocolMetadata(parsed, headerVersion);
  const respHeaders = buildProtocolResponseHeaders(meta.resolvedVersion, mcpParams);

  if (meta.source === 'header' && !meta.supported) {
    return rpcError(
      parsed.id ?? null,
      -32022,
      `Unsupported MCP-Protocol-Version: ${meta.requestedVersion}`,
      respHeaders,
      400,
      {
        requested: meta.requestedVersion,
        supported: [...SUPPORTED_PROTOCOL_VERSIONS],
      }
    );
  }

  const method = typeof parsed.method === 'string' ? parsed.method : '';
  if (!method) {
    return rpcError(parsed.id ?? null, -32600, 'Invalid Request', respHeaders, 400);
  }

  if (!('id' in parsed) || method.startsWith('notifications/')) {
    return new Response(null, { status: 202, headers: { ...respHeaders, ...MCP_CORS_HEADERS } });
  }

  const id = parsed.id ?? null;
  const params = isPlainObject(parsed.params) ? parsed.params : {};
  const hubConfig = existingHubConfig ?? (await getHubConfig(env.DB, env));

  if (method === 'server/discover') {
    const discoverResult = buildServerDiscoverResult({
      meta,
      hubName: hubConfig.hubName,
      topic: hubConfig.topic,
      version: SERVICE_VERSION,
    });
    const discoverHeaders = buildProtocolResponseHeaders(
      meta.source === 'default' ? '2026-07-28' : meta.resolvedVersion,
      mcpParams
    );
    return rpcOk(id, discoverResult, discoverHeaders);
  }

  if (method === 'initialize') {
    const requestedInit = params.protocolVersion ?? meta.requestedVersion ?? env.MCP_PROTOCOL_VERSION ?? '2025-06-18';
    const negotiated = negotiateProtocolVersion(requestedInit);
    const initHeaders = buildProtocolResponseHeaders(negotiated, mcpParams);
    return rpcOk(
      id,
      {
        protocolVersion: negotiated,
        serverInfo: {
          name: 'perkules',
          title: `Perkules (${hubConfig.hubName})`,
          version: SERVICE_VERSION,
        },
        capabilities: { tools: { listChanged: false } },
        instructions: DISCLOSURE,
        _meta: buildResponseMeta(meta, negotiated),
      },
      initHeaders
    );
  }

  if (method === 'ping') {
    return rpcOk(id, { _meta: buildResponseMeta(meta) }, respHeaders);
  }

  if (method === 'tools/list') {
    return rpcOk(id, { tools: MCP_TOOLS, _meta: buildResponseMeta(meta) }, respHeaders);
  }

  if (method === 'tools/call') {
    const name = typeof params.name === 'string' ? params.name : '';
    const args = isPlainObject(params.arguments) ? params.arguments : {};
    const responseMeta = buildResponseMeta(meta);

    if (name === 'list_perks') {
      const perks = await listPerks(env.DB, {
        bucket: typeof args.bucket === 'string' ? args.bucket : undefined,
        category: typeof args.category === 'string' ? args.category : undefined,
        includeExclusiveCode: false,
      });
      const payload = { perks };
      return rpcOk(
        id,
        { content: [{ type: 'text', text: JSON.stringify(payload) }], structuredContent: payload, _meta: responseMeta },
        respHeaders
      );
    }

    if (name === 'check_perk_traps') {
      const perkId = typeof args.id === 'string' ? args.id.trim() : '';
      if (!perkId) return rpcError(id, -32602, 'id is required', respHeaders);
      const perk = await getPerk(env.DB, perkId, false);
      if (!perk) return rpcError(id, -32602, `Unknown perk: ${perkId}`, respHeaders);
      const payload = { perk, warnings: detectTraps(perk) };
      return rpcOk(
        id,
        { content: [{ type: 'text', text: JSON.stringify(payload) }], structuredContent: payload, _meta: responseMeta },
        respHeaders
      );
    }

    if (name === 'compare_perks') {
      const rawIds = Array.isArray(args.ids) ? args.ids.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : [];
      const uniqueIds = [...new Set(rawIds.map((x) => x.trim()))];
      if (uniqueIds.length < 2 || uniqueIds.length > 10) {
        return rpcError(id, -32602, 'ids must contain 2 to 10 distinct perk identifiers', respHeaders);
      }
      const rows = await Promise.all(uniqueIds.map((pid) => getPerk(env.DB, pid, false)));
      const found = rows.filter((p): p is NonNullable<typeof p> => p !== null);
      const missingIds = uniqueIds.filter((_, idx) => rows[idx] === null);
      const payload = {
        disclosure: DISCLOSURE,
        comparedCount: found.length,
        missingIds,
        comparisons: found.map((p) => ({
          id: p.id,
          provider: p.provider,
          program: p.program,
          bucket: p.bucket,
          category: p.category,
          creditFirstUsd: p.creditFirstUsd,
          creditMaxUsd: p.creditMaxUsd,
          amountNote: p.amountNote,
          eligibility: p.eligibility,
          traps: p.traps,
          warnings: detectTraps(p),
          applyUrl: p.applyUrl,
          sourceUrl: p.sourceUrl,
          checkedAt: p.checkedAt,
        })),
      };
      return rpcOk(
        id,
        { content: [{ type: 'text', text: JSON.stringify(payload) }], structuredContent: payload, _meta: responseMeta },
        respHeaders
      );
    }

    if (name === 'match_perks' || name === 'get_savings_summary') {
      if (
        typeof args.incorporated !== 'boolean' ||
        typeof args.companyAgeYears !== 'number' ||
        typeof args.hasPartnerOrFunding !== 'boolean'
      ) {
        return rpcError(id, -32602, 'incorporated, companyAgeYears, and hasPartnerOrFunding are required', respHeaders);
      }
      const perks = await listPerks(env.DB, { includeExclusiveCode: false });
      const vault = computeSavingsVault(
        perks,
        {
          incorporated: args.incorporated,
          companyAgeYears: args.companyAgeYears,
          hasPartnerOrFunding: args.hasPartnerOrFunding,
          memberVerified: false,
        },
        { vaultMode: hubConfig.vaultMode, tiers: hubConfig.tiers }
      );
      const payload =
        name === 'get_savings_summary'
          ? {
              vaultMode: vault.vaultMode,
              tier: vault.tier,
              matchedCount: vault.matchedCount,
              checkCount: vault.checkCount,
              ineligibleCount: vault.ineligibleCount,
              eligibleMaxUsd: vault.eligibleMaxUsd,
              potentialMaxUsd: vault.potentialMaxUsd,
            }
          : vault;
      return rpcOk(
        id,
        { content: [{ type: 'text', text: JSON.stringify(payload) }], structuredContent: payload, _meta: responseMeta },
        respHeaders
      );
    }

    return rpcError(id, -32602, `Unknown tool: ${name}`, respHeaders);
  }

  return rpcError(id, -32601, `Method not found: ${method}`, respHeaders);
}
