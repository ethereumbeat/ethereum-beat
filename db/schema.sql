-- Ethereum Beat — D1 schema
-- Apply with: wrangler d1 execute ethereum_beat --file db/schema.sql [--local|--remote]

CREATE TABLE IF NOT EXISTS metrics (
  metric_key TEXT NOT NULL,
  date TEXT NOT NULL,            -- YYYY-MM-DD
  value REAL NOT NULL,
  PRIMARY KEY (metric_key, date)
);

CREATE TABLE IF NOT EXISTS metric_meta (
  metric_key TEXT PRIMARY KEY,
  label TEXT,
  category TEXT,
  unit TEXT,
  description TEXT,
  source_name TEXT,
  source_url TEXT,
  featured INTEGER DEFAULT 0,
  sort INTEGER DEFAULT 0,
  agg_mode TEXT DEFAULT 'mean',  -- mean | sum | last
  caption TEXT,                  -- optional arc caption; overrides the delta line (dp10c)
  compare_window TEXT DEFAULT 'd' -- d|w|m|q|none: which window the delta compares over (PR C)
);

CREATE INDEX IF NOT EXISTS idx_metrics_date ON metrics (date);

-- One row per daily collector run: when it ran, which sources passed/failed,
-- a concise error summary, and whether a failure digest was alerted (for the
-- 24h de-dupe). /api/snapshot reads the latest finished_at to compute is_stale.
CREATE TABLE IF NOT EXISTS collector_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL,       -- ISO-8601
  finished_at TEXT NOT NULL,      -- ISO-8601
  ok TEXT NOT NULL,               -- JSON array of source names that succeeded
  failed TEXT NOT NULL,           -- JSON array of {source, error} that failed
  error_summary TEXT,             -- one-line digest of failures (NULL when all ok)
  rows INTEGER NOT NULL DEFAULT 0,
  alerted INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_collector_runs_finished ON collector_runs (finished_at);

-- ── Roadmap channel (CH 07). Separate tables from metric_meta on purpose:
--    the roadmap is editorial, forward-looking text, not a numeric series.
--    Machine fields (status/target/meta link) are refreshed from Forkcast;
--    the plain-language summaries + CROPS tags are hand-authored and never
--    overwritten by the refresh. ──
CREATE TABLE IF NOT EXISTS roadmap_upgrades (
  id TEXT PRIMARY KEY,              -- Forkcast id: fusaka, glamsterdam, hegota
  name TEXT NOT NULL,               -- display: Fusaka, Glamsterdam, Hegotá
  codename TEXT,                    -- "Fulu + Osaka" (decoration; may be null)
  status TEXT NOT NULL,             -- live | scheduled | testnet | devnet | planning | research
  category TEXT,                    -- upgrade | horizon (migration 008) | pq (the PQAI rail, CH 08)
  sort INTEGER NOT NULL DEFAULT 0,  -- timeline order (near-term low → horizon high)
  target_label TEXT,                -- human window: "Dec 2025 · live", "H2 2026 target"
  date_locked INTEGER NOT NULL DEFAULT 0, -- 1 ONLY when a mainnet date is actually fixed
  activation_date TEXT,             -- ISO date, only when live/locked
  summary TEXT,                     -- plain-language "what's coming" (editorial, non-financial)
  significance TEXT,                -- protocol/network-health significance (editorial)
  crops TEXT,                       -- comma list of CR,O,P,S this upgrade advances
  meta_eip_url TEXT,                -- ethereum-magicians meta thread
  source_name TEXT,
  source_url TEXT,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS roadmap_eips (
  upgrade_id TEXT NOT NULL,         -- FK roadmap_upgrades.id
  eip INTEGER NOT NULL,             -- EIP number (decorative token)
  title TEXT NOT NULL,              -- short human name: PeerDAS, ePBS, FOCIL
  inclusion TEXT NOT NULL,          -- included | scheduled | candidate | proposed | declined
  summary TEXT,                     -- one-line what it does (editorial, non-financial)
  rationale TEXT,                   -- fuller why-it-matters (editorial; migration 007)
  layer TEXT,                       -- EL | CL | EL+CL (execution / consensus; migration 007)
  crops TEXT,                       -- CR,O,P,S this EIP advances
  phase TEXT,                       -- Verge | Purge — horizon grouping; NULL otherwise (migration 008)
  sort INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (upgrade_id, eip)
);

-- ── PQAI channel (CH 08): the post-quantum EIP tracker (migration 009).
--    status + updated_at are refreshed daily from ethereum/EIPs; title, layer and
--    summary are editorial and never overwritten. The channel's rail lives in
--    roadmap_upgrades under category 'pq'. ──
CREATE TABLE IF NOT EXISTS pq_eips (
  eip INTEGER PRIMARY KEY,
  title TEXT,
  status TEXT,                      -- Draft | Review | Last Call | Final | Stagnant | Withdrawn | Living
  layer TEXT,                       -- EL | CL | EL+CL
  summary TEXT,                     -- one plain-language line (editorial, non-financial)
  updated_at TEXT                   -- ISO-8601, last successful status check
);
