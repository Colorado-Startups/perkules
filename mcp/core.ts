// SPDX-License-Identifier: Apache-2.0
// Pure dual-spec MCP core (2026-07-28 stateless server/discover + 2025-06-18 initialize),
// RFC 9728 OAuth Protected Resource metadata helper, and 5 read-only annotated Perkules tools.
// Zero Node builtins or import.meta.url so Cloudflare Workers and Node scripts share one module.

import { AI_SURFACE_IDS, DEFAULT_MCP_URL, validateSafeMcpEndpoint } from './surfaces.ts';

export const REGISTRY_NAMESPACE = 'io.github.Colorado-Startups/perkules' as const;

export const DISCLOSURE =
  'Perkules is an open-source topic-first perks hub and AI agent run by its community maintainer on Cloudflare Free Edge with zero plaintext redemption codes exposed.' as const;

export const SUPPORTED_PROTOCOL_VERSIONS = ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26'] as const;
export type ProtocolVersion = (typeof SUPPORTED_PROTOCOL_VERSIONS)[number];

export interface ToolDefinition {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly annotations: {
    readonly readOnlyHint: true;
    readonly destructiveHint: false;
    readonly idempotentHint: true;
    readonly openWorldHint: false;
  };
  readonly inputSchema: {
    readonly type: 'object';
    readonly additionalProperties: false;
    readonly properties: Readonly<Record<string, unknown>>;
    readonly required?: readonly string[];
  };
}

export const PERKULES_MCP_TOOLS: readonly ToolDefinition[] = [
  {
    name: 'list_perks',
    title: 'List Perks',
    description: 'List active community or topic perks with public trap notes and credit caps.',
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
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
    title: 'Match Perks',
    description: 'Evaluate which active perks match incorporation, age, and partner status.',
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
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
    title: 'Check Perk Traps',
    description: 'Inspect card-required, expiry, overage billing, and model-training traps for one perk by id.',
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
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
    title: 'Get Savings Summary',
    description: 'Compute Savings Vault tier and total potential cap (dollar or count mode) for a profile.',
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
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
    name: 'compare_perks',
    title: 'Compare Perks',
    description: 'Compare credit amounts, eligibility rules, and trap warnings side by side for 2 to 10 perk IDs.',
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      required: ['ids'],
      properties: {
        ids: {
          type: 'array',
          minItems: 2,
          maxItems: 10,
          items: { type: 'string' },
          description: 'Two or more perk IDs to compare side by side.',
        },
      },
      additionalProperties: false,
    },
  },
];

export interface RequestProtocolMetadata {
  readonly requestedVersion: string | null;
  readonly resolvedVersion: ProtocolVersion;
  readonly supported: boolean;
  readonly source: 'header' | 'meta' | 'params' | 'default';
}

export interface ProtectedResourceMetadata {
  readonly resource: string;
  readonly authorization_servers?: readonly string[];
  readonly scopes_supported?: readonly string[];
  readonly bearer_methods_supported?: readonly ['header'];
  readonly resource_name: string;
  readonly resource_documentation: string;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

export function isProtocolVersion(value: unknown): value is ProtocolVersion {
  return typeof value === 'string' && (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(value);
}

export function negotiateProtocolVersion(requested?: unknown): ProtocolVersion {
  return isProtocolVersion(requested) ? requested : SUPPORTED_PROTOCOL_VERSIONS[0];
}

export function extractRequestProtocolMetadata(raw: unknown, headerVersion?: string | null): RequestProtocolMetadata {
  const trimmedHeader = typeof headerVersion === 'string' ? headerVersion.trim() : '';
  if (trimmedHeader) {
    return {
      requestedVersion: trimmedHeader,
      resolvedVersion: negotiateProtocolVersion(trimmedHeader),
      supported: isProtocolVersion(trimmedHeader),
      source: 'header',
    };
  }

  if (isPlainObject(raw)) {
    const params = isPlainObject(raw.params) ? raw.params : undefined;
    const paramsMeta = params && isPlainObject(params._meta) ? params._meta : undefined;
    const topMeta = isPlainObject(raw._meta) ? raw._meta : undefined;

    for (const candidate of [
      paramsMeta?.['io.modelcontextprotocol/protocolVersion'],
      paramsMeta?.protocolVersion,
      topMeta?.['io.modelcontextprotocol/protocolVersion'],
      topMeta?.protocolVersion,
    ]) {
      if (typeof candidate === 'string' && candidate.trim()) {
        const reqVer = candidate.trim();
        return {
          requestedVersion: reqVer,
          resolvedVersion: negotiateProtocolVersion(reqVer),
          supported: isProtocolVersion(reqVer),
          source: 'meta',
        };
      }
    }

    if (typeof params?.protocolVersion === 'string' && params.protocolVersion.trim()) {
      const reqVer = params.protocolVersion.trim();
      return {
        requestedVersion: reqVer,
        resolvedVersion: negotiateProtocolVersion(reqVer),
        supported: isProtocolVersion(reqVer),
        source: 'params',
      };
    }
  }

  return {
    requestedVersion: null,
    resolvedVersion: SUPPORTED_PROTOCOL_VERSIONS[0],
    supported: true,
    source: 'default',
  };
}

const RESERVED_HEADER_NAMES = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'proxy-authorization',
  'x-api-key',
  'x-auth-token',
  'x-csrf-token',
  'x-session-id',
  'host',
  'connection',
  'transfer-encoding',
]);

