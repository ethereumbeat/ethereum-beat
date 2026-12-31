import type { APIRoute } from 'astro';
import { loadPqaiBoard } from '../../../worker/pqai.ts';
import { edgeCached } from '../../lib/edge-cache';
import threat from '../../data/pqai-threat.json';

export const prerender = false;

/** The PQAI channel's text data as open JSON: the pq rail, the EIP tracker and
 *  the sourced threat figures. Its numbers are ordinary metrics (/api/snapshot). */
export const GET: APIRoute = (ctx) =>
  edgeCached(ctx, async () => {
    const board = await loadPqaiBoard(ctx.locals.runtime.env.DB);
    return new Response(JSON.stringify({ ...board, threat }), {
      headers: {
        'content-type': 'application/json',
        'cache-control': 'public, s-maxage=3600, max-age=300',
        'access-control-allow-origin': '*',
      },
    });
  });
