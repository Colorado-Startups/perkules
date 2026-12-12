// SPDX-License-Identifier: Apache-2.0
// Pure 13-surface AI Desktop config packager and PRC / Bard / Meta AI host guards.
// Zero Node builtins or import.meta.url so Cloudflare Workers and Node share one module.

export const DEFAULT_MCP_URL = 'https://perkules.coloradostartups.workers.dev/mcp' as const;

export const AI_SURFACE_IDS = [
  'chatgpt',
  'claude',
  'm365-copilot',
  'copilot',
  'gemini',
  'antigravity',
  'grok-build',
  'devin',
  'opencode',
  'lm-studio',
  'anythingllm',
  'goose',
  'zed',
] as const;

export type AiSurfaceId = (typeof AI_SURFACE_IDS)[number];

export interface SurfacePackage {
  readonly id: AiSurfaceId;
  readonly label: string;
  readonly transport: 'streamable-http' | 'stdio';
  readonly configPath: string;
  readonly format: 'json' | 'toml' | 'yaml';
  readonly filename: string;
  readonly content: string;
}

export interface SurfaceBuildOptions {
  readonly endpointUrl?: string;
  readonly serverName?: string;
  readonly title?: string;
  readonly stdioCommand?: string;
  readonly stdioArgs?: readonly string[];
}

export const BLOCKED_PRC_DOMAINS: readonly string[] = [
  'baidu.com',
  'bcebos.com',
  'aliyun.com',
  'aliyuncs.com',
  'alibabacloud.com',
  'tencent.com',
  'qcloud.com',
  'huaweicloud.com',
  'volces.com',
  'bytedance.com',
  'deepseek.com',
  'zhipuai.com',
  'baichuan-ai.com',
  'minimaxi.com',
  'moonshot.ai',
  'gitee.com',
];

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
    matchesDomainList(host, BLOCKED_PRC_DOMAINS) ||
    matchesDomainList(host, BLOCKED_DISCONTINUED_OR_DISALLOWED_HOSTS)
  );
}

