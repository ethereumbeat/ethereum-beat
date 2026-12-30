import { useEffect, useState } from 'react';
import { subscribe, WINDOW_BLOCKS, type Counter, type PqLive } from '../lib/pqlive';
import type { PqaiBoard, PqRailRow } from '../../worker/pqai.ts';
import type { SourceRef } from '../lib/sources';
import threat from '../data/pqai-threat.json';
import CropsBadge from './CropsBadge';
import ExplainChip from './ExplainChip';
import ShareButton from './ShareButton';
import { sparkPath } from './Sparkline';

/**
 * Channel 8 — PQAI: post-quantum readiness and onchain agent identity.
 * Server-rendered (client:load), so the rail, the EIP table and the sourced
 * figures are in the initial HTML; the browser only adds the live counters.
 * A metric with no data leaves its block out rather than drawing an empty one.
 */

export interface DailyValue {
  value: number;
  date: string;
}

export interface PqaiData extends PqaiBoard {
  validators: DailyValue | null;
  registeredShare: DailyValue | null;
  agents: DailyValue | null;
  newAgents: (DailyValue & { spark: number[] }) | null;
  feedback: DailyValue | null;
}

const nf = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
const pct = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 });
const day = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${iso.slice(0, 10)}T00:00:00Z`),
  );
const eipUrl = (n: number) => `https://eips.ethereum.org/EIPS/eip-${n}`;

function Band({ title, sub, category, context, children }: {
  title: string;
  sub: string;
  category: string;
  context: string;
  children: React.ReactNode;
}) {
  return (
    <section className="pq-band" aria-label={title}>
      <header className="pq-band-head">
        <h2 className="pq-band-title">{title}</h2>
        <p className="pq-band-sub">{sub}</p>
        <CropsBadge category={category} context={context} />
      </header>
      {children}
    </section>
  );
}

function LiveCount({ label, counter }: { label: string; counter: Counter | null }) {
  const ready = counter !== null && counter.blocks > 0;
  return (
    <div className="pq-live">
      <p className="pq-num pq-num--md">{ready ? nf.format(counter.total) : '—'}</p>
      <p className="pq-label">{label}</p>
      <p className="pq-meta">
        {counter?.blocks ?? 0} of {WINDOW_BLOCKS} blocks counted
      </p>
    </div>
  );
}

function MigrationMeter({ data }: { data: PqaiData }) {
  const [live, setLive] = useState<PqLive | null>(null);
  useEffect(() => subscribe(setLive), []);
  const { validators } = data;
  const share = data.registeredShare?.value ?? 0;
  return (
    <Band
      title="migration meter"
      sub="validators still on BLS signatures"
      category="security"
      context="Post-quantum readiness: replacing signatures a quantum computer could forge"
    >
      {validators && (
        <>
          <div className="pq-pair pq-pair--lead">
            <div>
              <p className="pq-num pq-num--lg">{nf.format(validators.value)}</p>
              <p className="pq-label">validators on BLS</p>
            </div>
            <div className="pq-pair-end">
              <p className="pq-num pq-num--lg pq-accent">{pct.format(share)}%</p>
              <p className="pq-label">registered PQ keys</p>
            </div>
          </div>
          <div className="pq-meter" role="img" aria-label={`${pct.format(share)}% of validators have registered post-quantum keys`}>
            <span className="pq-meter-fill" style={{ width: `${Math.min(100, Math.max(0, share))}%` }} />
            <span className="pq-scan" />
          </div>
          <p className="pq-meta">{day(validators.date)} · no mainnet key registry exists yet</p>
        </>
      )}
      <div className="pq-live-head">
        <span className="live-dot" aria-hidden="true" />
        <h3 className="pq-label pq-label--strong">accounts that can change how they sign</h3>
        <ExplainChip
          title="Accounts that can change how they sign"
          text={[
            'An ordinary Ethereum account is tied to one signature scheme. EIP-7702 lets such an account run contract code, and ERC-4337 accounts are contracts from the start, so both can adopt a new kind of signature without moving address.',
            `Your browser counts these live over the last ${WINDOW_BLOCKS} blocks. An authorization is one entry in a type 4 transaction; a user operation is one event from the ERC-4337 EntryPoint (v0.7 and v0.8). They count use, not unique accounts, and using either does not make an account post-quantum.`,
          ]}
        />
      </div>
      <div className="pq-pair">
        <LiveCount label="EIP-7702 authorizations" counter={live?.auths ?? null} />
        <LiveCount label="ERC-4337 user operations" counter={live?.userOps ?? null} />
      </div>
    </Band>
  );
}

function RailRow({ row }: { row: PqRailRow }) {
  return (
    <li className="pq-stop" data-status={row.status}>
      <span className="pq-stop-token">{row.name}</span>
      <div className="pq-stop-body">
        <p className="pq-stop-title">{row.codename}</p>
        <p className="pq-stop-target">
          {row.target_label}
          {!row.date_locked && <span className="pq-nolock">target, not locked</span>}
        </p>
        <p className="pq-text">{row.summary}</p>
      </div>
    </li>
  );
}

