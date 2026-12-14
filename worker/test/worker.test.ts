import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import type { RawPerkRecord } from '../src/domain.ts';
import {
  computeSavingsVault,
  detectTraps,
  handleRequest,
  matchPerk,
  redactForPublic,
  signHmacSha256,
  verifyHmacSha256,
} from '../src/index.ts';
import type { D1DatabaseLike, D1PreparedStatementLike, WorkerEnv } from '../src/db.ts';
import { isBlockedPrcOrDisallowedHost } from '../../mcp/surfaces.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = resolve(HERE, '../migrations');

function createSqliteD1() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec(readFileSync(resolve(MIGRATIONS_DIR, '0001_init.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(MIGRATIONS_DIR, '0002_seed_starter.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(MIGRATIONS_DIR, '0003_topic_blueprints.sql'), 'utf8'));

  const db: D1DatabaseLike = {
    prepare(query: string): D1PreparedStatementLike {
      const stmt = sqlite.prepare(query);
      let bound: unknown[] = [];
      return {
        bind(...values: unknown[]) {
          bound = values;
          return this;
        },
        async all<T = Record<string, unknown>>() {
          return { results: stmt.all(...(bound as never[])) as T[] };
        },
        async first<T = Record<string, unknown>>() {
          const row = stmt.get(...(bound as never[]));
          return (row as T | undefined) ?? null;
        },
        async run() {
          stmt.run(...(bound as never[]));
          return { success: true };
        },
      };
    },
  };

  return { sqlite, db };
}

