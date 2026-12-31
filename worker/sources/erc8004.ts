import { fetchJson, type Row, type Source } from './types.ts';

/**
 * ERC-8004 agent registries on Ethereum mainnet (PQAI channel, CH 08).
 *
 * Identity Registry: every mint is an ERC-721 Transfer from the zero address.
 * Reputation Registry: every log counts as one feedback event.
 *
 * The scan resumes from a KV checkpoint that carries the running totals, not only
 * the block, so rows are absolute values derived from checkpoint + logs. If a run
 * dies between the D1 upsert and the checkpoint write, the next run recomputes the
 * same rows instead of double-counting.
 *
 * ai_8004_new and ai_8004_feedback are written for complete UTC days only: the
 * cron runs at 06:00 UTC, and a quarter of a day charted beside full ones would
 * read as a collapse (same rule as growthepie's partial day).
 */

export const IDENTITY_REGISTRY = '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432';
export const REPUTATION_REGISTRY = '0x8004BAa17C55a88189AE136b182e5fdA19dE9b63';
/** block the identity registry proxy was deployed in (29 Jan 2026) */
export const DEPLOY_BLOCK = 24_339_871;

export const CHECKPOINT_KEY = 'pqai:8004:block';
export const CHUNK_BLOCKS = 10_000;
const MAX_CHUNKS = 20;
/** stay two epochs behind the head, clear of reorgs */
export const CONFIRMATIONS = 64;

const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const FROM_ZERO = `0x${'0'.repeat(64)}`;

// Verified 2026-12-30. PublicNode only serves logs from the last ~10,000 blocks,
// which covers a daily top-up. MEV Blocker serves 10,000-block ranges back to
// deployment, so it carries catch-up runs and the backfill, but it stalls or
// throttles now and then. Tenderly's gateway serves the same history in ranges of
// up to 1,500 blocks: its refusal of a wider one makes getLogs halve the range
// until it fits. dRPC and 1RPC cap at 100 and 50 blocks and are no use here.
const ENDPOINTS = [
  'https://ethereum-rpc.publicnode.com',
  'https://rpc.mevblocker.io',
  'https://gateway.tenderly.co/public/mainnet',
];
// stalled requests answer at once on retry, so give up on them early
const TIMEOUT_MS = 4_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Log {
  blockNumber: string;
  blockTimestamp?: string;
}

const TOO_LARGE = /more than \d+ results|block range too large/i;
class TooLarge extends Error {}

async function rpc<T>(method: string, params: unknown[], attempts = 2): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    if (i > 0) await sleep(500 * 2 ** (i - 1));
    for (const url of ENDPOINTS) {
      try {
        const res = await fetchJson<{ result?: T; error?: { message?: string } }>(
          url,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
          },
          TIMEOUT_MS,
        );
        // a result that is too large is not worth retrying: getLogs splits it
        if (res.error && TOO_LARGE.test(JSON.stringify(res.error))) throw new TooLarge();
        if (res.error) throw new Error(`${method}: ${res.error.message ?? 'rpc error'}`);
        if (res.result === undefined || res.result === null) throw new Error(`${method}: empty result`);
        return res.result;
      } catch (err) {
        if (err instanceof TooLarge) throw err;
        last = err;
      }
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

const hex = (n: number) => `0x${n.toString(16)}`;
const dayOf = (unixSeconds: number) => new Date(unixSeconds * 1000).toISOString().slice(0, 10);

/** logs for one range, halving it when the node says the result is too large */
async function getLogs(address: string, topics: string[], from: number, to: number, attempts: number): Promise<Log[]> {
  try {
    const filter = { address, fromBlock: hex(from), toBlock: hex(to), ...(topics.length ? { topics } : {}) };
    return await rpc<Log[]>('eth_getLogs', [filter], attempts);
  } catch (err) {
    if (from < to && err instanceof TooLarge) {
      const mid = Math.floor((from + to) / 2);
      return [
        ...(await getLogs(address, topics, from, mid, attempts)),
        ...(await getLogs(address, topics, mid + 1, to, attempts)),
      ];
    }
    throw err;
  }
}

export type DayCounts = Map<string, { mints: number; feedback: number }>;

/** count both registries' logs per UTC day over [from, to] */
export async function scanRange(from: number, to: number, attempts = 2): Promise<DayCounts> {
  const [mints, feedback] = await Promise.all([
    getLogs(IDENTITY_REGISTRY, [TRANSFER, FROM_ZERO], from, to, attempts),
    getLogs(REPUTATION_REGISTRY, [], from, to, attempts),
  ]);
  const days: DayCounts = new Map();
  const add = (log: Log, field: 'mints' | 'feedback') => {
    // both endpoints return blockTimestamp; without it a log has no day
    const ts = Number(log.blockTimestamp);
    if (!Number.isFinite(ts) || ts <= 0) throw new Error('eth_getLogs: log without blockTimestamp');
    const day = dayOf(ts);
    const c = days.get(day) ?? { mints: 0, feedback: 0 };
    c[field] += 1;
    days.set(day, c);
  };
  for (const l of mints) add(l, 'mints');
  for (const l of feedback) add(l, 'feedback');
  return days;
}

