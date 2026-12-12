import assert from 'node:assert/strict';
import test from 'node:test';
import { validatePerkCatalog, validatePerkRecord } from '../discover_verify.ts';
import { checkFreshness } from '../freshness.ts';
import { signPayloadHmac, syncPerksToWorker } from '../sync_d1.ts';

test('discover_verify enforces https, checkedAt, slug format, and zero plaintext codes in git', () => {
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
});

test('freshness flags stale dates and broken or non-https links', async () => {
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
    ],
    {
      staleAfterDays: 30,
      nowIso: '2026-12-12T00:00:00Z',
      fetchImpl: async (url) => ({ ok: !url.includes('missing'), status: url.includes('missing') ? 404 : 200 }),
    }
  );
  assert.equal(results[0]?.stale, false);
  assert.equal(results[1]?.stale, true);
  assert.equal(results[1]?.applyStatus, 404);
});

test('sync_d1 computes HMAC-SHA256 signatures and enforces workerUrl safety', async () => {
  const sig = signPayloadHmac('secret', '{"a":1}');
  assert.ok(sig.startsWith('sha256='));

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