function sanitizeParamKey(rawKey: string): string {
  return rawKey.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
}

function sanitizeParamValue(rawVal: string): string {
  return rawVal.replace(/[\r\n\0]/g, '').trim().slice(0, 128);
}

/**
 * Extracts Mcp-Param-* request headers and optional safe `x-mcp-header` forwarding hints
 * (`x-mcp-header: key=val` or `key`) without forwarding credentials or secrets.
 */
export function extractMcpParamHeaders(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (lower.startsWith('mcp-param-')) {
      const paramName = sanitizeParamKey(lower.slice('mcp-param-'.length));
      const cleanVal = sanitizeParamValue(value);
      if (paramName && !RESERVED_HEADER_NAMES.has(paramName) && cleanVal) {
        out[`Mcp-Param-${paramName}`] = cleanVal;
      }
    }
  });

  const forwardedRaw = headers.get('x-mcp-header');
  if (forwardedRaw) {
    for (const part of forwardedRaw.split(',')) {
      const idx = part.indexOf('=');
      if (idx > 0) {
        const cleanKey = sanitizeParamKey(part.slice(0, idx));
        const cleanVal = sanitizeParamValue(part.slice(idx + 1));
        if (cleanKey && !RESERVED_HEADER_NAMES.has(cleanKey) && cleanVal) {
          out[`Mcp-Param-${cleanKey}`] = cleanVal;
        }
      } else {
        const cleanKey = sanitizeParamKey(part);
        if (cleanKey && !RESERVED_HEADER_NAMES.has(cleanKey)) {
          const headerVal = headers.get(cleanKey);
          const cleanVal = headerVal ? sanitizeParamValue(headerVal) : '';
          if (cleanVal) {
            out[`Mcp-Param-${cleanKey}`] = cleanVal;
          }
        }
      }
    }
  }
  return out;
}

export function buildProtocolResponseHeaders(
  protocolVersion: ProtocolVersion,
  mcpParams: Readonly<Record<string, string>> = {}
): Record<string, string> {
  return {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'MCP-Protocol-Version': protocolVersion,
    'X-Perkules-Disclosure': DISCLOSURE,
    ...mcpParams,
  };
}

export function buildResponseMeta(
  meta: RequestProtocolMetadata,
  resolvedOverride?: ProtocolVersion
): Record<string, unknown> {
  const protocolVersion = resolvedOverride ?? meta.resolvedVersion;
  return {
    protocolVersion,
    'io.modelcontextprotocol/protocolVersion': protocolVersion,
    supportedProtocolVersions: [...SUPPORTED_PROTOCOL_VERSIONS],
    versionSource: meta.source,
  };
}

export function buildServerDiscoverResult(options: {
  meta: RequestProtocolMetadata;
  hubName: string;
  topic: string;
  version: string;
}): Record<string, unknown> {
  const protocolVersion = options.meta.source === 'default' ? '2026-07-28' : options.meta.resolvedVersion;
  return {
    resultType: 'complete',
    protocolVersion,
    supportedVersions: [...SUPPORTED_PROTOCOL_VERSIONS],
    supportedProtocolVersions: [...SUPPORTED_PROTOCOL_VERSIONS],
    serverInfo: {
      name: 'perkules',
      title: `Perkules (${options.hubName})`,
      version: options.version,
      topic: options.topic,
    },
    disclosure: DISCLOSURE,
    registryNamespace: REGISTRY_NAMESPACE,
    capabilities: {
      tools: { listChanged: false },
      statelessDiscovery: true,
      perRequestVersionMetadata: true,
    },
    tools: PERKULES_MCP_TOOLS,
    auth: {
      protectedResourceMetadataPath: '/.well-known/oauth-protected-resource',
      mode: 'public-read-only',
    },
    surfacesCount: AI_SURFACE_IDS.length,
    _meta: buildResponseMeta(options.meta, protocolVersion),
  };
}

export function buildProtectedResourceMetadata(options: {
  resourceUrl?: string;
  hubName?: string;
  documentationUrl?: string;
  authorizationServer?: string;
} = {}): ProtectedResourceMetadata {
  const resource = options.resourceUrl ?? DEFAULT_MCP_URL;
  validateSafeMcpEndpoint(resource);
  const docUrl = options.documentationUrl ?? 'https://github.com/Colorado-Startups/perkules';
  validateSafeMcpEndpoint(docUrl);

  const base: ProtectedResourceMetadata = {
    resource,
    resource_name: options.hubName ? `Perkules (${options.hubName})` : 'Perkules Community Perks Hub',
    resource_documentation: docUrl,
  };

  if (options.authorizationServer) {
    const authUrl = validateSafeMcpEndpoint(options.authorizationServer);
    return {
      ...base,
      authorization_servers: [authUrl.origin],
      scopes_supported: ['mcp:read'],
      bearer_methods_supported: ['header'],
    };
  }
  return base;
}
