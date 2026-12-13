-- SaltLens Cloudflare D1 Schema (SQLite)
-- Every query path must hit a B-tree index (zero SCAN TABLE).

CREATE TABLE IF NOT EXISTS pmbi_generics (
  drug_code TEXT PRIMARY KEY,
  generic_name TEXT NOT NULL,
  exact_match_key TEXT NOT NULL,
  salts_json TEXT NOT NULL,
  release_type TEXT NOT NULL CHECK (release_type IN ('IR', 'SR', 'ER', 'CR', 'DR', 'DT')),
  dosage_form TEXT NOT NULL,
  pack_size REAL NOT NULL,
  pack_unit TEXT NOT NULL,
  mrp_inr REAL NOT NULL,
  unit_price_inr REAL NOT NULL,
  is_nti INTEGER NOT NULL DEFAULT 0 CHECK (is_nti IN (0, 1)),
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pmbi_exact ON pmbi_generics(exact_match_key);

CREATE TABLE IF NOT EXISTS branded_drugs (
  id INTEGER PRIMARY KEY,
  brand_name TEXT NOT NULL,
  brand_name_norm TEXT NOT NULL,
  manufacturer TEXT NOT NULL,
  exact_match_key TEXT NOT NULL,
  salts_json TEXT NOT NULL,
  release_type TEXT NOT NULL CHECK (release_type IN ('IR', 'SR', 'ER', 'CR', 'DR', 'DT')),
  dosage_form TEXT NOT NULL,
  pack_size REAL NOT NULL,
  mrp_inr REAL NOT NULL,
  unit_price_inr REAL NOT NULL,
  is_nti INTEGER NOT NULL DEFAULT 0 CHECK (is_nti IN (0, 1)),
  source_dataset TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_brand_prefix ON branded_drugs(brand_name_norm);
CREATE INDEX IF NOT EXISTS idx_brand_exact ON branded_drugs(exact_match_key, unit_price_inr ASC);

CREATE TABLE IF NOT EXISTS nppa_ceilings (
  id INTEGER PRIMARY KEY,
  exact_match_key TEXT NOT NULL,
  formulation_desc TEXT NOT NULL,
  ceiling_price_per_unit REAL NOT NULL,
  unit_desc TEXT NOT NULL,
  notification_ref TEXT NOT NULL,
  effective_date TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_nppa_exact ON nppa_ceilings(exact_match_key);

CREATE TABLE IF NOT EXISTS cdsco_banned_fdcs (
  id INTEGER PRIMARY KEY,
  salt_signature TEXT NOT NULL,
  gazette_ref TEXT NOT NULL,
  ban_date TEXT NOT NULL,
  official_description TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cdsco_sig ON cdsco_banned_fdcs(salt_signature);
