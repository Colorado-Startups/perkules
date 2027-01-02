#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Zero-external-bundler Worker emitter using Node 24 module.stripTypeScriptTypes().
// Emits standalone dist/worker.mjs for direct Cloudflare REST upload and Tauri desktop bundling.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AI_CLIENTS } from '@colorado-startups/character-kit/registry';

const ROOT = path.dirname(path.dirname(path.resolve(fileURLToPath(import.meta.url))));

const KIT_ROOT = path.join(ROOT, 'node_modules', '@colorado-startups', 'character-kit');
const kitRequire = createRequire(path.join(KIT_ROOT, 'package.json'));
const AAC_ROOT = path.dirname(
  path.dirname(kitRequire.resolve('@colorado-startups/ai-application-connectors/registry/ai-clients.json')),
);
const CFG_EDGE_ROOT = path.join(ROOT, 'node_modules', '@colorado-startups', 'cloudflare-free-tier-guard', 'dist', 'packages', 'edge');

const KIT_WORKER_SUBMODULES = [
  {
    id: 'kit_worker_url',
    base: CFG_EDGE_ROOT,
    file: 'url.js',
    exports: ['assertSafeHttpsUrl', 'requireSafeText', 'stripTrailingSlashes'],
  },
  {
    id: 'kit_worker_headers',
    base: CFG_EDGE_ROOT,
    file: 'headers.js',
    exports: ['DEFAULT_CSP', 'escapeHtml', 'applySecurityHeaders', 'jsonResponse', 'rpcOk', 'rpcError'],
  },
  {
    id: 'kit_worker_gates',
    base: CFG_EDGE_ROOT,
    file: 'gates.js',
    exports: ['DEFAULT_MAX_BODY_BYTES', 'timingSafeEqual', 'readBoundedBody', 'checkOriginAndCsrf', 'createRateLimiter'],
  },
  {
    id: 'kit_worker_auth',
    base: KIT_ROOT,
    file: 'packages/worker/auth.mjs',
    exports: ['AUTH_MODES', 'signHmacSha256', 'verifyHmacSha256', 'parseCookies', 'formatSessionCookie', 'createAuthGate'],
  },
  {
    id: 'kit_worker_mcp',
    base: CFG_EDGE_ROOT,
    file: 'mcp.js',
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
    base: CFG_EDGE_ROOT,
    file: 'server-card.js',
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
  './url.js': '__mod_kit_worker_url',
  './headers.js': '__mod_kit_worker_headers',
  './gates.js': '__mod_kit_worker_gates',
  './headers.mjs': '__mod_kit_worker_headers',
  './gates.mjs': '__mod_kit_worker_gates',
  './auth.mjs': '__mod_kit_worker_auth',
  '@colorado-startups/cloudflare-free-tier-guard/edge': '__mod_kit_worker_gates',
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
    const rawJs = await readFile(path.join(mod.base, mod.file), 'utf8');
    const body = rewriteModuleBody(rawJs, mod.exports);
    sections.push(`const __mod_${mod.id} = (() => {\n${body}\n})();`);
  }
  sections.push(
    'const __kit_worker = { ...__mod_kit_worker_url, ...__mod_kit_worker_headers, ...__mod_kit_worker_gates, ...__mod_kit_worker_auth, ...__mod_kit_worker_mcp, ...__mod_kit_worker_server_card };'
  );
  const aacClientsJson = (await readFile(path.join(AAC_ROOT, 'registry', 'ai-clients.json'), 'utf8')).trim();
  const aacOAuthJson = (await readFile(path.join(AAC_ROOT, 'registry', 'oauth-providers.json'), 'utf8')).trim();
  const aacRaw = (await readFile(path.join(AAC_ROOT, 'registry', 'index.mjs'), 'utf8')).replace(/\r\n/g, '\n');
  const aacExports = [...aacRaw.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z0-9_$]+)/gm)]
    .map((m) => m[1])
    .filter((name): name is string => Boolean(name));
  const aacBody = rewriteModuleBody(
    aacRaw
      .replace(/import\s+aiClientsData\s+from\s+['"]\.\/ai-clients\.json['"][^;\n]*;?/, () => `const aiClientsData = ${aacClientsJson};`)
      .replace(/import\s+oauthProvidersData\s+from\s+['"]\.\/oauth-providers\.json['"][^;\n]*;?/, () => `const oauthProvidersData = ${aacOAuthJson};`),
    aacExports,
  );
  sections.push(`const __kit_registry = (() => {\n${aacBody}\n})();`);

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
    const json = (await res.json()) as { service: string; allowed_ai_clients: string[] };
    assert.equal(json.service, 'perkules');
    assert.deepEqual(json.allowed_ai_clients, AI_CLIENTS.map((c) => c.name));
    console.log('emit-worker.ts --self-test passed (4 assertions).');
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