function PqRail({ data }: { data: PqaiData }) {
  if (!data.rail.length) return null;
  return (
    <Band
      title="pq rail"
      sub="where the protocol work stands"
      category="security"
      context="The post-quantum rail: planned protocol work, none of it locked"
    >
      <p className="pq-text">
        Letters mark the fork each piece was first sketched for. The line under each one says where the plan puts it now.
      </p>
      <ol className="pq-rail">
        {data.rail.map((r) => (
          <RailRow key={r.id} row={r} />
        ))}
      </ol>
      {data.devnets.map((d) => (
        <p key={d.id} className="pq-devnet">
          <span className="pq-token">{d.name}</span> {d.target_label}. {d.summary}{' '}
          {d.source_url && <a href={d.source_url} target="_blank" rel="noopener">{d.source_name}</a>}
        </p>
      ))}
    </Band>
  );
}

function EipTracker({ data }: { data: PqaiData }) {
  if (!data.eips.length) return null;
  const checked = data.eips.map((e) => e.updated_at).filter((d): d is string => !!d).sort()[0];
  return (
    <Band
      title="EIP tracker"
      sub={checked ? `statuses from ethereum/EIPs, checked ${day(checked)}` : 'statuses from ethereum/EIPs'}
      category="security"
      context="Draft standards that would let Ethereum use post-quantum signatures"
    >
      <table className="pq-eips">
        <thead>
          <tr>
            <th scope="col">EIP</th>
            <th scope="col">status</th>
            <th scope="col">what it does</th>
          </tr>
        </thead>
        <tbody>
          {data.eips.map((e) => (
            <tr key={e.eip}>
              <td>
                <a className="pq-token" href={eipUrl(e.eip)} target="_blank" rel="noopener">{e.eip}</a>
              </td>
              <td className="pq-eip-status">{e.status}</td>
              <td>
                <div className="pq-eip-what">
                  <span className="pq-eip-title">{e.title}</span>
                  <span className="pq-text">{e.summary}</span>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Band>
  );
}

function Agents({ data }: { data: PqaiData }) {
  const { agents, newAgents, feedback } = data;
  if (!agents) return null;
  const W = 480;
  const H = 72;
  const spark = newAgents?.spark ?? [];
  return (
    <Band
      title="agents on L1"
      sub="ERC-8004 identity registry"
      category="openness"
      context="ERC-8004: an open registry anyone can write to and read from"
    >
      <p className="pq-num pq-num--lg">{nf.format(agents.value)}</p>
      <p className="pq-label">identities ever registered</p>
      <p className="pq-caption">registered identities, not proof of working agents</p>
      {newAgents && spark.length > 1 && (
        <figure className="pq-chart">
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`New identities per day over the last ${spark.length} days, peaking at ${nf.format(Math.max(...spark))}`}>
            <line x1="0" y1={H - 0.5} x2={W} y2={H - 0.5} stroke="var(--hairline)" vectorEffect="non-scaling-stroke" />
            <path d={sparkPath(spark, W, H)} fill="none" stroke="var(--ink)" vectorEffect="non-scaling-stroke" />
          </svg>
          <p className="pq-axis" aria-hidden="true">
            <span>{nf.format(Math.max(...spark))}</span>
            <span>{nf.format(Math.min(...spark))}</span>
          </p>
          <figcaption className="pq-meta">new identities per day, last {spark.length} days</figcaption>
        </figure>
      )}
      <div className="pq-pair">
        {newAgents && (
          <div>
            <p className="pq-num pq-num--md">{nf.format(newAgents.value)}</p>
            <p className="pq-label">new identities per day</p>
            <p className="pq-meta">{day(newAgents.date)}</p>
          </div>
        )}
        {feedback && (
          <div>
            <p className="pq-num pq-num--md">{nf.format(feedback.value)}</p>
            <p className="pq-label">feedback events per day</p>
            <p className="pq-meta">{day(feedback.date)}</p>
          </div>
        )}
      </div>
    </Band>
  );
}

function Threat() {
  return (
    <section className="pq-band" aria-label="why now">
      <header className="pq-band-head">
        <h2 className="pq-band-title">why now</h2>
        <p className="pq-band-sub">published estimates, reviewed by hand {day(threat.as_of)}</p>
      </header>
      <ul className="pq-threat">
        {threat.figures.map((f) => (
          <li key={f.url}>
            <p className="pq-num pq-num--md">{f.value}</p>
            <p className="pq-label">{f.label}</p>
            <p className="pq-text">{f.note}</p>
            <p className="pq-meta">
              <a href={f.url} target="_blank" rel="noopener">{f.source}</a> · {f.year}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function PqaiChannel({ data, sources, origin }: { data: PqaiData; sources: SourceRef[]; origin: string }) {
  return (
    <div className="pq-grid">
      <div className="pq-col">
        <MigrationMeter data={data} />
        <Agents data={data} />
      </div>
      <div className="pq-col">
        <PqRail data={data} />
      </div>
      <div className="pq-wide">
        <EipTracker data={data} />
      </div>
      <div className="pq-wide">
        <Threat />
        <footer className="pq-foot">
          <p className="pq-meta">
            sources:{' '}
            {sources.map((s, i) => (
              <span key={s.url}>
                {i > 0 && ' · '}
                <a href={s.url} target="_blank" rel="noopener">{s.name}</a>
              </span>
            ))}
          </p>
          <ShareButton
            data={{
              value: `${pct.format(data.registeredShare?.value ?? 0)}%`,
              label: 'Validators with post-quantum keys',
              index: '_08',
              url: `${origin}/pqai`,
            }}
          />
        </footer>
      </div>
    </div>
  );
}
