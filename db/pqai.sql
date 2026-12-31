-- Ethereum Beat — PQAI channel seed (CH 08).
-- Apply with: wrangler d1 execute ethereum_beat --file db/pqai.sql [--local|--remote]
-- Needs db/schema.sql (fresh) or migrations 006, 008 and 009 (existing DB).
-- Idempotent. Re-running it keeps the pq_eips statuses the collector refreshed.
--
-- VOICE: protocol health only. No ETH- or dollar-denominated exposure, no payment
-- volume. PQ metrics evidence S (security); ERC-8004 metrics evidence O (open
-- source & free). The mapping lives in src/lib/metrics.ts (cropsCategory).

-- ── metric_meta ──────────────────────────────────────────────────────────────
INSERT OR REPLACE INTO metric_meta
  (metric_key, label, category, unit, description, source_name, source_url, featured, sort, agg_mode, compare_window)
VALUES
  ('pq_bls_validators', 'Validators signing with BLS', 'pqai', 'count',
   'Active validators whose votes rest on BLS signatures, which a large enough quantum computer could forge. Every one of them has to move to new keys.',
   'Beacon API (PublicNode)', 'https://ethereum-beacon-api.publicnode.com', 0, 300, 'last', 'm'),
  ('pq_registered_share', 'Validators with post-quantum keys', 'pqai', 'pct',
   'Share of active validators that have registered a post-quantum key on mainnet. It is zero because no mainnet registry exists yet.',
   'computed from protocol state', 'https://pq.ethereum.org/plan/', 0, 310, 'last', 'none'),
  ('ai_8004_agents', 'Agent identities registered', 'pqai', 'count',
   'Identities ever minted in the ERC-8004 registry on Ethereum mainnet. These are registered identities, not proof of working agents.',
   'ERC-8004 registry (Ethereum mainnet)', 'https://eips.ethereum.org/EIPS/eip-8004', 0, 320, 'last', 'm'),
  ('ai_8004_new', 'New agent identities per day', 'pqai', 'count',
   'Identities minted in the ERC-8004 registry on each complete UTC day. Minting is open to anyone, so bursts are often one party registering in bulk.',
   'ERC-8004 registry (Ethereum mainnet)', 'https://eips.ethereum.org/EIPS/eip-8004', 0, 330, 'sum', 'w'),
  ('ai_8004_feedback', 'Agent feedback events per day', 'pqai', 'count',
   'Events logged by the ERC-8004 reputation registry on each complete UTC day. It shows whether anyone is rating agents in the open.',
   'ERC-8004 registry (Ethereum mainnet)', 'https://eips.ethereum.org/EIPS/eip-8004', 0, 340, 'sum', 'w');

-- ── pq_eips ──────────────────────────────────────────────────────────────────
-- status is the value read from ethereum/EIPs on 2026-12-30. On conflict only the
-- editorial columns move, so a re-seed never rolls a refreshed status back.
INSERT INTO pq_eips (eip, title, status, layer, summary, updated_at)
VALUES
  (7932, 'Secondary signature algorithms', 'Draft', 'EL',
   'A shared registry that lets Ethereum add new signature types without redesigning transactions each time.', '2026-12-30T00:00:00Z'),
  (8051, 'ML-DSA verification precompile', 'Draft', 'EL',
   'Lets contracts cheaply check ML-DSA signatures, the lattice scheme NIST standardised as FIPS 204.', '2026-12-30T00:00:00Z'),
  (8052, 'Falcon verification precompile', 'Draft', 'EL',
   'Lets contracts cheaply check Falcon signatures, which are smaller than most post-quantum alternatives.', '2026-12-30T00:00:00Z'),
  (8141, 'Frame transaction', 'Draft', 'EL',
   'Lets an account define how its transactions are validated, so it can move to post-quantum signatures.', '2026-12-30T00:00:00Z'),
  (8355, 'ML-DSA precompiles, three levels', 'Draft', 'EL',
   'Another route to ML-DSA checks in contracts, covering three NIST security levels with one simple input.', '2026-12-30T00:00:00Z'),
  (8450, 'Post-quantum consensus key registry', 'Draft', 'CL',
   'Validators and builders register dormant hash-based keys before the switch. The current plan follows EIP-8483 for this step.', '2026-12-30T00:00:00Z'),
  (8538, 'SLH-DSA verification precompiles', 'Draft', 'EL',
   'Lets contracts check SLH-DSA signatures, the hash-based scheme NIST standardised as FIPS 205.', '2026-12-30T00:00:00Z')
