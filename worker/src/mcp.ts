// SPDX-License-Identifier: Apache-2.0
// Perkules Streamable HTTP MCP discovery (GET /mcp) and read-only public-redacted JSON-RPC 2.0 handler.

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

export const MCP_TOOLS = [
  {
    name: 'list_perks',
    description: 'List active startup and community perks with public trap notes and credit caps.',
    inputSchema: {
      type: 'object',
      properties: {
        bucket: { type: 'string', description: 'Dynamic bucket slug (e.g. open-source, incorporated).' },
        category: { type: 'string', description: 'Dynamic category slug (e.g. ci-cd, cloud-gpu).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'match_perks',
    description: 'Evaluate which active perks match a company incorporation, age, and partner status.',
    inputSchema: {
      type: 'object',
      required: ['incorporated', 'companyAgeYears', 'hasPartnerOrFunding'],
      properties: {
        incorporated: { type: 'boolean' },
        companyAgeYears: { type: 'number', minimum: 0, maximum: 50 },
        hasPartnerOrFunding: { type: 'boolean' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'check_perk_traps',
    description: 'Inspect card-required, expiry, overage, and partner traps for one perk by id.',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_savings_summary',
    description: 'Compute Savings Vault tier and total potential USD cap for a startup profile.',
    inputSchema: {
      type: 'object',
      required: ['incorporated', 'companyAgeYears', 'hasPartnerOrFunding'],
      properties: {
        incorporated: { type: 'boolean' },
        companyAgeYears: { type: 'number', minimum: 0, maximum: 50 },
        hasPartnerOrFunding: { type: 'boolean' },
      },
      additionalProperties: false,
    },
  },
] as const;

export function buildMcpCard(env: WorkerEnv, hubConfig?: HubConfig): Record<string, unknown> {
  const siteUrl = (env.SITE_URL || 'https://perks.example.org').replace(/\/+$/, '');
  return {
    service: 'perkules',
    version: SERVICE_VERSION,
    community: hubConfig?.hubName ?? env.COMMUNITY_NAME ?? 'Community Perks Hub',
    topic: hubConfig?.topic ?? env.HUB_TOPIC ?? '',
    co_brand_line: CO_BRAND_LINE,
    vault_mode: hubConfig?.vaultMode ?? 'dollar',
    mcp_protocol_version: env.MCP_PROTOCOL_VERSION || '2025-06-18',
    mcp_endpoint: `${siteUrl}/mcp`,
    stack: ['GitHub', 'Cloudflare Workers + D1', 'AI Desktop MCP'],
    privacy: {
      member_redemption_codes_exposed: false,
    },
    savings_tiers: hubConfig?.tiers ?? SAVINGS_TIERS,
    tools: MCP_TOOLS.map((t) => t.name),
    allowed_ai_clients: ALLOWED_AI_CLIENTS,
  };
}

function rpcOk(id: unknown, result: unknown): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: id ?? null, result }), {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function rpcError(id: unknown, code: number, message: string, httpStatus = 200): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: id ?? null, error: { code, message } }), {
    status: httpStatus,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export async function handleMcpPost(request: Request, env: WorkerEnv): Promise<Response> {
  const bodyResult = await readBoundedText(request);
  if (!bodyResult.ok) return rpcError(null, -32600, bodyResult.error, bodyResult.status);

  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyResult.text);
  } catch {
    return rpcError(null, -32700, 'Parse error', 400);
  }
  if (!isPlainObject(parsed)) return rpcError(null, -32600, 'Invalid Request', 400);

  const id = parsed.id ?? null;
  const method = typeof parsed.method === 'string' ? parsed.method : '';
  if (!method) return rpcError(id, -32600, 'Invalid Request', 400);

  if (method === 'initialize') {
    return rpcOk(id, {
      protocolVersion: env.MCP_PROTOCOL_VERSION || '2025-06-18',
      serverInfo: { name: 'perkules', version: SERVICE_VERSION },
      capabilities: { tools: {} },
    });
  }

  if (method === 'tools/list') {
    return rpcOk(id, { tools: MCP_TOOLS });
  }

  if (method === 'tools/call') {
    const params = isPlainObject(parsed.params) ? parsed.params : {};
    const name = typeof params.name === 'string' ? params.name : '';
    const args = isPlainObject(params.arguments) ? params.arguments : {};

    if (name === 'list_perks') {
      const perks = await listPerks(env.DB, {
        bucket: typeof args.bucket === 'string' ? args.bucket : undefined,
        category: typeof args.category === 'string' ? args.category : undefined,
        includeExclusiveCode: false,
      });
      return rpcOk(id, { content: [{ type: 'text', text: JSON.stringify({ perks }) }] });
    }

    if (name === 'check_perk_traps') {
      const perkId = typeof args.id === 'string' ? args.id.trim() : '';
      if (!perkId) return rpcError(id, -32602, 'id is required');
      const perk = await getPerk(env.DB, perkId, false);
      if (!perk) return rpcError(id, -32602, `Unknown perk: ${perkId}`);
      return rpcOk(id, {
        content: [{ type: 'text', text: JSON.stringify({ perk, warnings: detectTraps(perk) }) }],
      });
    }

    if (name === 'match_perks' || name === 'get_savings_summary') {
      if (
        typeof args.incorporated !== 'boolean' ||
        typeof args.companyAgeYears !== 'number' ||
        typeof args.hasPartnerOrFunding !== 'boolean'
      ) {
        return rpcError(id, -32602, 'incorporated, companyAgeYears, and hasPartnerOrFunding are required');
      }
      const [perks, hubConfig] = await Promise.all([
        listPerks(env.DB, { includeExclusiveCode: false }),
        getHubConfig(env.DB, env),
      ]);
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
              tier: vault.tier,
              matchedCount: vault.matchedCount,
              checkCount: vault.checkCount,
              ineligibleCount: vault.ineligibleCount,
              eligibleMaxUsd: vault.eligibleMaxUsd,
              potentialMaxUsd: vault.potentialMaxUsd,
            }
          : vault;
      return rpcOk(id, { content: [{ type: 'text', text: JSON.stringify(payload) }] });
    }

    return rpcError(id, -32602, `Unknown tool: ${name}`);
  }

  return rpcError(id, -32601, `Method not found: ${method}`);
}
