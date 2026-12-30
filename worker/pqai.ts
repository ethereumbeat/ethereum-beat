/**
 * PQAI channel (CH 08) data layer: the pq rail (roadmap_upgrades, category 'pq')
 * and the EIP tracker (pq_eips). Two small D1 reads, no KV snapshot of its own;
 * the numbers come from snapshot:latest like every other metric.
 */

export interface PqRailRow {
  id: string;
  name: string;
  codename: string | null;
  status: string;
  target_label: string | null;
  date_locked: number;
  summary: string | null;
  significance: string | null;
  source_name: string | null;
  source_url: string | null;
}

export interface PqEip {
  eip: number;
  title: string;
  status: string;
  layer: string | null;
  summary: string | null;
  updated_at: string | null;
}

export interface PqaiBoard {
  /** planned protocol work, in order; every row is a target, not a locked date */
  rail: PqRailRow[];
  devnets: PqRailRow[];
  eips: PqEip[];
}

/** Either table may be missing or empty before migration 009 and its seed are
 *  applied to an existing database; that part of the page is then left out. */
export async function loadPqaiBoard(db: D1Database): Promise<PqaiBoard> {
  const rows = async <T>(sql: string): Promise<T[]> => {
    try {
      return (await db.prepare(sql).all<T>()).results;
    } catch (err) {
      console.warn('pqai board:', err instanceof Error ? err.message : String(err));
      return [];
    }
  };
  const [upgrades, eips] = await Promise.all([
    rows<PqRailRow>(
      `SELECT id, name, codename, status, target_label, date_locked, summary, significance, source_name, source_url
         FROM roadmap_upgrades WHERE category = 'pq' ORDER BY sort`,
    ),
    rows<PqEip>('SELECT eip, title, status, layer, summary, updated_at FROM pq_eips ORDER BY eip'),
  ]);
  const isDevnet = (r: PqRailRow) => r.id.startsWith('pq-devnet');
  return { rail: upgrades.filter((r) => !isDevnet(r)), devnets: upgrades.filter(isDevnet), eips };
}