ON CONFLICT(eip) DO UPDATE SET
  title = excluded.title, layer = excluded.layer, summary = excluded.summary;

-- ── the pq rail: roadmap_upgrades, category 'pq' ─────────────────────────────
-- Kept out of /roadmap, /api/roadmap and RSS by worker/roadmap.ts. Names are the
-- slots where each piece of work was first sketched; target_label and summary say
-- where the sources put it now (pq.ethereum.org plan, 30 Dec 2026 review draft;
-- strawmap.org, 14 Dec 2026 draft). Nothing here is locked.
DELETE FROM roadmap_upgrades WHERE category = 'pq';
INSERT INTO roadmap_upgrades
  (id, name, codename, status, category, sort, target_label, date_locked, activation_date,
   summary, significance, crops, meta_eip_url, source_name, source_url, updated_at)
VALUES
  ('pq-i-star', 'I*', 'PQ key registry', 'planning', 'pq', 110, 'now planned for Heze', 0, NULL,
   'Validators register hash-based keys before anything switches over. The plan has pulled this forward to Heze, one fork before I* (now named Izar).',
   'Registering early means the later switch does not wait on hundreds of thousands of keys at once.',
   'S', NULL, 'pq.ethereum.org + strawmap.org', 'https://pq.ethereum.org/plan/', '2026-12-30'),
  ('pq-j-star', 'J*', 'PQ signature precompiles', 'research', 'pq', 120, 'no fork in the current drafts', 0, NULL,
   'Cheap checks for post-quantum signatures inside contracts. The current drafts give this no fork; accounts are due to get there through frame transactions in Bogotá.',
   'Contracts and wallets need an affordable way to verify the new, larger signatures.',
   'S', NULL, 'pq.ethereum.org + strawmap.org', 'https://pq.ethereum.org/plan/', '2026-12-30'),
  ('pq-l-star', 'L*', 'PQ attestations + leanVM', 'devnet', 'pq', 130, 'attestations now scheduled for Izar', 0, NULL,
   'Validators vote with hash-based signatures. An interim design, PQ Orbit, is now scheduled for Izar without waiting for leanVM, the proof system meant to compress those signatures.',
   'This is the step that takes consensus off BLS. Under the interim draft, fewer validators vote each epoch.',
   'S', NULL, 'pq.ethereum.org + strawmap.org', 'https://pq.ethereum.org/plan/', '2026-12-30'),
  ('pq-m-star', 'M*', 'PQ aggregation + PQ blobs', 'research', 'pq', 140, 'no date', 0, NULL,
   'Aggregated signatures bring every validator back to voting, and hash-based commitments replace KZG for blobs. Both wait on leanVM; the plan gives neither a date.',
   'Until this lands, blob data still leans on elliptic curves.',
   'S', NULL, 'pq.ethereum.org + strawmap.org', 'https://pq.ethereum.org/plan/', '2026-12-30'),
  ('pq-devnet-2', 'pq-devnet-2', NULL, 'retired', 'pq', 190, 'launched 8 Dec 2026 · 65,536 validators', 0, NULL,
   'Replaced by pq-devnet-3 on 10 Dec. Testing continues on orb-devnet-1, live since 28 Dec.',
   NULL, 'S', NULL, 'pq.ethereum.org', 'https://pq.ethereum.org/plan/', '2026-12-30');