function seedFixturePerks(sqlite: DatabaseSync): void {
  const insert = sqlite.prepare(`
    INSERT INTO perks (
      id, provider, program, bucket, category,
      credit_first_usd, credit_max_usd, amount_note, summary,
      requirements_json, apply_steps_json,
      eligibility_json, traps_json, apply_url, source_url,
      is_exclusive, redemption_code, checked_at, active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  insert.run(
    'oss-ci-grant',
    'Forge Cloud',
    'OSS CI Runners Grant',
    'open-source',
    'ci-cd',
    1000,
    10000,
    '$10,000 CI runner credits for open-source maintainers.',
    '$10,000 CI runner credits for open-source maintainers.',
    '["Public OSI-licensed repo"]',
    '["Open the OSS grant form"]',
    '{"incorporatedRequired":false,"maxAgeYears":null,"fundingRule":"none","needsPartner":false}',
    '{"cardRequired":false,"overage":"stops","expiry":"12 months","notes":[]}',
    'https://example.org/oss-ci',
    'https://example.org/oss-ci-terms',
    0,
    null,
    '2026-12-12'
  );

  insert.run(
    'gpu-partner-grant',
    'Compute Partner',
    'Accelerated GPU Credits',
    'funded_or_partner',
    'cloud-gpu',
    5000,
    50000,
    'Up to $50,000 GPU cluster credits.',
    'Up to $50,000 GPU cluster credits.',
    '["Partner affiliation"]',
    '["Submit partner code"]',
    '{"incorporatedRequired":true,"maxAgeYears":10,"fundingRule":"pre-Series B","needsPartner":true}',
    '{"cardRequired":true,"overage":"bills","expiry":"12 months","trainsOnData":true,"notes":["Partner code required"]}',
    'https://example.org/gpu',
    'https://example.org/gpu-terms',
    0,
    null,
    '2026-12-12'
  );

  insert.run(
    'local-perk',
    'Community Sponsor',
    'Exclusive Member Pass',
    'sponsor_exclusive',
    'community-space',
    500,
    500,
    'Exclusive community pass.',
    'Exclusive community pass.',
    '["Verified community member"]',
    '["Sign in to view member code"]',
    '{"incorporatedRequired":false,"maxAgeYears":null,"fundingRule":"none","needsPartner":false}',
    '{"cardRequired":false,"overage":"stops","expiry":"90 days","notes":[]}',
    'https://example.org/sponsor',
    'https://example.org/sponsor-terms',
    1,
    'EXAMPLE-MEMBER-CODE',
    '2026-12-12'
  );
}

function makeEnv(db: D1DatabaseLike): WorkerEnv {
  return {
    DB: db,
    COMMUNITY_NAME: 'Open Source Builders',
    HUB_TOPIC: 'free CI and compute credits for maintainers',
    SITE_URL: 'https://perks.example.org',
    MCP_PROTOCOL_VERSION: '2025-06-18',
    SYNC_WEBHOOK_SECRET: 'test-sync-secret',
  };
}

test('0001->0002->0003 D1 migration starts with zero starter packs, preserves FK perk_claims, and accepts dynamic slugs', () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec(readFileSync(resolve(MIGRATIONS_DIR, '0001_init.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(MIGRATIONS_DIR, '0002_seed_starter.sql'), 'utf8'));

  const beforeCount = sqlite.prepare('SELECT COUNT(*) AS c FROM perks').get() as { c: number };
  assert.equal(beforeCount.c, 0, 'fresh DB must start with zero hardcoded starter packs');

  // Seed a legacy ID containing dot/uppercase + child perk_claims row before 0003 to verify defer_foreign_keys rebuild preserves FKs cleanly.
  sqlite
    .prepare(
      `INSERT INTO perks (id, provider, program, bucket, category, summary, eligibility_json, traps_json, apply_url, source_url, checked_at)
       VALUES ('Legacy.Perk/1', 'Prov', 'Prog', 'incorporated', 'dev-tools', 'Sum', '{}', '{}', 'https://example.org/a', 'https://example.org/b', '2026-12-12')`
    )
    .run();
  sqlite
    .prepare(`INSERT INTO perk_claims (perk_id, member_domain, claimed_at) VALUES ('Legacy.Perk/1', 'example.org', '2026-12-12')`)
    .run();

  sqlite.exec(readFileSync(resolve(MIGRATIONS_DIR, '0003_topic_blueprints.sql'), 'utf8'));

  const claimRow = sqlite.prepare('SELECT perk_id, member_domain FROM perk_claims').get() as {
    perk_id: string;
    member_domain: string;
  };
  assert.equal(claimRow.perk_id, 'Legacy.Perk/1');
  assert.equal(claimRow.member_domain, 'example.org');

  // Dynamic custom-topic slugs are accepted, invalid slugs rejected by GLOB CHECK.
  sqlite
    .prepare(
      `INSERT INTO perks (id, provider, program, bucket, category, summary, eligibility_json, traps_json, apply_url, source_url, checked_at)
       VALUES ('custom-1', 'Host', 'Docs Pro', 'oss-maintainers', 'docs_hosting', 'Sum', '{}', '{}', 'https://example.org/a', 'https://example.org/b', '2026-12-12')`
    )
    .run();

  assert.throws(() => {
    sqlite
      .prepare(
        `INSERT INTO perks (id, provider, program, bucket, category, summary, eligibility_json, traps_json, apply_url, source_url, checked_at)
         VALUES ('bad-1', 'Host', 'Bad', 'UpperCase!', 'docs', 'Sum', '{}', '{}', 'https://example.org/a', 'https://example.org/b', '2026-12-12')`
      )
      .run();
  });
});

test('redactForPublic strips member redemption codes unless explicitly enabled', () => {
  const raw: RawPerkRecord = {
    id: 'local-perk',
    provider: 'Sponsor',
    program: 'VIP Discount',
    bucket: 'sponsor_exclusive',
    category: 'dev-tools',
    credit_first_usd: 500,
    credit_max_usd: 500,
    summary: 'Exclusive discount.',
    eligibility_json: '{}',
    traps_json: '{}',
    apply_url: 'https://example.org/apply',
    source_url: 'https://example.org/apply',
    is_exclusive: 1,
    redemption_code: 'SECRET-CODE-99',
    checked_at: '2026-12-10',
    active: 1,
  };

  assert.equal(redactForPublic(raw, false).redemptionCode, null);
  assert.equal(redactForPublic(raw, true).redemptionCode, 'SECRET-CODE-99');
});

test('matchPerk, detectTraps, and topic-adaptive computeSavingsVault evaluate dollar and count modes', () => {
  const { sqlite, db } = createSqliteD1();
  seedFixturePerks(sqlite);
  void db;

  const rawRows = sqlite.prepare('SELECT * FROM perks WHERE active = 1').all() as unknown as RawPerkRecord[];
  const perks = rawRows.map((r) => redactForPublic(r, false));
  const gpuPerk = perks.find((p) => p.id === 'gpu-partner-grant')!;

  assert.equal(matchPerk(gpuPerk, { incorporated: false, companyAgeYears: 1, hasPartnerOrFunding: false }).verdict, 'no');
  assert.equal(matchPerk(gpuPerk, { incorporated: true, companyAgeYears: 12, hasPartnerOrFunding: false }).verdict, 'no');
  assert.equal(matchPerk(gpuPerk, { incorporated: true, companyAgeYears: 2, hasPartnerOrFunding: true }).verdict, 'yes');
  assert.ok(detectTraps(gpuPerk).some((w) => w.includes('Credit card required')));
  assert.ok(detectTraps(gpuPerk).some((w) => w.includes('model training')));

  const vaultDollar = computeSavingsVault(perks, {
    incorporated: true,
    companyAgeYears: 1,
    hasPartnerOrFunding: true,
    memberVerified: false,
  });
  assert.equal(vaultDollar.matchedCount, 2);
  assert.equal(vaultDollar.checkCount, 1);
  assert.equal(vaultDollar.eligibleMaxUsd, 60_000);
  assert.equal(vaultDollar.tier.id, 'powerhouse');

  const vaultCount = computeSavingsVault(
    perks,
    { incorporated: true, companyAgeYears: 1, hasPartnerOrFunding: true, memberVerified: false },
    { vaultMode: 'count' }
  );
  assert.equal(vaultCount.vaultMode, 'count');
  assert.equal(vaultCount.tier.id, 'scout');
});

test('public SSR, JSON API, and /mcp never expose exclusive redemption codes', async () => {
  const { sqlite, db } = createSqliteD1();
  seedFixturePerks(sqlite);
  const env = makeEnv(db);

  const homeRes = await handleRequest(new Request('https://perks.example.org/'), env);
  assert.equal(homeRes.status, 200);
  const homeHtml = await homeRes.text();
  assert.ok(homeHtml.includes('free CI and compute credits for maintainers'));
  assert.ok(homeHtml.includes('<meta name="description"'));
  assert.ok(homeHtml.includes('<h2>'));
  assert.ok(!homeHtml.includes('<h3>'));
  assert.ok(!homeHtml.includes('EXAMPLE-MEMBER-CODE'));

  const headRes = await handleRequest(new Request('https://perks.example.org/', { method: 'HEAD' }), env);
  assert.equal(headRes.status, 200);
  assert.equal(await headRes.text(), '');
  assert.ok(headRes.headers.get('content-security-policy')?.includes("script-src 'none'"));

  const faviconRes = await handleRequest(new Request('https://perks.example.org/favicon.ico'), env);
  assert.equal(faviconRes.status, 200);
  assert.ok(faviconRes.headers.get('content-type')?.includes('image/svg+xml'));
  assert.ok((await faviconRes.text()).includes('<svg'));

  const detailRes = await handleRequest(new Request('https://perks.example.org/perks/gpu-partner-grant'), env);
  assert.equal(detailRes.status, 200);
  assert.ok((await detailRes.text()).includes('<meta name="description"'));

  const apiRes = await handleRequest(new Request('https://perks.example.org/api/perks'), env);
  assert.equal(apiRes.status, 200);
  const apiText = await apiRes.text();
  assert.ok(!apiText.includes('EXAMPLE-MEMBER-CODE'));

  const mcpCard = await handleRequest(new Request('https://perks.example.org/mcp'), env);
  assert.equal(mcpCard.status, 200);
  const mcpCardJson = (await mcpCard.json()) as {
    service: string;
    registry_namespace: string;
    allowed_ai_clients: string[];
    privacy: { member_redemption_codes_exposed: boolean };
  };
  assert.equal(mcpCardJson.service, 'perkules');
  assert.equal(mcpCardJson.registry_namespace, 'io.github.Colorado-Startups/perkules');
  assert.ok(mcpCardJson.allowed_ai_clients.length >= 13);
  assert.equal(mcpCardJson.privacy.member_redemption_codes_exposed, false);
  assert.equal('oauth_protected_resource' in mcpCardJson, false);

  const barePrmPath = ['/.well-known/oauth', 'protected', 'resource'].join('-');
  const prmRes = await handleRequest(new Request(`https://perks.example.org${barePrmPath}`), env);
  assert.equal(prmRes.status, 404);
  const prmMcpRes = await handleRequest(new Request(`https://perks.example.org${barePrmPath}/mcp`), env);
  assert.equal(prmMcpRes.status, 404);

  const discoverRes = await handleRequest(
    new Request('https://perks.example.org/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-mcp-header': 'region=colorado, authorization=should-not-forward',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 'disc-1',
        method: 'server/discover',
      }),
    }),
    env
  );
  assert.equal(discoverRes.status, 200);
  assert.equal(discoverRes.headers.get('MCP-Protocol-Version'), '2026-07-28');
  assert.equal(discoverRes.headers.get('Mcp-Param-region'), 'colorado');
  assert.equal(discoverRes.headers.get('Mcp-Param-authorization'), null);
  const discoverJson = (await discoverRes.json()) as {
    result: {
      protocolVersion: string;
      auth: Record<string, unknown>;
      _meta: Record<string, unknown>;
      tools: { name: string; title: string; annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean } }[];
    };
  };
  assert.equal(discoverJson.result.protocolVersion, '2026-07-28');
  assert.equal(discoverJson.result.auth.mode, 'public-read-only');
  assert.equal('protectedResourceMetadataPath' in discoverJson.result.auth, false);
  assert.equal(discoverJson.result._meta['io.modelcontextprotocol/protocolVersion'], '2026-07-28');
  assert.equal(discoverJson.result.tools.length, 5);
  for (const t of discoverJson.result.tools) {
    assert.ok(t.title.length > 0);
    assert.equal(t.annotations.readOnlyHint, true);
    assert.equal(t.annotations.destructiveHint, false);
    assert.equal(t.annotations.idempotentHint, true);
  }

  const initRes = await handleRequest(
    new Request('https://perks.example.org/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 'init-1',
        method: 'initialize',
        params: { protocolVersion: '2025-06-18' },
      }),
    }),
    env
  );
  assert.equal(initRes.status, 200);
  assert.equal(initRes.headers.get('MCP-Protocol-Version'), '2025-06-18');
  const initJson = (await initRes.json()) as { result: { protocolVersion: string } };
  assert.equal(initJson.result.protocolVersion, '2025-06-18');

  const compareCall = await handleRequest(
    new Request('https://perks.example.org/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 'cmp-1',
        method: 'tools/call',
        params: { name: 'compare_perks', arguments: { ids: ['oss-ci-grant', 'local-perk'] } },
      }),
    }),
    env
  );
  assert.equal(compareCall.status, 200);
  const compareText = await compareCall.text();
  assert.ok(compareText.includes('OSS CI Runners Grant'));
  assert.ok(!compareText.includes('EXAMPLE-MEMBER-CODE'));

  const mcpCall = await handleRequest(
    new Request('https://perks.example.org/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'list_perks', arguments: {} },
      }),
    }),
    env
  );
  assert.equal(mcpCall.status, 200);
  const mcpText = await mcpCall.text();
  assert.ok(!mcpText.includes('EXAMPLE-MEMBER-CODE'));
});

