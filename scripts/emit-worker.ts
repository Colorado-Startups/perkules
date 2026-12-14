#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Zero-external-bundler Worker emitter using Node 24 module.stripTypeScriptTypes().
// Emits standalone dist/worker.mjs for direct Cloudflare REST upload and Tauri desktop bundling.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.dirname(path.dirname(path.resolve(fileURLToPath(import.meta.url))));

const KIT_ROOT = path.join(ROOT, 'node_modules', '@colorado-startups', 'character-kit');

const KIT_WORKER_SUBMODULES = [
  {
    id: 'kit_worker_headers',
    file: 'packages/worker/headers.mjs',
    exports: ['DEFAULT_CSP', 'escapeHtml', 'applySecurityHeaders', 'jsonResponse', 'rpcOk', 'rpcError'],
  },
  {
    id: 'kit_worker_gates',
    file: 'packages/worker/gates.mjs',
    exports: ['DEFAULT_MAX_BODY_BYTES', 'timingSafeEqual', 'readBoundedBody', 'checkOriginAndCsrf', 'createRateLimiter'],
  },
  {
    id: 'kit_worker_auth',
    file: 'packages/worker/auth.mjs',
    exports: ['AUTH_MODES', 'signHmacSha256', 'verifyHmacSha256', 'parseCookies', 'formatSessionCookie', 'createAuthGate'],
  },
  {
    id: 'kit_worker_mcp',
    file: 'packages/worker/mcp.mjs',
    exports: [
      'SUPPORTED_PROTOCOL_VERSIONS',
      'LATEST_PROTOCOL_VERSION',
      'DEFAULT_PROTOCOL_VERSION',
      'LEGACY_PROTOCOL_VERSION',
      'DUAL_SPEC_PROTOCOL_VERSIONS',
      'createMcpWorkerHandler',
    ],
  },
  {
    id: 'kit_worker_server_card',
    file: 'packages/worker/server-card.mjs',
    exports: [
      'SERVER_CARD_SCHEMA',
      'SERVER_CARD_MEDIA_TYPE',
      'SERVER_CARD_CACHE_CONTROL',
      'SERVER_CARD_CORS_HEADERS',
      'makeServerCardEtag',
      'etagMatches',
      'buildServerCard',
      'createServerCardHandler',
    ],
  },
] as const;

const MODULES = [
  {
    id: 'surfaces',
    file: 'mcp/surfaces.ts',
    exports: [
      'DEFAULT_MCP_URL',
      'AI_SURFACE_IDS',
      'BLOCKED_PRC_DOMAINS',
      'BLOCKED_DISCONTINUED_OR_DISALLOWED_HOSTS',
      'isBlockedPrcOrDisallowedHost',
      'isDisallowedAiClientName',
      'validateSafeMcpEndpoint',
      'buildSurfaceConfig',
      'buildAllSurfaceConfigs',
    ],
  },
  {
    id: 'core',
    file: 'mcp/core.ts',
    exports: [
      'REGISTRY_NAMESPACE',
      'DISCLOSURE',
      'SUPPORTED_PROTOCOL_VERSIONS',
      'PERKULES_MCP_TOOLS',
      'isProtocolVersion',
      'negotiateProtocolVersion',
      'extractRequestProtocolMetadata',
      'extractMcpParamHeaders',
      'buildProtocolResponseHeaders',
      'buildResponseMeta',
      'buildServerDiscoverResult',
    ],
  },
  {
    id: 'domain',
    file: 'worker/src/domain.ts',
    exports: [
      'SERVICE_VERSION',
      'MAX_BODY_BYTES',
      'CO_BRAND_LINE',
      'SLUG_RE',
      'ALLOWED_AI_CLIENTS',
      'SAVINGS_TIERS',
      'isValidSlug',
      'safeJsonParse',
      'normalizeEligibility',
      'normalizeTraps',
      'redactForPublic',
      'detectTraps',
      'matchPerk',
      'computeSavingsVault',
      'isValidSafeHttpsUrl',
      'formatUsd',
      'readBoundedText',
      'signHmacSha256',
      'verifyHmacSha256',
    ],
  },
  {
    id: 'db',
    file: 'worker/src/db.ts',
    exports: ['listPerks', 'getPerk', 'upsertPerk', 'getHubConfig', 'upsertHubConfig', 'recordFreshnessRun'],
  },
  {
    id: 'html',
    file: 'worker/src/html.ts',
    exports: ['renderHomePage', 'renderPerkDetailPage'],
  },
  {
    id: 'mcp',
    file: 'worker/src/mcp.ts',
    exports: [
      'MCP_TOOLS',
      'MCP_CORS_HEADERS',
      'resolveSafeMcpUrl',
      'buildMcpCard',
      'handleMcpPost',
    ],
  },
  {
    id: 'index',
    file: 'worker/src/index.ts',
    exports: ['handleRequest'],
  },
] as const;

const IMPORT_MAP: Record<string, string> = {
  './headers.mjs': '__mod_kit_worker_headers',
  './gates.mjs': '__mod_kit_worker_gates',
  './auth.mjs': '__mod_kit_worker_auth',
  '@colorado-startups/character-kit/worker': '__kit_worker',
  '@colorado-startups/character-kit/registry': '__kit_registry',
  './surfaces.ts': '__mod_surfaces',
  '../../mcp/surfaces.ts': '__mod_surfaces',
  '../../mcp/core.ts': '__mod_core',
  './domain.ts': '__mod_domain',
  './db.ts': '__mod_db',
  './html.ts': '__mod_html',
  './mcp.ts': '__mod_mcp',
};

