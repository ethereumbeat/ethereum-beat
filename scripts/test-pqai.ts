/**
 * PQAI collector checks (CH 08), offline:
 *   npm run test:pqai
 * Covers the arithmetic a wrong number would hide in: day folding across runs,
 * replay after a lost checkpoint, checkpoint validation, and EIP status parsing.
 */
import { fold, mergeCounts, parseCheckpoint, type Checkpoint, type DayCounts } from '../worker/sources/erc8004.ts';
import { parseEipStatus } from '../worker/sources/eips.ts';
import type { Row } from '../worker/sources/types.ts';

let failures = 0;
function check(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!ok) failures++;
}
const series = (rows: Row[], key: string) => rows.filter((r) => r.metric_key === key).map((r) => [r.date, r.value]);
const counts = (o: Record<string, [number, number]>): DayCounts =>
  new Map(Object.entries(o).map(([d, [mints, feedback]]) => [d, { mints, feedback }]));

// checkpoint taken at 06:00 on the 10th: 5 mints and 2 feedback so far that day
const prev: Checkpoint = { block: 100, day: '2026-12-10', dayMints: 5, dayFeedback: 2, total: 1000 };

const a = fold(prev, counts({ '2026-12-10': [7, 1], '2026-12-12': [3, 4] }), 900, '2026-12-12');
check('a day split across two runs is added up', series(a.rows, 'ai_8004_new')[0], ['2026-12-10', 12]);
check('a quiet day gets a zero, not a gap', series(a.rows, 'ai_8004_new')[1], ['2026-12-11', 0]);
check('the unfinished day has no daily rows', series(a.rows, 'ai_8004_feedback').map((r) => r[0]), ['2026-12-10', '2026-12-11']);
check('the total counts only new mints', series(a.rows, 'ai_8004_agents'), [['2026-12-10', 1007], ['2026-12-11', 1007], ['2026-12-12', 1010]]);
check('the next checkpoint carries the open day', a.next, { block: 900, day: '2026-12-12', dayMints: 3, dayFeedback: 4, total: 1010 });

const same = fold(prev, counts({ '2026-12-10': [2, 0] }), 200, '2026-12-10');
check('a second run on the same day only moves the total', same.rows, [{ metric_key: 'ai_8004_agents', date: '2026-12-10', value: 1002 }]);

const all = counts({ '2026-12-10': [7, 1], '2026-12-11': [4, 0], '2026-12-12': [3, 4] });
const step1 = fold(prev, counts({ '2026-12-10': [7, 1], '2026-12-11': [1, 0] }), 500, '2026-12-11');
const step2 = fold(step1.next, counts({ '2026-12-11': [3, 0], '2026-12-12': [3, 4] }), 900, '2026-12-12');
check('two runs end where one run would', step2.next, fold(prev, all, 900, '2026-12-12').next);

const merged = counts({ '2026-12-10': [1, 1] });
mergeCounts(merged, counts({ '2026-12-10': [2, 0], '2026-12-11': [5, 0] }));
check('chunk counts merge by day', [...merged], [...counts({ '2026-12-10': [3, 1], '2026-12-11': [5, 0] })]);

check('checkpoint round-trips', parseCheckpoint(JSON.stringify(prev)), prev);
check('missing checkpoint is null', parseCheckpoint(null), null);
check('bare block number is rejected', parseCheckpoint('24339871'), null);
check('malformed checkpoint is rejected', parseCheckpoint('{"block":1}'), null);

check('status from frontmatter', parseEipStatus('---\neip: 1\nstatus: Last Call\ntype: x\n---\n'), 'Last Call');
check('status in the body is ignored', parseEipStatus('---\neip: 1\n---\nstatus: Final\n'), null);
check('unknown status is rejected', parseEipStatus('---\nstatus: <b>Hi</b>\n---\n'), null);

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nall PQAI checks passed');
