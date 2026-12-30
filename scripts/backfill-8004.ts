/**
 * ERC-8004 backfill (PQAI channel, CH 08): scans both registries from their
 * deployment block to head-64, writes every daily row to D1 and leaves the KV
 * checkpoint the daily collector resumes from. Same counting code as the cron.
 *
 * Usage:
 *   npm run backfill:8004               # production, through wrangler.ci.toml
 *   npm run backfill:8004 -- --local    # local wrangler dev state
 *   npm run backfill:8004 -- --dry-run  # scan and report, write nothing
 *
 * wrangler.ci.toml is gitignored: copy wrangler.toml to it and fill in the real
 * D1 and KV ids. Safe to re-run: rows are absolute values, INSERT OR REPLACE.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  blockDay,
  CHECKPOINT_KEY,
  CHUNK_BLOCKS,
  DEPLOY_BLOCK,
  fold,
  mergeCounts,
  safeHead,
  scanRange,
  verifyRegistries,
  type DayCounts,
} from '../worker/sources/erc8004.ts';

const local = process.argv.includes('--local');
const dryRun = process.argv.includes('--dry-run');
const CONFIG = 'wrangler.ci.toml';
const target = local ? ['--local'] : ['--remote', '-c', CONFIG];
const CONCURRENCY = 3; // gentle on a free public endpoint

async function main() {
  // fail before the scan, not after it
  if (!local && !dryRun && !existsSync(CONFIG)) {
    throw new Error(`${CONFIG} not found: copy wrangler.toml to it and fill in the real D1/KV ids`);
  }
  await verifyRegistries();
  const head = await safeHead();
  const starts: number[] = [];
  for (let b = DEPLOY_BLOCK; b <= head; b += CHUNK_BLOCKS) starts.push(b);
  console.log(`scanning ${DEPLOY_BLOCK}..${head} in ${starts.length} chunks`);

  const counts: DayCounts = new Map();
  let cursor = 0;
  let done = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (cursor < starts.length) {
        const from = starts[cursor++]!;
        // a chunk that still fails after its retries aborts the run: a gap would
        // silently understate every later total
        mergeCounts(counts, await scanRange(from, Math.min(from + CHUNK_BLOCKS - 1, head), 6));
        if (++done % 25 === 0) console.log(`  ${done}/${starts.length}`);
      }
    }),
  );

  const start = { block: DEPLOY_BLOCK - 1, day: await blockDay(DEPLOY_BLOCK), dayMints: 0, dayFeedback: 0, total: 0 };
  const { rows, next } = fold(start, counts, head, await blockDay(head));
  const feedback = [...counts.values()].reduce((n, c) => n + c.feedback, 0);
  console.log(`${next.total} identities, ${feedback} feedback events, ${rows.length} rows, checkpoint block ${next.block}`);
  if (dryRun) return;

  const dir = mkdtempSync(join(tmpdir(), 'backfill-8004-'));
  try {
    const file = join(dir, 'rows.sql');
    const lines: string[] = [];
    for (let i = 0; i < rows.length; i += 500) {
      const values = rows.slice(i, i + 500).map((r) => `('${r.metric_key}','${r.date}',${r.value})`);
      lines.push(`INSERT OR REPLACE INTO metrics (metric_key, date, value) VALUES ${values.join(',')};`);
    }
    writeFileSync(file, lines.join('\n'));
    const wrangler = (...args: string[]) => execFileSync('npx', ['wrangler', ...args], { stdio: 'inherit' });
    wrangler('d1', 'execute', 'ethereum_beat', ...target, '--file', file, '-y');
    // the checkpoint goes last, so it never gets ahead of the rows
    wrangler('kv', 'key', 'put', CHECKPOINT_KEY, JSON.stringify(next), '--binding', 'SNAP', ...target);
    // the snapshot was built without these rows; the next /api/snapshot rebuilds it
    wrangler('kv', 'key', 'delete', 'snapshot:latest', '--binding', 'SNAP', ...target);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  console.log('Backfill complete. Hit /api/snapshot to rebuild the snapshot.');
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
