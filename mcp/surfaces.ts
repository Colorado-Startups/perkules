// SPDX-License-Identifier: Apache-2.0
// Pure 13-surface AI Desktop config metadata and PRC / Bard / Meta AI host guards.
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

/** Checks whether an AI client label/name is explicitly disallowed (PRC-hosted, Bard, Meta AI). */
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
