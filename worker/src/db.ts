// SPDX-License-Identifier: Apache-2.0
// D1 database helpers for Perkules using positional bindings only.

import {
  type HubConfig,
  type PerkBucket,
  type PerkCategory,
  type PublicPerk,
  type RawPerkRecord,
  SAVINGS_TIERS,
  type SavingsTier,
  type VaultMode,
  isValidSlug,
  redactForPublic,
  safeJsonParse,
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
  HUB_TOPIC?: string;
  SITE_URL?: string;
  // Disabled in runtime; verified-member gating is reserved for Board #32 card PK-1a.
  MEMBER_GATE_MODE?: string;
  MCP_PROTOCOL_VERSION?: string;
  SYNC_WEBHOOK_SECRET?: string;
}

export interface UpsertPerkInput {
  id: string;
  provider: string;
  program: string;
  bucket: PerkBucket;
  category: PerkCategory;
  creditFirstUsd: number | null;
  creditMaxUsd: number | null;
  creditFirstComputed?: boolean;
  creditMaxComputed?: boolean;
  amountNote?: string;
  summary: string;
  covers?: readonly string[];
  requirements?: readonly string[];
  applySteps?: readonly string[];
  fundingRule?: string;
  term?: string | null;
  tags?: readonly string[];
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
  if (isValidSlug(options.bucket)) {
    clauses.push('bucket = ?');
    params.push(options.bucket);
  }
  if (isValidSlug(options.category)) {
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
      `INSERT INTO perks (
        id, provider, program, bucket, category,
        credit_first_usd, credit_max_usd, credit_first_computed, credit_max_computed, amount_note,
        summary, covers_json, requirements_json, apply_steps_json, funding_rule, term, tags_json,
        eligibility_json, traps_json, apply_url, source_url,
        is_exclusive, redemption_code, checked_at, active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        provider = excluded.provider,
        program = excluded.program,
        bucket = excluded.bucket,
        category = excluded.category,
        credit_first_usd = excluded.credit_first_usd,
        credit_max_usd = excluded.credit_max_usd,
        credit_first_computed = excluded.credit_first_computed,
        credit_max_computed = excluded.credit_max_computed,
        amount_note = excluded.amount_note,
        summary = excluded.summary,
        covers_json = excluded.covers_json,
        requirements_json = excluded.requirements_json,
        apply_steps_json = excluded.apply_steps_json,
        funding_rule = excluded.funding_rule,
        term = excluded.term,
        tags_json = excluded.tags_json,
        eligibility_json = excluded.eligibility_json,
        traps_json = excluded.traps_json,
        apply_url = excluded.apply_url,
        source_url = excluded.source_url,
        is_exclusive = excluded.is_exclusive,
        redemption_code = CASE
          WHEN excluded.redemption_code IS NOT NULL THEN excluded.redemption_code
          ELSE perks.redemption_code
        END,
        checked_at = excluded.checked_at,
        active = excluded.active`
    )
    .bind(
      input.id,
      input.provider,
      input.program,
      input.bucket,
      input.category,
      input.creditFirstUsd,
      input.creditMaxUsd,
      input.creditFirstComputed ? 1 : 0,
      input.creditMaxComputed ? 1 : 0,
      input.amountNote ?? '',
      input.summary,
      JSON.stringify(input.covers ?? []),
      JSON.stringify(input.requirements ?? []),
      JSON.stringify(input.applySteps ?? []),
      input.fundingRule ?? 'none',
      input.term ?? null,
      JSON.stringify(input.tags ?? []),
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

interface RawHubConfigRow {
  topic: string;
  hub_name: string;
  vault_mode: string;
  buckets_json: string;
  categories_json: string;
  tiers_json: string;
  updated_at: string;
}

export async function getHubConfig(db: D1DatabaseLike, env: Pick<WorkerEnv, 'COMMUNITY_NAME' | 'HUB_TOPIC'>): Promise<HubConfig> {
  const fallback: HubConfig = {
    topic: env.HUB_TOPIC || '',
    hubName: env.COMMUNITY_NAME || 'Community Perks Hub',
    vaultMode: 'dollar',
    buckets: [],
    categories: [],
    tiers: SAVINGS_TIERS,
    updatedAt: '',
  };
  try {
    const row = await db.prepare('SELECT * FROM hub_config WHERE id = 1').first<RawHubConfigRow>();
    if (!row) return fallback;
    const vaultMode: VaultMode = row.vault_mode === 'count' ? 'count' : 'dollar';
    const tiers = safeJsonParse<SavingsTier[]>(row.tiers_json, [...SAVINGS_TIERS]);
    const buckets = safeJsonParse<HubConfig['buckets']>(row.buckets_json, []);
    const categories = safeJsonParse<HubConfig['categories']>(row.categories_json, []);
    return {
      topic: row.topic || fallback.topic,
      hubName: row.hub_name || fallback.hubName,
      vaultMode,
      buckets: Array.isArray(buckets) ? buckets : [],
      categories: Array.isArray(categories) ? categories : [],
      tiers: Array.isArray(tiers) && tiers.length > 0 ? tiers : SAVINGS_TIERS,
      updatedAt: row.updated_at || '',
    };
  } catch {
    return fallback;
  }
}

export async function upsertHubConfig(db: D1DatabaseLike, config: HubConfig): Promise<void> {
  await db
    .prepare(
      `INSERT OR REPLACE INTO hub_config (
        id, topic, hub_name, vault_mode, buckets_json, categories_json, tiers_json, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      config.topic,
      config.hubName,
      config.vaultMode,
      JSON.stringify(config.buckets),
      JSON.stringify(config.categories),
      JSON.stringify(config.tiers),
      config.updatedAt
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
