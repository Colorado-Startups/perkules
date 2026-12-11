-- Perkules D1 schema (Apache-2.0): perks catalog, member claim counters, and URL freshness runs.
CREATE TABLE IF NOT EXISTS perks (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  program TEXT NOT NULL,
  bucket TEXT NOT NULL CHECK (bucket IN ('incorporated', 'funded_or_partner', 'sponsor_exclusive')),
  category TEXT NOT NULL CHECK (category IN ('cloud-gpu', 'dev-tools', 'ai-inference', 'design-productivity', 'finance-legal', 'analytics', 'security', 'other')),
  credit_first_usd INTEGER,
  credit_max_usd INTEGER,
  summary TEXT NOT NULL,
  eligibility_json TEXT NOT NULL CHECK (json_valid(eligibility_json)),
  traps_json TEXT NOT NULL CHECK (json_valid(traps_json)),
  apply_url TEXT NOT NULL,
  source_url TEXT NOT NULL,
  is_exclusive INTEGER NOT NULL DEFAULT 0 CHECK (is_exclusive IN (0, 1)),
  redemption_code TEXT,
  checked_at TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
);

CREATE INDEX IF NOT EXISTS idx_perks_active_bucket ON perks (active, bucket, category);

CREATE TABLE IF NOT EXISTS perk_claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  perk_id TEXT NOT NULL REFERENCES perks(id) ON DELETE CASCADE,
  member_domain TEXT NOT NULL,
  claimed_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_perk_claims_perk ON perk_claims (perk_id, claimed_at);

CREATE TABLE IF NOT EXISTS freshness_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  checked_at TEXT NOT NULL,
  urls_checked INTEGER NOT NULL DEFAULT 0,
  broken_count INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT ''
);