export function mergeCounts(into: DayCounts, from: DayCounts): void {
  for (const [day, c] of from) {
    const cur = into.get(day) ?? { mints: 0, feedback: 0 };
    into.set(day, { mints: cur.mints + c.mints, feedback: cur.feedback + c.feedback });
  }
}

export interface Checkpoint {
  /** last block fully counted */
  block: number;
  /** UTC day of that block; its counts so far are the two fields below */
  day: string;
  dayMints: number;
  dayFeedback: number;
  /** identities minted up to and including `block` */
  total: number;
}

export function parseCheckpoint(raw: string | null): Checkpoint | null {
  if (!raw) return null;
  try {
    const c = JSON.parse(raw) as Checkpoint;
    const ok =
      [c.block, c.dayMints, c.dayFeedback, c.total].every((n) => Number.isInteger(n) && n >= 0) &&
      /^\d{4}-\d{2}-\d{2}$/.test(c.day);
    return ok ? c : null;
  } catch {
    return null;
  }
}

/** fold newly scanned counts onto a checkpoint: daily rows + the next checkpoint */
export function fold(prev: Checkpoint, counts: DayCounts, endBlock: number, endDay: string): { rows: Row[]; next: Checkpoint } {
  const rows: Row[] = [];
  let { total } = prev;
  let dayMints = 0;
  let dayFeedback = 0;
  for (let ms = Date.parse(`${prev.day}T00:00:00Z`); ; ms += 86_400_000) {
    const date = new Date(ms).toISOString().slice(0, 10);
    if (date > endDay) break;
    const c = counts.get(date) ?? { mints: 0, feedback: 0 };
    const carried = date === prev.day;
    dayMints = c.mints + (carried ? prev.dayMints : 0);
    dayFeedback = c.feedback + (carried ? prev.dayFeedback : 0);
    total += c.mints;
    rows.push({ metric_key: 'ai_8004_agents', date, value: total });
    if (date < endDay) {
      rows.push({ metric_key: 'ai_8004_new', date, value: dayMints });
      rows.push({ metric_key: 'ai_8004_feedback', date, value: dayFeedback });
    }
  }
  return { rows, next: { block: endBlock, day: endDay, dayMints, dayFeedback, total } };
}

export async function verifyRegistries(): Promise<void> {
  for (const address of [IDENTITY_REGISTRY, REPUTATION_REGISTRY]) {
    const code = await rpc<string>('eth_getCode', [address, 'latest']);
    if (code === '0x') throw new Error(`no contract code at ${address}`);
  }
}

export async function safeHead(): Promise<number> {
  return Number(await rpc<string>('eth_blockNumber', [])) - CONFIRMATIONS;
}

export async function blockDay(block: number): Promise<string> {
  const b = await rpc<{ timestamp: string }>('eth_getBlockByNumber', [hex(block), false]);
  return dayOf(Number(b.timestamp));
}

/** the checkpoint the last fetchDaily reached; commit() persists it */
let pending: Checkpoint | null = null;

export const erc8004: Source = {
  name: 'erc-8004',
  async fetchDaily(env) {
    pending = null;
    await verifyRegistries();
    const prev = parseCheckpoint(await env.SNAP.get(CHECKPOINT_KEY));
    // without a checkpoint the running total is unknown, and a partial one would
    // be published as if it were complete
    if (!prev) throw new Error(`no ${CHECKPOINT_KEY} checkpoint; run npm run backfill:8004`);

    const head = await safeHead();
    const counts: DayCounts = new Map();
    let reached = prev.block;
    for (let i = 0; i < MAX_CHUNKS && reached < head; i++) {
      const to = Math.min(reached + CHUNK_BLOCKS, head);
      try {
        mergeCounts(counts, await scanRange(reached + 1, to));
      } catch (err) {
        // keep what was counted; the next run resumes from there
        if (reached === prev.block) throw err;
        console.warn('erc-8004: stopped early at block', reached, String(err));
        break;
      }
      reached = to;
    }
    if (reached === prev.block) return [];
    const { rows, next } = fold(prev, counts, reached, await blockDay(reached));
    pending = next;
    return rows;
  },
  async commit(env) {
    if (pending) await env.SNAP.put(CHECKPOINT_KEY, JSON.stringify(pending));
    pending = null;
  },
};
