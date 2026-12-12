#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Freshness and stale-date audit for discovered Perkules perks.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isPublicSafeHttpsUrl } from './discover_verify.ts';

export interface FreshnessTarget {
  id: string;
  applyUrl: string;
  sourceUrl: string;
  checkedAt: string;
}

export interface FreshnessResult {
  id: string;
  stale: boolean;
  daysOld: number;
  applyStatus: number | 'error' | 'invalid_url';
  sourceStatus: number | 'error' | 'invalid_url';
}

export type FetchLike = (
  input: string,
  init?: RequestInit
) => Promise<{ ok: boolean; status: number; headers?: { get(name: string): string | null } }>;

export function daysBetween(checkedAt: string, nowIso: string): number {
  const a = Date.parse(`${checkedAt}T00:00:00Z`);
  const b = Date.parse(`${nowIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 9999;
  return Math.floor((b - a) / 86_400_000);
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

async function fetchManualValidated(
  startUrl: string,
  method: 'HEAD' | 'GET',
  fetchImpl: FetchLike
): Promise<number | 'error' | 'invalid_url'> {
  let currentUrl = startUrl;
  for (let hop = 0; hop <= 5; hop += 1) {
    if (!isPublicSafeHttpsUrl(currentUrl)) return 'invalid_url';
    const res = await fetchImpl(currentUrl, {
      method,
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
    });
    if (!REDIRECT_STATUSES.has(res.status)) return res.status;
    const location = res.headers?.get('location');
    if (!location) return 'error';
    try {
      currentUrl = new URL(location, currentUrl).toString();
    } catch {
      return 'invalid_url';
    }
    if (!isPublicSafeHttpsUrl(currentUrl)) return 'invalid_url';
  }
  return 'error';
}

async function probeUrl(url: string, fetchImpl: FetchLike): Promise<number | 'error' | 'invalid_url'> {
  if (!isPublicSafeHttpsUrl(url)) return 'invalid_url';
  try {
    const headStatus = await fetchManualValidated(url, 'HEAD', fetchImpl);
    if (headStatus === 405 || headStatus === 403) {
      return await fetchManualValidated(url, 'GET', fetchImpl);
    }
    return headStatus;
  } catch {
    return 'error';
  }
}

export async function checkFreshness(
  targets: readonly FreshnessTarget[],
  options: { staleAfterDays?: number; nowIso?: string; fetchImpl?: FetchLike } = {}
): Promise<FreshnessResult[]> {
  const staleAfterDays = options.staleAfterDays ?? 30;
  const nowIso = options.nowIso ?? new Date().toISOString();
  const fetchImpl = options.fetchImpl ?? ((u, i) => fetch(u, i));
  const out: FreshnessResult[] = [];

  for (const t of targets) {
    const daysOld = daysBetween(t.checkedAt, nowIso);
    const [applyStatus, sourceStatus] = await Promise.all([
      probeUrl(t.applyUrl, fetchImpl),
      probeUrl(t.sourceUrl, fetchImpl),
    ]);
    out.push({
      id: t.id,
      stale: daysOld > staleAfterDays,
      daysOld,
      applyStatus,
      sourceStatus,
    });
  }
  return out;
}

export async function runSelfTest(): Promise<void> {
  const mockFetch: FetchLike = async (url) => {
    if (url.includes('broken')) return { ok: false, status: 404 };
    return { ok: true, status: 200 };
  };
  const results = await checkFreshness(
    [
      {
        id: 'fresh-perk',
        applyUrl: 'https://example.org/apply',
        sourceUrl: 'https://example.org/terms',
        checkedAt: '2026-12-10',
      },
      {
        id: 'stale-perk',
        applyUrl: 'https://example.org/broken',
        sourceUrl: 'http://insecure.example.org/terms',
        checkedAt: '2026-10-01',
      },
    ],
    { staleAfterDays: 30, nowIso: '2026-12-12T00:00:00Z', fetchImpl: mockFetch }
  );

  assert.equal(results[0]?.stale, false);
  assert.equal(results[0]?.applyStatus, 200);
  assert.equal(results[1]?.stale, true);
  assert.equal(results[1]?.applyStatus, 404);
  assert.equal(results[1]?.sourceStatus, 'invalid_url');
  console.log('freshness.ts --self-test passed (5 assertions).');
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes('--self-test')) {
    await runSelfTest();
    return;
  }
  const file = args[0];
  if (!file) {
    console.log('Usage: node scripts/freshness.ts [--self-test | <catalog.json>]');
    return;
  }
  const raw = JSON.parse(readFileSync(resolve(file), 'utf8')) as FreshnessTarget[];
  const results = await checkFreshness(raw);
  const broken = results.filter(
    (r) =>
      r.applyStatus === 'error' ||
      r.applyStatus === 'invalid_url' ||
      (typeof r.applyStatus === 'number' && r.applyStatus >= 400) ||
      r.sourceStatus === 'error' ||
      r.sourceStatus === 'invalid_url' ||
      (typeof r.sourceStatus === 'number' && r.sourceStatus >= 400)
  );
  console.log(JSON.stringify({ checked: results.length, brokenCount: broken.length, results }, null, 2));
  if (broken.length > 0) process.exit(1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  void main();
}
