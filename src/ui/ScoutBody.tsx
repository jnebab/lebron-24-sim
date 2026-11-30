import { seasonLabel } from '../game/data';
import type { Fit, Metrics } from '../game/players';
import type { ProjectionYear } from '../game/players';
import { Bar, Metric } from './TradeDesk';
import { Term } from './Term';

export const pct = (x: number) => `${Math.round(x * 100)}%`;
export const signed = (n: number, digits = 0) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(digits)}`;

/** The advanced-metrics block of a scouting card. */
export function MetricsBlock({ m, games = true }: { m: Metrics; games?: boolean }) {
  return (
    <dl className="metrics">
      <Metric label={<Term id="impact">Impact per 100</Term>} value={signed(m.impact.total, 1)} sub={`Off ${signed(m.impact.off, 1)} · Def ${signed(m.impact.def, 1)}`} />
      <Metric label={<Term id="winsadded">Wins added</Term>} value={m.winsAdded.toFixed(1)} sub="Before fit, per 82 games" />
      <Metric label={<Term id="usage">Usage</Term>} value={`${m.usage.toFixed(1)}%`} sub="Possessions he finishes" />
      <Metric label={<Term id="efficiency">Efficiency</Term>} value={`${m.efficiency.toFixed(1)}%`} sub="True-shooting style" />
      {games && <Metric label="Expected games" value={`${m.games}`} sub={`of ${m.length}`} />}
      <Metric label={<Term id="injury" at={m.riskGrade}>Injury risk</Term>} value={m.riskGrade} sub={`${pct(m.risk)} chance of a long absence`} />
    </dl>
  );
}

export function GradeBars({ grades }: { grades: Record<string, number> }) {
  return (
    <ul className="grades">
      {Object.entries(grades).map(([k, v]) => (
        <li key={k}>
          <span className="lbl">{k[0].toUpperCase() + k.slice(1)}</span>
          <Bar value={v} max={10} />
          <span className="num">{v.toFixed(1)}</span>
        </li>
      ))}
    </ul>
  );
}

/** A projection with a likely mark and a range bar per season. */
export function ProjectionBars({ rows }: { rows: { idx: number; age: number; low: number; mid: number; high: number }[] }) {
  const max = Math.max(1, ...rows.map((y) => y.high));
  return (
    <ul className="proj">
      {rows.map((y) => (
        <li key={y.idx}>
          <span className="lbl">
            {seasonLabel(y.idx)} <small>age {y.age}</small>
          </span>
          <span className="range" aria-hidden="true">
            <i style={{ left: `${(y.low / max) * 100}%`, width: `${((y.high - y.low) / max) * 100}%` }} />
            <b style={{ left: `${(y.mid / max) * 100}%` }} />
          </span>
          <span className="num">
            {y.mid.toFixed(1)}
            <small>
              {y.low.toFixed(0)}–{y.high.toFixed(0)}
            </small>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function projectionRows(p: ProjectionYear[]) {
  return p.map((y) => ({ idx: y.idx, age: y.age, low: y.low, mid: y.mid, high: y.high }));
}

export function FitBlock({ fit, value, title }: { fit: Fit; value: number; title?: string }) {
  return (
    <>
      {title && <h4>{title}</h4>}
      <ul className="fit">
        {fit.parts.map((p) => (
          <li key={p.key}>
            <span className="lbl">{p.label}</span>
            <span className={`num ${p.delta > 0 ? 'up' : p.delta < 0 ? 'down' : ''}`}>{signed(p.delta * 100)}%</span>
            <small>{p.note}</small>
          </li>
        ))}
      </ul>
      <p className="fit-total">
        <Term id="value">Value</Term> {value.toFixed(value % 1 ? 1 : 0)} × <Term id="fit" value={fit.mult}>fit</Term> {fit.mult.toFixed(2)} = <b>+{(value * fit.mult).toFixed(1)}</b> to the cast
      </p>
    </>
  );
}