test('SYNC webhook rejects bad signatures and upserts dynamic topic hubConfig + https perks', async () => {
  const { db } = createSqliteD1();
  const env = makeEnv(db);

  const payload = JSON.stringify({
    hubConfig: {
      topic: 'AI developer tooling credits',
      hubName: 'AI Dev Perks',
      vaultMode: 'count',
    },
    id: 'new-gpu-grant',
    provider: 'Example Cloud',
    program: 'GPU Starter',
    bucket: 'open-source',
    category: 'ai-infra',
    creditFirstUsd: 2500,
    creditMaxUsd: 25000,
    summary: 'Verified GPU grant.',
    requirements: ['Active open repository'],
    applySteps: ['Submit repository URL'],
    eligibility: { incorporatedRequired: false, maxAgeYears: 5, fundingRule: 'none', needsPartner: false },
    traps: { cardRequired: false, overage: 'none', expiry: '12 months', notes: [] },
    applyUrl: 'https://example.org/gpu',
    sourceUrl: 'https://example.org/gpu',
    isExclusive: false,
    checkedAt: '2026-12-12',
  });

  const unauthRes = await handleRequest(
    new Request('https://perks.example.org/api/webhook/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=deadbeef' },
      body: payload,
    }),
    env
  );
  assert.equal(unauthRes.status, 401);

  const sig = await signHmacSha256(env.SYNC_WEBHOOK_SECRET!, payload);
  assert.equal(await verifyHmacSha256(env.SYNC_WEBHOOK_SECRET!, payload, sig), true);

  const okRes = await handleRequest(
    new Request('https://perks.example.org/api/webhook/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig },
      body: payload,
    }),
    env
  );
  assert.equal(okRes.status, 200);

  const homeRes = await handleRequest(new Request('https://perks.example.org/'), env);
  const homeHtml = await homeRes.text();
  assert.ok(homeHtml.includes('AI Dev Perks'));
  assert.ok(homeHtml.includes('AI developer tooling credits'));

  const detailRes = await handleRequest(new Request('https://perks.example.org/perks/new-gpu-grant'), env);
  assert.equal(detailRes.status, 200);
  const detailHtml = await detailRes.text();
  assert.ok(detailHtml.includes('GPU Starter'));
  assert.ok(detailHtml.includes('Active open repository'));

  const mcpCardAfter = await handleRequest(new Request('https://perks.example.org/mcp'), env);
  const mcpCardJson = (await mcpCardAfter.json()) as { community: string; topic: string; vault_mode: string };
  assert.equal(mcpCardJson.community, 'AI Dev Perks');
  assert.equal(mcpCardJson.topic, 'AI developer tooling credits');
  assert.equal(mcpCardJson.vault_mode, 'count');
});

