// SPDX-License-Identifier: Apache-2.0
// AI Desktop config packager backed by @colorado-startups/character-kit/registry and PRC / Bard / Meta AI host guards.
// Zero Node builtins or import.meta.url so Cloudflare Workers and Node share one module.

import {
  AI_CLIENTS,
  PRC_BLOCKED_DOMAINS,
  getClient,
  isAllowedAiClient,
  renderClientRecipe,
  type ClientConfigFormat,
} from '@colorado-startups/character-kit/registry';

export const DEFAULT_MCP_URL = 'https://coloradostartups.org/mcp/perkules' as const;

const PLACEHOLDER_MCP_URL = 'https://mcp.invalid/mcp-placeholder' as const;

export const AI_SURFACE_IDS: readonly string[] = Object.freeze([
  ...new Set([...AI_CLIENTS.map((client) => client.id), 'gemini', 'anythingllm']),
]);

export type AiSurfaceId = (typeof AI_SURFACE_IDS)[number];

export interface SurfacePackage {
  readonly id: AiSurfaceId;
  readonly label: string;
  readonly transport: 'streamable-http' | 'stdio';
  readonly configPath: string;
  readonly format: ClientConfigFormat;
  readonly filename: string;
  readonly content: string;
}

export interface SurfaceBuildOptions {
  readonly endpointUrl?: string;
  readonly serverName?: string;
  readonly title?: string;
  readonly stdioPackage?: string;
  readonly stdioCommand?: string;
  readonly stdioArgs?: readonly string[];
  readonly m365AuthType?: 'None' | 'OAuthPluginVault';
  readonly m365OAuthReferenceId?: string;
}

const DEFAULT_M365_OAUTH_REFERENCE_ID = 'colorado-startups-oauth';

export function isColoradostartupsOAuthEndpoint(endpointUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(endpointUrl.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.replace(/\.+$/, '').toLowerCase();
  if (host.endsWith('.workers.dev')) return false;
  return (
    host === 'coloradostartups.org' ||
    host.endsWith('.coloradostartups.org') ||
    host === 'photonmountain.co' ||
    host === 'thermamesa.co'
  );
}

export const BLOCKED_PRC_DOMAINS: readonly string[] = Object.freeze([
  ...new Set([
    ...PRC_BLOCKED_DOMAINS,
    'bcebos.com',
    'qcloud.com',
    'huaweicloud.com',
    'zhipuai.com',
    'gitee.com',
  ]),
]);

export const BLOCKED_DISCONTINUED_OR_DISALLOWED_HOSTS: readonly string[] = [
  'bard.google.com',
  'meta.ai',
  'ai.meta.com',
];

const PRIVATE_OR_LOCAL_RE =
  /^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.home\.arpa|127\..*|10\..*|192\.168\..*|169\.254\..*|172\.(1[6-9]|2\d|3[01])\..*|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\..*|0\..*|\[.*\])$/i;

function normalizeHost(hostname: string): string {
  return hostname.toLowerCase().replace(/\.+$/, '');
}

function matchesDomainList(host: string, list: readonly string[]): boolean {
  return list.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

function isBlockedIpv4Host(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4 || parts.some((p) => !/^\d{1,3}$/.test(p))) return false;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => n < 0 || n > 255)) return false;
  const a = nums[0] ?? -1;
  const b = nums[1] ?? -1;
  if (a < 0 || b < 0) return false;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  return false;
}

export function isBlockedPrcOrDisallowedHost(hostname: string): boolean {
  const host = normalizeHost(hostname);
  if (!host) return true;
  if (host === 'cn' || host.endsWith('.cn')) return true;
  if (
    PRIVATE_OR_LOCAL_RE.test(host) ||
    isBlockedIpv4Host(host) ||
    host.includes(':') ||
    /^(0x[0-9a-f]+|\d+)$/i.test(host)
  ) {
    return true;
  }
  return (
    !isAllowedAiClient(host) ||
    matchesDomainList(host, BLOCKED_PRC_DOMAINS) ||
    matchesDomainList(host, BLOCKED_DISCONTINUED_OR_DISALLOWED_HOSTS)
  );
}

export function isDisallowedAiClientName(name: string): boolean {
  const lower = name.trim().toLowerCase();
  return !isAllowedAiClient(name) || /\bbard\b/.test(lower) || /\bmeta\s*ai\b/.test(lower);
}

