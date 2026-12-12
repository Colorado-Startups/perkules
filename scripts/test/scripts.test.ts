import assert from 'node:assert/strict';
import test from 'node:test';
import { isPublicSafeHttpsUrl, validatePerkCatalog, validatePerkRecord } from '../discover_verify.ts';
import { checkFreshness } from '../freshness.ts';
import { signPayloadHmac, syncPerksToWorker } from '../sync_d1.ts';

test('discover_verify enforces https, SSRF private-host rules, checkedAt, slug format, and zero plaintext codes in git', () => {
  const valid = {
    id: 'local-cowork',
    provider: 'Denver Hub',
    program: 'Community Desk Pass',
    bucket: 'sponsor_exclusive',
    category: 'coworking',
    summary: 'Free day passes for verified members.',
    applyUrl: 'https://example.org/desk',
    sourceUrl: 'https://example.org/terms',
    isExclusive: true,
    redemptionCode: null,
    checkedAt: '2026-12-12',
  };
  assert.deepEqual(validatePerkCatalog([valid]), []);
  assert.ok(validatePerkRecord({ ...valid, redemptionCode: 'VIP-999' }).some((e) => e.includes('forbidden')));
  assert.ok(validatePerkRecord({ ...valid, applyUrl: 'http://example.org/desk' }).length > 0);
  for (const blocked of [
    'https://172.16.0.1/perk',
    'https://100.64.0.1/perk',
    'https://0.0.0.0/perk',
    'https://foo.localhost/perk',
    'https://[fd00::1]/perk',
  ]) {
    assert.equal(isPublicSafeHttpsUrl(blocked), false, `expected blocked URL: ${blocked}`);
  }
});

test('freshness flags stale dates, broken links, and blocks unsafe SSRF redirects', async () => {
  const visited: string[] = [];
  const results = await checkFreshness(
    [
      {
        id: 'ok',
        applyUrl: 'https://example.org/ok',
        sourceUrl: 'https://example.org/terms',
        checkedAt: '2026-12-10',
      },
      {
        id: 'old',
        applyUrl: 'https://example.org/missing',
        sourceUrl: 'https://example.org/terms',
        checkedAt: '2026-09-01',
      },
      {
        id: 'redirect-ssrf',
        applyUrl: 'https://example.org/redir-private',
        sourceUrl: 'https://example.org/redir-http',
        checkedAt: '2026-12-12',
      },
    ],
    {
      staleAfterDays: 30,
      nowIso: '2026-12-12T00:00:00Z',
      fetchImpl: async (url) => {
        visited.push(url);
        if (url.includes('redir-private')) {
          return {
            ok: false,
            status: 302,
            headers: { get: (k) => (k.toLowerCase() === 'location' ? 'https://127.0.0.1/admin' : null) },
          };
        }
        if (url.includes('redir-http')) {
          return {
            ok: false,
            status: 301,
            headers: { get: (k) => (k.toLowerCase() === 'location' ? 'http://example.org/insecure' : null) },
          };
        }
        return { ok: !url.includes('missing'), status: url.includes('missing') ? 404 : 200 };
      },
    }
  );
  assert.equal(results[0]?.stale, false);
  assert.equal(results[1]?.stale, true);
  assert.equal(results[1]?.applyStatus, 404);
  assert.equal(results[2]?.applyStatus, 'invalid_url');
  assert.equal(results[2]?.sourceStatus, 'invalid_url');
  assert.equal(visited.some((u) => u.includes('127.0.0.1') || u.startsWith('http://')), false);
});

test('sync_d1 computes HMAC-SHA256, normalizes checked_at, strips code fields, and enforces workerUrl safety', async () => {
  const sig = signPayloadHmac('secret', '{"a":1}');
  assert.ok(sig.startsWith('sha256='));

  const postedBodies: string[] = [];
  await syncPerksToWorker({
    workerUrl: 'https://perks.example.org',
    secret: 'secret-1',
    perks: [
      {
        id: 'member-perk',
        provider: 'Denver Hub',
        program: 'Community Desk',
        bucket: 'sponsor_exclusive',
        category: 'coworking',
        summary: 'Verified desk access.',
        applyUrl: 'https://example.org/desk',
        sourceUrl: 'https://example.org/terms',
        isExclusive: true,
        redemptionCode: null,
        checked_at: '2026-12-12',
      },
    ],
    fetchImpl: async (_url, init) => {
      postedBodies.push(String(init?.body ?? ''));
      return { ok: true, status: 200, text: async () => '{"status":"upserted"}' };
    },
  });
  const parsed = JSON.parse(postedBodies[0] ?? '{}') as Record<string, unknown>;
  assert.equal(parsed.checkedAt, '2026-12-12');
  assert.equal('checked_at' in parsed, false);
  assert.equal('redemptionCode' in parsed, false);
  assert.equal('redemption_code' in parsed, false);

  await assert.rejects(
    () =>
      syncPerksToWorker({
        workerUrl: 'http://insecure.example.org',
        secret: 's',
        perks: [],
        dryRun: true,
      }),
    /https/
  );
});
