-- Pass 27: PQAI channel (CH 08) — post-quantum readiness + onchain agent identity.
-- ADDITIVE: one new table, pq_eips. No existing table is altered. The roadmap
-- rows this channel adds (category 'pq') reuse roadmap_upgrades from 006/008.
-- Machine fields (status, updated_at) are refreshed daily from ethereum/EIPs;
-- title, layer and summary are hand-written and never overwritten.
--
-- ⚠ MANUAL REMOTE STEP. Fresh installs get this table from db/schema.sql, but
-- production D1 already exists and the deploy pipeline never runs migrations, so
-- apply by hand to remote, then run the seed (metric_meta + pq_eips + pq rail):
--
--   wrangler d1 execute ethereum_beat --remote -c wrangler.ci.toml --file db/migrations/009_pqai.sql
--   wrangler d1 execute ethereum_beat --remote -c wrangler.ci.toml --file db/pqai.sql
--
-- The seed adds metric_meta rows, so bust the metric snapshot and rebuild it:
--   wrangler kv key delete --binding=SNAP snapshot:latest --remote -c wrangler.ci.toml
--   curl -s https://ethereumbeat.org/api/snapshot > /dev/null
--
-- Then backfill the ERC-8004 history. Until this runs the erc-8004 collector has
-- no checkpoint and reports itself as failed, and the agents band stays hidden:
--   npm run backfill:8004
--
-- Idempotent (CREATE TABLE IF NOT EXISTS).

CREATE TABLE IF NOT EXISTS pq_eips (
  eip INTEGER PRIMARY KEY,
  title TEXT,
  status TEXT,
  layer TEXT,
  summary TEXT,
  updated_at TEXT
);
