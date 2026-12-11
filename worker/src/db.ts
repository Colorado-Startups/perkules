// SPDX-License-Identifier: Apache-2.0
// D1 database helpers for Perkules using positional bindings only.

import {
  type PerkBucket,
  type PerkCategory,
  type PublicPerk,
  type RawPerkRecord,
  redactForPublic,
} from './domain.ts';

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{ success: boolean }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
}

export interface WorkerEnv {
  DB: D1DatabaseLike;
  COMMUNITY_NAME?: string;
  SITE_URL?: string;
  MEMBER_GATE_MODE?: string;
  ALLOWED_MEMBER_DOMAINS?: string;
  MCP_PROTOCOL_VERSION?: string;
  SYNC_WEBHOOK_SECRET?: string;
  MEMBER_PASSCODE_HMAC_KEY?: string;
}

export interface UpsertPerkInput {
  id: string;
  provider: string;
  program: string;
  bucket: PerkBucket;
  category: PerkCategory;
  creditFirstUsd: number | null;
  creditMaxUsd: number | null;
  summary: string;
  eligibilityJson: string;
  trapsJson: string;
  applyUrl: string;
  sourceUrl: string;
  isExclusive: boolean;
  redemptionCode: string | null;
  checkedAt: string;
  active: boolean;
}

export async function listPerks(
  db: D1DatabaseLike,
  options: { bucket?: string; category?: string; includeExclusiveCode?: boolean } = {}
): Promise<PublicPerk[]> {
  const clauses = ['active = 1'];
  const params: unknown[] = [];
  if (options.bucket && ['incorporated', 'funded_or_partner', 'sponsor_exclusive'].includes(options.bucket)) {
    clauses.push('bucket = ?');
    params.push(options.bucket);
  }
  if (
    options.category &&
    [
      'cloud-gpu',
      'dev-tools',
      'ai-inference',
      'design-productivity',
      'finance-legal',
      'analytics',
      'security',
      'other',
    ].includes(options.category)
  ) {
    clauses.push('category = ?');
    params.push(options.category);
  }
  const sql = `SELECT * FROM perks WHERE ${clauses.join(' AND ')} ORDER BY COALESCE(credit_max_usd, 0) DESC, provider ASC`;
  const res = await db
    .prepare(sql)
    .bind(...params)
    .all<RawPerkRecord>();
  return res.results.map((r) => redactForPublic(r, Boolean(options.includeExclusiveCode)));
}

export async function getPerk(
  db: D1DatabaseLike,
  id: string,
  includeExclusiveCode = false
): Promise<PublicPerk | null> {
  const row = await db
    .prepare('SELECT * FROM perks WHERE id = ? AND active = 1')
    .bind(id)
    .first<RawPerkRecord>();
  return row ? redactForPublic(row, includeExclusiveCode) : null;
}

export async function upsertPerk(db: D1DatabaseLike, input: UpsertPerkInput): Promise<void> {
  await db
    .prepare(
      `INSERT OR REPLACE INTO perks (
        id, provider, program, bucket, category,
        credit_first_usd, credit_max_usd, summary,
        eligibility_json, traps_json, apply_url, source_url,
        is_exclusive, redemption_code, checked_at, active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      input.id,
      input.provider,
      input.program,
      input.bucket,
      input.category,
      input.creditFirstUsd,
      input.creditMaxUsd,
      input.summary,
      input.eligibilityJson,
      input.trapsJson,
      input.applyUrl,
      input.sourceUrl,
      input.isExclusive ? 1 : 0,
      input.redemptionCode,
      input.checkedAt,
      input.active ? 1 : 0
    )
    .run();
}

export async function recordFreshnessRun(
  db: D1DatabaseLike,
  checkedAt: string,
  urlsChecked: number,
  brokenCount: number,
  notes: string
): Promise<void> {
  await db
    .prepare('INSERT INTO freshness_runs (checked_at, urls_checked, broken_count, notes) VALUES (?, ?, ?, ?)')
    .bind(checkedAt, urlsChecked, brokenCount, notes)
    .run();
}