/** Validates an HTTPS MCP endpoint URL and blocks private/local hosts, .cn/PRC domains, Bard, and Meta AI. */
export function validateSafeMcpEndpoint(rawUrl: string): URL {
  if (/[\u0000-\u001F\u007F"'\\]/.test(rawUrl)) {
    throw new Error(`Invalid characters in MCP endpoint URL: ${rawUrl}`);
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid MCP endpoint URL: ${rawUrl}`);
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`MCP endpoint URL must use HTTPS: ${rawUrl}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('MCP endpoint URL cannot contain credentials');
  }
  const host = normalizeHost(parsed.hostname);
  if (!host || !host.includes('.')) {
    throw new Error(`MCP endpoint URL missing public hostname: ${rawUrl}`);
  }
  if (isBlockedPrcOrDisallowedHost(host)) {
    throw new Error(`Blocked private, .cn/PRC-hosted, or disallowed host: ${host}`);
  }
  return parsed;
}

function jsonText(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export function buildSurfaceConfig(surface: AiSurfaceId, options: SurfaceBuildOptions = {}): SurfacePackage {
  const endpointUrl = validateSafeMcpEndpoint(options.endpointUrl ?? DEFAULT_MCP_URL).href;
  const serverName = (options.serverName ?? 'perkules').replace(/[^a-z0-9_-]/gi, '').toLowerCase() || 'perkules';
  const title = options.title ?? 'Perkules Community Perks Hub';
  const normalizedSurface = String(surface || '').trim().toLowerCase();
  const client = getClient(normalizedSurface);
  if (!client) {
    throw new Error(`Unsupported AI desktop surface: ${String(surface)}`);
  }

  const recipe = renderClientRecipe(client, {
    slug: serverName,
    name: title,
    mcpUrl: PLACEHOLDER_MCP_URL,
    ...(options.stdioPackage ? { stdioPackage: options.stdioPackage } : {}),
  });

  if (normalizedSurface === 'gemini') {
    return {
      id: 'gemini',
      label: 'Gemini CLI',
      transport: 'streamable-http',
      configPath: '~/.gemini/settings.json',
      format: 'json',
      filename: 'gemini.json',
      content: jsonText({ mcpServers: { [serverName]: { httpUrl: endpointUrl } } }),
    };
  }

  if (normalizedSurface === 'anythingllm') {
    return {
      id: 'anythingllm',
      label: 'AnythingLLM',
      transport: 'streamable-http',
      configPath: 'plugins/anythingllm_mcp_servers.json',
      format: 'json',
      filename: 'anythingllm.json',
      content: jsonText({ mcpServers: { [serverName]: { type: 'streamable', url: endpointUrl } } }),
    };
  }

  if (normalizedSurface === 'm365-copilot') {
    const authType =
      options.m365AuthType ??
      (isColoradostartupsOAuthEndpoint(endpointUrl) ? 'OAuthPluginVault' : 'None');
    const auth =
      authType === 'OAuthPluginVault'
        ? {
            type: 'OAuthPluginVault',
            reference_id: options.m365OAuthReferenceId?.trim() || DEFAULT_M365_OAUTH_REFERENCE_ID,
          }
        : { type: 'None' };
    return {
      id: client.id,
      label: client.name,
      transport: 'streamable-http',
      configPath: 'appPackage/ai-plugin.json',
      format: 'json',
      filename: 'm365-copilot.json',
      content: jsonText({
        schema_version: 'v2.4',
        name_for_human: title,
        description_for_human:
          'Perkules: open-source perks hub and AI-powered Hero Agent verified from first-party sources.',
        namespace: serverName,
        runtimes: [
          {
            type: 'RemoteMCPServer',
            auth,
            spec: { url: endpointUrl },
          },
        ],
      }),
    };
  }

  const format = client.remoteConfigKind.endsWith('Yaml') ? 'yaml' : client.configFormat;
  const ext = format === 'toml' ? 'toml' : format === 'yaml' ? 'yaml' : 'json';
  const claudeConfigPath = '~/Library/Application Support/Claude/claude_desktop_config.json';

  if (options.stdioPackage && recipe.stdioConfig) {
    return {
      id: client.id,
      label: client.name,
      transport: 'stdio',
      configPath: normalizedSurface === 'claude' ? claudeConfigPath : client.configPath,
      format,
      filename: `${client.id}.${ext}`,
      content: `${recipe.stdioConfig}\n`,
    };
  }

  if (normalizedSurface === 'claude') {
    const configPath = claudeConfigPath;
    if (options.stdioCommand || options.stdioArgs) {
      return {
        id: client.id,
        label: client.name,
        transport: 'stdio',
        configPath,
        format: 'json',
        filename: `${client.id}.json`,
        content: jsonText({
          mcpServers: {
            [serverName]: {
              command: options.stdioCommand ?? 'node',
              args: [...(options.stdioArgs ?? ['mcp/setup-server.ts'])],
              env: {},
            },
          },
        }),
      };
    }
    const bridgeRecipe = renderClientRecipe(client, {
      slug: serverName,
      name: title,
      mcpUrl: PLACEHOLDER_MCP_URL,
      stdioPackage: 'mcp-remote',
    });
    const parsedStdio = JSON.parse(bridgeRecipe.stdioConfig ?? '{}') as {
      mcpServers?: Record<string, { command: string; args: string[] }>;
    };
    const entry = parsedStdio.mcpServers?.[serverName];
    if (entry && Array.isArray(entry.args)) {
      entry.args = [...entry.args, endpointUrl];
    }
    return {
      id: client.id,
      label: client.name,
      transport: 'stdio',
      configPath,
      format: 'json',
      filename: `${client.id}.json`,
      content: jsonText(parsedStdio),
    };
  }

  return {
    id: client.id,
    label: client.name,
    transport: client.transports.includes('streamable-http') ? 'streamable-http' : 'stdio',
    configPath: client.configPath,
    format,
    filename: `${client.id}.${ext}`,
    content: `${recipe.remoteConfig.replaceAll(PLACEHOLDER_MCP_URL, () => endpointUrl)}\n`,
  };
}

export function buildAllSurfaceConfigs(options: SurfaceBuildOptions = {}): SurfacePackage[] {
  const endpointUrl = validateSafeMcpEndpoint(options.endpointUrl ?? DEFAULT_MCP_URL).href;
  return AI_SURFACE_IDS.map((surface) => buildSurfaceConfig(surface, { ...options, endpointUrl }));
}
