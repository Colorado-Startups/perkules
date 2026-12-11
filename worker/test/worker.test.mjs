import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  computeSavingsVault,
  detectTraps,
  handleRequest,
  matchPerk,
  redactForPublic,
  signHmacSha256,
  verifyHmacSha256,
} from '../src/index.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = resolve(HERE, '../migrations');

function createSqliteD1() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(resolve(MIGRATIONS_DIR, '0001_init.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(MIGRATIONS_DIR, '0002_seed_starter.sql'), 'utf8'));

  return {
    sqlite,
    prepare(query) {
      const stmt = sqlite.prepare(query);
      let bound = [];
      return {
        bind(...values) {
          bound = values;
          return this;
        },
        async all() {
          return { results: stmt.all(...bound) };
        },
        async first() {
          const row = stmt.get(...bound);
          return row ?? null;
        },
        async run() {
          stmt.run(...bound);
          return { success: true };
        },
      };
    },
  };
}

function makeEnv(db) {
  return {
    DB: db,
    COMMUNITY_NAME: 'Colorado Startups',
    SITE_URL: 'https://perks.example.org',
    MCP_PROTOCOL_VERSION: '2025-06-18',
    SYNC_WEBHOOK_SECRET: 'test-sync-secret',
  };
}

test('redactForPublic strips member redemption codes unless explicitly enabled', () => {
  const raw = {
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

test('matchPerk and detectTraps evaluate age, incorporation, and partner gates accurately', () => {
  const perk = redactForPublic(
    {
      id: 'aws-activate',
      provider: 'Amazon Web Services',
      program: 'AWS Activate Founders',
      bucket: 'incorporated',
      category: 'cloud-gpu',
      credit_first_usd: 1000,
      credit_max_usd: 5000,
      summary: 'Up to $5,000.',
      eligibility_json: '{"incorporatedRequired":true,"maxAgeYears":10,"fundingRule":"pre-Series B","needsPartner":false}',
      traps_json: '{"cardRequired":true,"overage":"bills","expiry":"Grant expiry fixed","notes":["Requires paid tier account"]}',
      apply_url: 'https://aws.amazon.com/startups/join',
      source_url: 'https://aws.amazon.com/startups/credits',
      is_exclusive: 0,
      redemption_code: null,
      checked_at: '2026-11-12',
      active: 1,
    },
    false
  );

  assert.equal(matchPerk(perk, { incorporated: false, companyAgeYears: 1, hasPartnerOrFunding: false }).verdict, 'no');
  assert.equal(matchPerk(perk, { incorporated: true, companyAgeYears: 12, hasPartnerOrFunding: false }).verdict, 'no');
  assert.equal(matchPerk(perk, { incorporated: true, companyAgeYears: 2, hasPartnerOrFunding: false }).verdict, 'yes');
  assert.ok(detectTraps(perk).some((w) => w.includes('Credit card required')));
  assert.ok(detectTraps(perk).some((w) => w.includes('Bills overage')));
});

test('computeSavingsVault totals matched caps and computes tier milestone', () => {
  const db = createSqliteD1();
  const rawRows = db.sqlite.prepare('SELECT * FROM perks WHERE active = 1').all();
  const perks = rawRows.map((r) => redactForPublic(r, false));
  const vault = computeSavingsVault(perks, {
    incorporated: true,
    companyAgeYears: 1,
    hasPartnerOrFunding: true,
    memberVerified: false,
  });

  assert.equal(vault.matchedCount, 4);
  assert.equal(vault.checkCount, 1);
  assert.equal(vault.eligibleMaxUsd, 265_000);
  assert.equal(vault.tier.id, 'titan');
});

test('public SSR, JSON API, and /mcp never expose exclusive redemption codes', async () => {
  const db = createSqliteD1();
  const env = makeEnv(db);

  const homeRes = await handleRequest(new Request('https://perks.example.org/'), env);
  assert.equal(homeRes.status, 200);
  const homeHtml = await homeRes.text();
  assert.ok(homeHtml.includes('Colorado Startups Perks Hub'));
  assert.ok(!homeHtml.includes('EXAMPLE-MEMBER-CODE'));

  const apiRes = await handleRequest(new Request('https://perks.example.org/api/perks'), env);
  assert.equal(apiRes.status, 200);
  const apiText = await apiRes.text();
  assert.ok(!apiText.includes('EXAMPLE-MEMBER-CODE'));

  const mcpCard = await handleRequest(new Request('https://perks.example.org/mcp'), env);
  assert.equal(mcpCard.status, 200);
  const mcpCardJson = await mcpCard.json();
  assert.equal(mcpCardJson.service, 'perkules');
  assert.equal(mcpCardJson.privacy.member_redemption_codes_exposed, false);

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

test('SYNC webhook rejects bad signatures and upserts valid https perks', async () => {
  const db = createSqliteD1();
  const env = makeEnv(db);

  const payload = JSON.stringify({
    id: 'new-gpu-grant',
    provider: 'Example Cloud',
    program: 'GPU Starter',
    bucket: 'incorporated',
    category: 'cloud-gpu',
    creditFirstUsd: 2500,
    creditMaxUsd: 25000,
    summary: 'Verified GPU grant.',
    eligibility: { incorporatedRequired: true, maxAgeYears: 5, fundingRule: 'none', needsPartner: false },
    traps: { cardRequired: false, overage: 'none', expiry: '12 months', notes: [] },
    applyUrl: 'https://example.org/gpu',
    sourceUrl: 'https://example.org/gpu',
    isExclusive: false,
    checkedAt: '2026-12-10',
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

  const sig = await signHmacSha256(env.SYNC_WEBHOOK_SECRET, payload);
  assert.equal(await verifyHmacSha256(env.SYNC_WEBHOOK_SECRET, payload, sig), true);

  const okRes = await handleRequest(
    new Request('https://perks.example.org/api/webhook/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig },
      body: payload,
    }),
    env
  );
  assert.equal(okRes.status, 200);

  const detailRes = await handleRequest(new Request('https://perks.example.org/perks/new-gpu-grant'), env);
  assert.equal(detailRes.status, 200);
  const detailHtml = await detailRes.text();
  assert.ok(detailHtml.includes('GPU Starter'));
});
