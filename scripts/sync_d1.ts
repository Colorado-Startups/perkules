#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// HMAC-SHA256 sync script pushing validated perks into Perkules Worker POST /api/webhook/sync.

import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isPublicSafeHttpsUrl, validatePerkCatalog, type PerkPayload } from './discover_verify.ts';

export function signPayloadHmac(secret: string, body: string): string {
  return 'sha256=' + createHmac('sha256', secret).update(body, 'utf8').digest('hex');
}

export async function syncPerksToWorker(options: {
  workerUrl: string;
  secret: string;
  perks: readonly PerkPayload[];
  hubConfig?: Record<string, unknown>;
  dryRun?: boolean;
  fetchImpl?: (input: string, init?: RequestInit) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;
}): Promise<{ synced: number; dryRun: boolean }> {
  if (!isPublicSafeHttpsUrl(options.workerUrl)) {
    throw new Error('workerUrl must be a public https:// URL');
  }
  const errs = validatePerkCatalog(options.perks);
  if (errs.length > 0) {
    throw new Error(`Invalid perks catalog:\n${errs.join('\n')}`);
  }
  const endpoint = `${options.workerUrl.replace(/\/+$/, '')}/api/webhook/sync`;
  const fetchImpl = options.fetchImpl ?? ((u, i) => fetch(u, i));

  if (options.dryRun) {
    return { synced: options.perks.length, dryRun: true };
  }
  if (!options.secret) {
    throw new Error('SYNC_WEBHOOK_SECRET is required unless --dry-run is set');
  }

  let synced = 0;
  for (let i = 0; i < options.perks.length; i += 1) {
    const perk = options.perks[i]!;
    const outbound: Record<string, unknown> = { ...perk };
    delete outbound.redemptionCode;
    delete outbound.redemption_code;
    const checked = perk.checkedAt ?? perk.checked_at;
    if (typeof checked === 'string') {
      outbound.checkedAt = checked;
    }
    delete outbound.checked_at;
    const body = JSON.stringify(i === 0 && options.hubConfig ? { hubConfig: options.hubConfig, ...outbound } : outbound);
    const sig = signPayloadHmac(options.secret, body);
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': sig,
      },
      body,
    });
    if (!res.ok) {
      throw new Error(`Sync failed for ${perk.id}: HTTP ${res.status} ${await res.text()}`);
    }
    synced += 1;
  }
  return { synced, dryRun: false };
}

export async function runSelfTest(): Promise<void> {
  const sig = signPayloadHmac('secret-1', '{"id":"x"}');
  assert.equal(sig.startsWith('sha256='), true);
  assert.equal(sig.length, 7 + 64);

  const calls: { url: string; sig: string | null }[] = [];
  const res = await syncPerksToWorker({
    workerUrl: 'https://perks.example.org',
    secret: 'secret-1',
    perks: [
      {
        id: 'oss-ci',
        provider: 'Forge',
        program: 'OSS CI',
        bucket: 'open-source',
        category: 'ci-cd',
        summary: 'CI credits.',
        applyUrl: 'https://example.org/apply',
        sourceUrl: 'https://example.org/terms',
        checkedAt: '2026-12-12',
      },
    ],
    hubConfig: { topic: 'OSS Dev Tools', vaultMode: 'count' },
    fetchImpl: async (url, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ url, sig: headers['x-hub-signature-256'] ?? null });
      return { ok: true, status: 200, text: async () => '{"status":"upserted"}' };
    },
  });
  assert.equal(res.synced, 1);
  assert.equal(calls[0]?.url, 'https://perks.example.org/api/webhook/sync');
  assert.equal(Boolean(calls[0]?.sig?.startsWith('sha256=')), true);
  console.log('sync_d1.ts --self-test passed (5 assertions).');
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes('--self-test')) {
    await runSelfTest();
    return;
  }
  const fileArg = args.find((a) => !a.startsWith('--'));
  const workerUrl = process.env.PERKULES_SITE_URL || '';
  const secret = process.env.SYNC_WEBHOOK_SECRET || '';
  const dryRun = args.includes('--dry-run');

  if (!fileArg || !workerUrl) {
    console.log('Usage: PERKULES_SITE_URL=https://... SYNC_WEBHOOK_SECRET=... node scripts/sync_d1.ts <perks.json> [--dry-run]');
    return;
  }
  const perks = JSON.parse(readFileSync(resolve(fileArg), 'utf8')) as PerkPayload[];
  const out = await syncPerksToWorker({ workerUrl, secret, perks, dryRun });
  console.log(JSON.stringify(out));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  void main();
}
