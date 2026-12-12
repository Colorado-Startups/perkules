-- Topic-first Perkules D1 migration: dynamic bucket/category slugs via GLOB, rich 20-field perk columns,
-- hub_config storage, and safe foreign-key rebuild preserving perk_claims across DROP/RENAME.
PRAGMA defer_foreign_keys = on;

CREATE TABLE _mig_perk_claims (
  id INTEGER PRIMARY KEY,
  perk_id TEXT NOT NULL,
  member_domain TEXT NOT NULL,
  claimed_at TEXT NOT NULL
);

INSERT INTO _mig_perk_claims (id, perk_id, member_domain, claimed_at)
SELECT id, perk_id, member_domain, claimed_at FROM perk_claims;

DROP TABLE perk_claims;

CREATE TABLE perks_new (
  id TEXT PRIMARY KEY CHECK (length(id) > 0 AND id NOT GLOB '*[^a-z0-9_-]*'),
  provider TEXT NOT NULL,
  program TEXT NOT NULL,
  bucket TEXT NOT NULL CHECK (length(bucket) > 0 AND bucket NOT GLOB '*[^a-z0-9_-]*'),
  category TEXT NOT NULL CHECK (length(category) > 0 AND category NOT GLOB '*[^a-z0-9_-]*'),
  credit_first_usd INTEGER,
  credit_max_usd INTEGER,
  credit_first_computed INTEGER NOT NULL DEFAULT 0 CHECK (credit_first_computed IN (0, 1)),
  credit_max_computed INTEGER NOT NULL DEFAULT 0 CHECK (credit_max_computed IN (0, 1)),
  amount_note TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL,
  covers_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(covers_json)),
  requirements_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(requirements_json)),
  apply_steps_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(apply_steps_json)),
  funding_rule TEXT NOT NULL DEFAULT 'none',
  term TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags_json)),
  eligibility_json TEXT NOT NULL CHECK (json_valid(eligibility_json)),
  traps_json TEXT NOT NULL CHECK (json_valid(traps_json)),
  apply_url TEXT NOT NULL,
  source_url TEXT NOT NULL,
  is_exclusive INTEGER NOT NULL DEFAULT 0 CHECK (is_exclusive IN (0, 1)),
  redemption_code TEXT,
  checked_at TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
);

INSERT INTO perks_new (
  id, provider, program, bucket, category,
  credit_first_usd, credit_max_usd, summary,
  eligibility_json, traps_json, apply_url, source_url,
  is_exclusive, redemption_code, checked_at, active
)
SELECT
  id, provider, program, bucket, category,
  credit_first_usd, credit_max_usd, summary,
  eligibility_json, traps_json, apply_url, source_url,
  is_exclusive, redemption_code, checked_at, active
FROM perks;

DROP TABLE perks;
ALTER TABLE perks_new RENAME TO perks;

CREATE TABLE perk_claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  perk_id TEXT NOT NULL REFERENCES perks(id) ON DELETE CASCADE,
  member_domain TEXT NOT NULL,
  claimed_at TEXT NOT NULL
);

INSERT INTO perk_claims (id, perk_id, member_domain, claimed_at)
SELECT id, perk_id, member_domain, claimed_at FROM _mig_perk_claims;

DROP TABLE _mig_perk_claims;

CREATE INDEX IF NOT EXISTS idx_perks_active_bucket ON perks (active, bucket, category);
CREATE INDEX IF NOT EXISTS idx_perk_claims_perk ON perk_claims (perk_id, claimed_at);

CREATE TABLE IF NOT EXISTS hub_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  topic TEXT NOT NULL DEFAULT '',
  hub_name TEXT NOT NULL DEFAULT 'Community Perks Hub',
  vault_mode TEXT NOT NULL DEFAULT 'dollar' CHECK (vault_mode IN ('dollar', 'count')),
  buckets_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(buckets_json)),
  categories_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(categories_json)),
  tiers_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tiers_json)),
  updated_at TEXT NOT NULL DEFAULT ''
);

INSERT OR IGNORE INTO hub_config (id, topic, hub_name, vault_mode)
VALUES (1, '', 'Community Perks Hub', 'dollar');