test('SYNC webhook upsert preserves existing perk_claims and redemption_code when code is omitted', async () => {
  const { sqlite, db } = createSqliteD1();
  seedFixturePerks(sqlite);
  const env = makeEnv(db);
  sqlite
    .prepare(`INSERT INTO perk_claims (perk_id, member_domain, claimed_at) VALUES ('local-perk', 'example.org', '2026-12-12')`)
    .run();

  const updatePayload = JSON.stringify({
    id: 'local-perk',
    provider: 'Community Sponsor',
    program: 'Exclusive Member Pass',
    bucket: 'sponsor_exclusive',
    category: 'community-space',
    creditFirstUsd: 750,
    creditMaxUsd: 750,
    summary: 'Updated exclusive member pass.',
    applyUrl: 'https://example.org/sponsor',
    sourceUrl: 'https://example.org/sponsor-terms',
    isExclusive: true,
    checked_at: '2026-12-12',
  });
  const sig = await signHmacSha256(env.SYNC_WEBHOOK_SECRET!, updatePayload);
  const res = await handleRequest(
    new Request('https://perks.example.org/api/webhook/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig },
      body: updatePayload,
    }),
    env
  );
  assert.equal(res.status, 200);

  const row = sqlite
    .prepare('SELECT redemption_code, summary FROM perks WHERE id = ?')
    .get('local-perk') as { redemption_code: string | null; summary: string };
  assert.equal(row.redemption_code, 'EXAMPLE-MEMBER-CODE');
  assert.equal(row.summary, 'Updated exclusive member pass.');

  const claimCount = sqlite.prepare('SELECT COUNT(*) AS c FROM perk_claims WHERE perk_id = ?').get('local-perk') as {
    c: number;
  };
  assert.equal(claimCount.c, 1);
});

