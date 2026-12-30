/**
 * PQAI live layer (CH 08): how many accounts used programmable signing in the
 * last 64 blocks.
 *   7702 — authorization_list entries on type 0x04 transactions
 *   4337 — UserOperationEvent logs from the EntryPoint contracts
 *
 * Rides the shared per-slot poll (blockfeed) for the head. Every block is counted
 * once per session: results live in a module-level cache that survives channel
 * switches, and only blocks missing from it are requested.
 *
 * The 7702 count needs full blocks (~120 KB each on the wire), so the first fill
 * runs newest-first, two at a time, and stops while the tab is hidden. With
 * Save-Data on it is skipped, and the window fills one block per slot instead.
 */
import * as blockfeed from './blockfeed';
import { fetchAuthorizationCount, fetchLogCounts, hasCode } from './rpc';

export const WINDOW_BLOCKS = 64;

const ENTRYPOINT_V07 = '0x0000000071727De22E5E9d8BAf0edAc6f37da032';
const ENTRYPOINT_V08 = '0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108';
const USER_OPERATION_EVENT = '0x49628fd1471006c1482da88028e9ce4dbb080b815c9b0344d39e5a8e6ec1419f';
const CONCURRENCY = 2;

export interface Counter {
  total: number;
  /** blocks of the window counted so far */
  blocks: number;
}
export interface PqLive {
  head: number;
  auths: Counter;
  userOps: Counter;
}

const auths = new Map<number, number>();
const userOps = new Map<number, number>();
let entryPoints: string[] | null = null;
let head = 0;
let filling = false;
const listeners = new Set<(s: PqLive) => void>();

const windowStart = () => Math.max(0, head - WINDOW_BLOCKS + 1);

function counter(m: Map<number, number>): Counter {
  let total = 0;
  let blocks = 0;
  for (const [n, v] of m) {
    if (n < windowStart() || n > head) continue;
    total += v;
    blocks += 1;
  }
  return { total, blocks };
}

function emit(): void {
  const s: PqLive = { head, auths: counter(auths), userOps: counter(userOps) };
  for (const cb of listeners) cb(s);
}

/** v0.7 is assumed; v0.8 joins once a node confirms there is code behind it */
async function resolveEntryPoints(): Promise<string[]> {
  if (entryPoints) return entryPoints;
  const v08 = await hasCode(ENTRYPOINT_V08);
  const list = v08 ? [ENTRYPOINT_V07, ENTRYPOINT_V08] : [ENTRYPOINT_V07];
  if (v08 !== null) entryPoints = list; // no answer: ask again next time
  return list;
}

async function fillUserOps(): Promise<void> {
  let from = windowStart();
  while (from <= head && userOps.has(from)) from++;
  if (from > head) return;
  const to = head;
  const counts = await fetchLogCounts(await resolveEntryPoints(), USER_OPERATION_EVENT, from, to);
  if (!counts) return; // retried on the next block
  for (let n = from; n <= to; n++) if (!userOps.has(n)) userOps.set(n, counts.get(n) ?? 0);
  emit();
}

async function fillAuths(): Promise<void> {
  const saveData = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;
  const oldest = saveData ? head : windowStart();
  const queue: number[] = [];
  for (let n = head; n >= oldest; n--) if (!auths.has(n)) queue.push(n);
  let failed = false;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (queue.length && !failed && listeners.size && !document.hidden) {
        const n = queue.shift()!;
        const count = await fetchAuthorizationCount(n);
        if (count === null) {
          failed = true; // every endpoint refused; back off until the next block
          return;
        }
        auths.set(n, count);
        emit();
      }
    }),
  );
}

async function onHead(n: number): Promise<void> {
  if (n > head) {
    head = n;
    for (const m of [auths, userOps]) for (const k of m.keys()) if (k < windowStart()) m.delete(k);
    emit();
  }
  if (filling) return;
  filling = true;
  try {
    await Promise.all([fillUserOps(), fillAuths()]);
  } finally {
    filling = false;
  }
}

export function subscribe(cb: (s: PqLive) => void): () => void {
  listeners.add(cb);
  if (head) emit();
  const off = blockfeed.subscribe((s) => {
    if (s.latest) void onHead(s.latest.number);
  });
  return () => {
    off();
    listeners.delete(cb);
  };
}
