#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Fail-closed AI topic discovery and sponsor perk JSON validator.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PRIVATE_SUFFIX_RE = /^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.home\.arpa)$/i;

function isPrivateOrReservedHost(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/\.$/, '');
  if (!host || PRIVATE_SUFFIX_RE.test(host)) return true;
  // Reject IPv6 literals ([::1], [fc00::...], [fe80::...], [::ffff:...]) and raw numeric IPs.
  if (host.startsWith('[') || host.includes(':')) return true;
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) return true;

  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
  }
  return false;
}

export interface PerkPayload {
  id: string;
  provider: string;
  program: string;
  bucket: string;
  category: string;
  creditFirstUsd?: number | null;
  creditMaxUsd?: number | null;
  amountNote?: string;
  summary: string;
  covers?: readonly string[];
  requirements?: readonly string[];
  applySteps?: readonly string[];
  fundingRule?: string;
  term?: string | null;
  eligibility?: {
    incorporatedRequired?: boolean;
    maxAgeYears?: number | null;
    fundingRule?: string;
    needsPartner?: boolean;
  };
  traps?: {
    cardRequired?: boolean | null;
    overage?: string;
    expiry?: string;
    trainsOnData?: boolean | null;
    notes?: readonly string[];
  };
  applyUrl: string;
  sourceUrl: string;
  isExclusive?: boolean;
  redemptionCode?: string | null;
  redemption_code?: string | null;
  checkedAt?: string;
  checked_at?: string;
}

export function isPublicSafeHttpsUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (!parsed.hostname.includes('.')) return false;
    if (isPrivateOrReservedHost(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

export function validatePerkRecord(raw: unknown, where = 'perk'): string[] {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return [`${where}: must be an object`];
  }
  const obj = raw as Record<string, unknown>;

  for (const field of ['id', 'bucket', 'category'] as const) {
    if (typeof obj[field] !== 'string' || !SLUG_RE.test(obj[field])) {
      errors.push(`${where}.${field}: must be a lowercase slug`);
    }
  }
  for (const field of ['provider', 'program', 'summary'] as const) {
    if (typeof obj[field] !== 'string' || !obj[field].trim()) {
      errors.push(`${where}.${field}: must be a non-empty string`);
    }
  }
  if (!isPublicSafeHttpsUrl(obj.applyUrl)) {
    errors.push(`${where}.applyUrl: must be a public https:// URL`);
  }
  if (!isPublicSafeHttpsUrl(obj.sourceUrl)) {
    errors.push(`${where}.sourceUrl: must be a public https:// URL`);
  }

  const checked = obj.checkedAt ?? obj.checked_at;
  if (typeof checked !== 'string' || !DATE_RE.test(checked)) {
    errors.push(`${where}.checkedAt: must be YYYY-MM-DD`);
  }

  if (obj.redemptionCode != null || obj.redemption_code != null) {
    errors.push(`${where}: plaintext redemptionCode/redemption_code is forbidden in public git`);
  }

  if (obj.creditFirstUsd !== undefined && obj.creditFirstUsd !== null) {
    if (typeof obj.creditFirstUsd !== 'number' || !Number.isFinite(obj.creditFirstUsd) || obj.creditFirstUsd < 0) {
      errors.push(`${where}.creditFirstUsd: must be null or finite non-negative number`);
    }
  }
  if (obj.creditMaxUsd !== undefined && obj.creditMaxUsd !== null) {
    if (typeof obj.creditMaxUsd !== 'number' || !Number.isFinite(obj.creditMaxUsd) || obj.creditMaxUsd < 0) {
      errors.push(`${where}.creditMaxUsd: must be null or finite non-negative number`);
    }
  }
  if (
    typeof obj.creditFirstUsd === 'number' &&
    typeof obj.creditMaxUsd === 'number' &&
    obj.creditFirstUsd > obj.creditMaxUsd
  ) {
    errors.push(`${where}: creditFirstUsd cannot exceed creditMaxUsd`);
  }

  for (const txt of [obj.provider, obj.program, obj.summary, obj.amountNote]) {
    if (typeof txt === 'string' && /[\u2014\u2013]/.test(txt)) {
      errors.push(`${where}: em or en dash forbidden`);
    }
  }

  return errors;
}

export function validatePerkCatalog(items: unknown): string[] {
  if (!Array.isArray(items)) return ['catalog must be a JSON array'];
  const errors: string[] = [];
  const seen = new Set<string>();
  items.forEach((item, idx) => {
    errors.push(...validatePerkRecord(item, `perks[${idx}]`));
    if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).id === 'string') {
      const id = (item as Record<string, unknown>).id as string;
      if (seen.has(id)) errors.push(`perks[${idx}]: duplicate id ${id}`);
      seen.add(id);
    }
  });
  return errors;
}

export function runSelfTest(): void {
  const valid: PerkPayload = {
    id: 'oss-ci-credits',
    provider: 'Example Cloud',
    program: 'OSS CI Credits',
    bucket: 'open-source',
    category: 'ci-cd',
    creditFirstUsd: 500,
    creditMaxUsd: 5000,
    summary: 'Monthly runner credits for open-source maintainers.',
    applyUrl: 'https://example.org/oss-apply',
    sourceUrl: 'https://example.org/oss-terms',
    checkedAt: '2026-12-12',
    isExclusive: true,
    redemptionCode: null,
  };
  assert.equal(validatePerkCatalog([valid]).length, 0);

  assert.equal(validatePerkRecord({ ...valid, id: 'Bad Slug' }).length > 0, true);
  assert.equal(validatePerkRecord({ ...valid, applyUrl: 'http://example.org/a' }).length > 0, true);
  assert.equal(validatePerkRecord({ ...valid, sourceUrl: 'https://localhost/terms' }).length > 0, true);
  assert.equal(validatePerkRecord({ ...valid, checkedAt: '12/12/2026' }).length > 0, true);
  assert.equal(validatePerkRecord({ ...valid, redemption_code: 'LEAK-123' }).length > 0, true);
  assert.equal(validatePerkCatalog([valid, valid]).some((e) => e.includes('duplicate id')), true);
  console.log('discover_verify.ts --self-test passed (7 assertions).');
}

function main(): void {
  const args = process.argv.slice(2);
  if (args.includes('--self-test')) {
    runSelfTest();
    return;
  }
  const target = args[0];
  if (!target) {
    console.log('Usage: node scripts/discover_verify.ts [--self-test | <catalog.json>]');
    return;
  }
  const parsed: unknown = JSON.parse(readFileSync(resolve(target), 'utf8'));
  const rows = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).rows)
      ? (parsed as Record<string, unknown>).rows
      : parsed;
  const errs = validatePerkCatalog(rows);
  if (errs.length > 0) {
    for (const e of errs) console.error(e);
    process.exit(1);
  }
  console.log(`discover_verify: valid (${Array.isArray(rows) ? rows.length : 0} perks).`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main();
}