test('S3a hardening: reserved sanitized headers, safe host fallback, -32022 negotiation, CORS, IP blocks, and server.json limit', async () => {
  const { sqlite, db } = createSqliteD1();
  seedFixturePerks(sqlite);
  const env = { ...makeEnv(db), SITE_URL: '' };

  assert.equal(isBlockedPrcOrDisallowedHost('224.0.0.1'), true);
  assert.equal(isBlockedPrcOrDisallowedHost('240.0.0.1'), true);
  assert.equal(isBlockedPrcOrDisallowedHost('198.18.0.1'), true);
  assert.equal(isBlockedPrcOrDisallowedHost('198.19.255.254'), true);
  assert.equal(isBlockedPrcOrDisallowedHost('1.1.1.1'), false);

  const serverManifest = JSON.parse(readFileSync(resolve(HERE, '../../server.json'), 'utf8')) as { description: string };
  assert.ok(serverManifest.description.length <= 100);

  const evilCard = await handleRequest(new Request('https://evil.cn/mcp'), env);
  assert.equal(evilCard.status, 200);
  const evilCardJson = (await evilCard.json()) as { mcp_endpoint: string };
  assert.equal(evilCardJson.mcp_endpoint, 'https://perkules.coloradostartups.workers.dev/mcp');

  const evilLoopbackCard = await handleRequest(new Request('https://127.0.0.1/mcp'), env);
  assert.equal(evilLoopbackCard.status, 200);
  const evilLoopbackCardJson = (await evilLoopbackCard.json()) as { mcp_endpoint: string };
  assert.equal(evilLoopbackCardJson.mcp_endpoint, 'https://perkules.coloradostartups.workers.dev/mcp');

  const bypassDiscover = await handleRequest(
    new Request('https://perks.example.org/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'mcp-param-authorization': 'bypass-direct',
        'x-mcp-header': 'authoriz.ation=bypass-dot, topic=dev\\r\\n',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 'sec-1', method: 'server/discover' }),
    }),
    env
  );
  assert.equal(bypassDiscover.status, 200);
  assert.equal(bypassDiscover.headers.get('Mcp-Param-authorization'), null);
  const allowHeaders = bypassDiscover.headers.get('Access-Control-Allow-Headers') ?? '';
  assert.ok(allowHeaders.includes('Mcp-Method'));
  assert.ok(allowHeaders.includes('Mcp-Name'));

  const badVer = await handleRequest(
    new Request('https://perks.example.org/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'MCP-Protocol-Version': '1999-01-01',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 'ver-1', method: 'server/discover' }),
    }),
    env
  );
  assert.equal(badVer.status, 400);
  const badVerJson = (await badVer.json()) as {
    error: { code: number; data: { requested: string; supported: string[] } };
  };
  assert.equal(badVerJson.error.code, -32022);
  assert.equal(badVerJson.error.data.requested, '1999-01-01');
  assert.ok(badVerJson.error.data.supported.includes('2026-07-28'));
});