function rewriteModuleBody(rawTs: string, exportNames: readonly string[], isEntry = false): string {
  const stripped = stripTypeScriptTypes(rawTs, { mode: 'strip' });
  let rewritten = stripped
    .replace(/import\s+type\s+[\s\S]*?from\s+["'][^"']+["'];?\r?\n?/g, '')
    .replace(/import\s+\{([^}]+)\}\s+from\s+["']([^"']+)["'];?/g, (_, names: string, spec: string) => {
      const modVar = IMPORT_MAP[spec];
      if (!modVar) return '';
      const cleanNames = names
        .split(',')
        .map((n) => n.replace(/\btype\s+/g, '').trim())
        .filter(Boolean)
        .map((n) => n.replace(/\s+as\s+/g, ': '))
        .join(', ');
      return cleanNames ? `const { ${cleanNames} } = ${modVar};` : '';
    })
    .replace(/^export\s+\*\s+from\s+["'][^"']+["'];?\r?\n?/gm, '')
    .replace(/^export\s+(?=(?:async\s+)?function\b|const\b|let\b|class\b)/gm, '');

  if (isEntry) {
    rewritten = rewritten.replace(/^export\s+default\s+/m, 'const __default_export = ');
    return `${rewritten}\nreturn { ...__mod_domain, ...__mod_db, ...__mod_mcp, ${exportNames.join(', ')}, default: __default_export };`;
  }
  return `${rewritten}\nreturn { ${exportNames.join(', ')} };`;
}

export async function emitWorker(options: { outPath?: string } = {}): Promise<string> {
  const outPath = path.resolve(options.outPath ?? path.join(ROOT, 'dist', 'worker.mjs'));
  await mkdir(path.dirname(outPath), { recursive: true });

  const sections: string[] = ['// Generated by scripts/emit-worker.ts. Zero external dependencies.'];
  for (const mod of KIT_WORKER_SUBMODULES) {
    const rawJs = await readFile(path.join(KIT_ROOT, mod.file), 'utf8');
    const body = rewriteModuleBody(rawJs, mod.exports);
    sections.push(`const __mod_${mod.id} = (() => {\n${body}\n})();`);
  }
  sections.push(
    'const __kit_worker = { ...__mod_kit_worker_headers, ...__mod_kit_worker_gates, ...__mod_kit_worker_auth, ...__mod_kit_worker_mcp, ...__mod_kit_worker_server_card };'
  );
  const aiClientsJson = (await readFile(path.join(KIT_ROOT, 'registry', 'ai-clients.json'), 'utf8')).trim();
  const rawRegistryJs = (await readFile(path.join(KIT_ROOT, 'registry', 'index.mjs'), 'utf8')).replace(
    /import\s+registryData\s+from\s+['"]\.\/ai-clients\.json['"]\s+with\s*\{\s*type:\s*['"]json['"]\s*\};?/,
    `const registryData = ${aiClientsJson};`
  );
  const registryBody = rewriteModuleBody(rawRegistryJs, [
    'REGISTRY_VERSION',
    'CHECKED_AT',
    'AI_CLIENTS',
    'PRC_EXCLUDED_TOKENS',
    'PRC_BLOCKED_DOMAINS',
    'isAllowedAiClient',
    'resolveClientId',
    'getClient',
    'filterClientsForApp',
    'renderClientRecipe',
    'validateRegistry',
  ]);
  sections.push(`const __kit_registry = (() => {\n${registryBody}\n})();`);

  for (const mod of MODULES) {
    const rawTs = await readFile(path.join(ROOT, mod.file), 'utf8');
    const body = rewriteModuleBody(rawTs, mod.exports, mod.id === 'index');
    sections.push(`const __mod_${mod.id} = (() => {\n${body}\n})();`);
  }
  sections.push('export const { handleRequest } = __mod_index;', 'export default __mod_index.default;');

  await writeFile(outPath, `${sections.join('\n\n')}\n`, 'utf8');
  return outPath;
}

export async function runSelfTest(): Promise<void> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'perkules-emit-'));
  try {
    const outPath = path.join(tmp, 'worker.mjs');
    await emitWorker({ outPath });
    const raw = fs.readFileSync(outPath, 'utf8');
    assert.ok(!raw.includes("from './"), 'emitted bundle must not contain relative imports');
    const mod = (await import(pathToFileURL(outPath).href)) as {
      default: { fetch: (req: Request, env: unknown) => Promise<Response> };
    };
    const fakeStmt = {
      bind() {
        return this;
      },
      async all() {
        return { results: [] };
      },
      async first() {
        return null;
      },
      async run() {
        return { success: true };
      },
    };
    const fakeEnv = {
      COMMUNITY_NAME: 'Test Perks',
      HUB_TOPIC: 'CI runners',
      DB: {
        prepare() {
          return fakeStmt;
        },
      },
    };
    const res = await mod.default.fetch(new Request('https://perkules.coloradostartups.workers.dev/mcp'), fakeEnv);
    assert.equal(res.status, 200);
    const json = (await res.json()) as { service: string };
    assert.equal(json.service, 'perkules');
    console.log('emit-worker.ts --self-test passed (3 assertions).');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const args = new Set(process.argv.slice(2));
  const task = args.has('--self-test')
    ? runSelfTest()
    : emitWorker().then((out) => console.log(`emit-worker: wrote ${path.relative(ROOT, out)}`));
  task.catch((err: unknown) => {
    console.error(`emit-worker: failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