export function isDisallowedAiClientName(name: string): boolean {
  const lower = name.trim().toLowerCase();
  return (
    /\bbard\b/.test(lower) ||
    /\bmeta\s*ai\b/.test(lower) ||
    /\b(deepseek|qwen|ernie|kimi|minimax|doubao|zhipu|baichuan|moonshot)\b/.test(lower)
  );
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
  const serverName = (options.serverName ?? 'perkules').replace(/[^a-z0-9_-]/gi, '') || 'perkules';
  const title = options.title ?? 'Perkules Community Perks Hub';
  const stdioCommand = options.stdioCommand ?? 'node';
  const stdioArgs = options.stdioArgs ?? ['mcp/setup-server.ts'];

  switch (surface) {
    case 'chatgpt':
      return {
        id: surface,
        label: 'ChatGPT / Codex',
        transport: 'streamable-http',
        configPath: '~/.codex/config.toml',
        format: 'toml',
        filename: 'chatgpt-codex.toml',
        content: [`[mcp_servers.${serverName}]`, `url = "${endpointUrl}"`, 'enabled = true', ''].join('\n'),
      };
    case 'claude':
      return {
        id: surface,
        label: 'Claude Desktop',
        transport: 'stdio',
        configPath: '~/Library/Application Support/Claude/claude_desktop_config.json',
        format: 'json',
        filename: 'claude-desktop.json',
        content: jsonText({
          mcpServers: {
            [serverName]: {
              command: stdioCommand,
              args: [...stdioArgs],
              env: {},
            },
          },
        }),
      };
    case 'm365-copilot':
      return {
        id: surface,
        label: 'Microsoft 365 Copilot',
        transport: 'streamable-http',
        configPath: 'appPackage/ai-plugin.json',
        format: 'json',
        filename: 'm365-copilot.json',
        content: jsonText({
          schema_version: 'v2.4',
          name_for_human: title,
          description_for_human:
            'Perkules is an open-source topic-first perks hub and AI agent verified from first-party sources.',
          namespace: serverName,
          runtimes: [
            {
              type: 'RemoteMCPServer',
              auth: { type: 'None' },
              spec: { url: endpointUrl },
            },
          ],
        }),
      };
    case 'copilot':
      return {
        id: surface,
        label: 'GitHub Copilot',
        transport: 'streamable-http',
        configPath: '.vscode/mcp.json',
        format: 'json',
        filename: 'github-copilot.json',
        content: jsonText({
          servers: {
            [serverName]: {
              type: 'http',
              url: endpointUrl,
            },
          },
        }),
      };
    case 'gemini':
      return {
        id: surface,
        label: 'Gemini CLI',
        transport: 'streamable-http',
        configPath: '~/.gemini/settings.json',
        format: 'json',
        filename: 'gemini.json',
        content: jsonText({
          mcpServers: {
            [serverName]: {
              httpUrl: endpointUrl,
            },
          },
        }),
      };
    case 'antigravity':
      return {
        id: surface,
        label: 'Antigravity',
        transport: 'streamable-http',
        configPath: '~/.gemini/antigravity/mcp_config.json',
        format: 'json',
        filename: 'antigravity.json',
        content: jsonText({
          mcpServers: {
            [serverName]: {
              serverUrl: endpointUrl,
            },
          },
        }),
      };
    case 'grok-build':
      return {
        id: surface,
        label: 'Grok Build',
        transport: 'streamable-http',
        configPath: '.grok/mcp.json',
        format: 'json',
        filename: 'grok-build.json',
        content: jsonText({
          mcpServers: {
            [serverName]: {
              transport: 'streamable-http',
              url: endpointUrl,
            },
          },
        }),
      };
    case 'devin':
      return {
        id: surface,
        label: 'Devin',
        transport: 'streamable-http',
        configPath: '~/.devin/mcp.json',
        format: 'json',
        filename: 'devin.json',
        content: jsonText({
          mcpServers: {
            [serverName]: {
              type: 'http',
              url: endpointUrl,
              readOnly: true,
            },
          },
        }),
      };
    case 'opencode':
      return {
        id: surface,
        label: 'OpenCode',
        transport: 'streamable-http',
        configPath: '~/.config/opencode/opencode.json',
        format: 'json',
        filename: 'opencode.json',
        content: jsonText({
          mcp: {
            [serverName]: {
              type: 'remote',
              url: endpointUrl,
              enabled: true,
            },
          },
        }),
      };
    case 'lm-studio':
      return {
        id: surface,
        label: 'LM Studio',
        transport: 'streamable-http',
        configPath: '~/.lmstudio/mcp.json',
        format: 'json',
        filename: 'lm-studio.json',
        content: jsonText({
          mcpServers: {
            [serverName]: {
              url: endpointUrl,
            },
          },
        }),
      };
    case 'anythingllm':
      return {
        id: surface,
        label: 'AnythingLLM',
        transport: 'streamable-http',
        configPath: 'plugins/anythingllm_mcp_servers.json',
        format: 'json',
        filename: 'anythingllm.json',
        content: jsonText({
          mcpServers: {
            [serverName]: {
              type: 'streamable',
              url: endpointUrl,
            },
          },
        }),
      };
    case 'goose':
      return {
        id: surface,
        label: 'Goose',
        transport: 'streamable-http',
        configPath: '~/.config/goose/config.yaml',
        format: 'yaml',
        filename: 'goose.yaml',
        content: [
          'extensions:',
          `  ${serverName}:`,
          '    enabled: true',
          '    type: streamable_http',
          `    name: ${serverName}`,
          `    uri: ${endpointUrl}`,
          '',
        ].join('\n'),
      };
    case 'zed':
      return {
        id: surface,
        label: 'Zed',
        transport: 'stdio',
        configPath: '~/.config/zed/settings.json',
        format: 'json',
        filename: 'zed.json',
        content: jsonText({
          context_servers: {
            [serverName]: {
              command: {
                path: stdioCommand,
                args: [...stdioArgs],
              },
            },
          },
        }),
      };
    default:
      throw new Error(`Unsupported AI desktop surface: ${String(surface)}`);
  }
}

export function buildAllSurfaceConfigs(options: SurfaceBuildOptions = {}): SurfacePackage[] {
  const endpointUrl = validateSafeMcpEndpoint(options.endpointUrl ?? DEFAULT_MCP_URL).href;
  return AI_SURFACE_IDS.map((surface) => buildSurfaceConfig(surface, { ...options, endpointUrl }));
}
