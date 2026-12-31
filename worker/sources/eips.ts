import type { Source } from './types.ts';

/**
 * Status refresh for the PQAI EIP tracker (pq_eips). Reads each EIP's own
 * frontmatter from ethereum/EIPs and updates status + updated_at, nothing else:
 * title, layer and summary are editorial. It yields no metric rows.
 */

const STATUSES = ['Draft', 'Review', 'Last Call', 'Final', 'Stagnant', 'Withdrawn', 'Living'];

const eipUrl = (n: number) => `https://raw.githubusercontent.com/ethereum/EIPs/master/EIPS/eip-${n}.md`;

/** the `status:` value from an EIP's frontmatter; null when absent or unknown */
export function parseEipStatus(md: string): string | null {
  const front = md.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1];
  const status = front?.match(/^status:[ \t]*(.+?)[ \t]*\r?$/m)?.[1];
  return status && STATUSES.includes(status) ? status : null;
}

export const eips: Source = {
  name: 'ethereum/EIPs',
  async fetchDaily(env) {
    const tracked = (await env.DB.prepare('SELECT eip FROM pq_eips ORDER BY eip').all<{ eip: number }>()).results;
    const errors: string[] = [];
    await Promise.all(
      tracked.map(async ({ eip }) => {
        try {
          const res = await fetch(eipUrl(eip), { signal: AbortSignal.timeout(10_000) });
          if (res.status === 404) {
            console.log(`eips: EIP-${eip} is not on master (404); row kept`);
            return;
          }
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const status = parseEipStatus(await res.text());
          if (!status) throw new Error('no recognised status');
          await env.DB.prepare('UPDATE pq_eips SET status = ?2, updated_at = ?3 WHERE eip = ?1')
            .bind(eip, status, new Date().toISOString())
            .run();
        } catch (err) {
          errors.push(`EIP-${eip}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }),
    );
    // the others have already been written; report the gap in collector_runs
    if (errors.length) throw new Error(errors.join('; '));
    return [];
  },
};
