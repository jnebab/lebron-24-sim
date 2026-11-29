import type { Delta, GameState } from '../game/types';

export const METER_LABEL: Record<Delta['key'], string> = {
  trust: 'His trust',
  cast: 'Supporting cast',
  assets: 'Picks & cap',
  patience: 'Owner patience',
  wear: 'Mileage',
};

const SHORT: Record<Delta['key'], string> = { trust: 'Trust', cast: 'Cast', assets: 'Assets', patience: 'Owner', wear: 'Mileage' };

export function Meters({ game }: { game: GameState }) {
  const keys: Delta['key'][] = ['trust', 'cast', 'assets', 'patience', 'wear'];
  return (
    <dl className="meters">
      {keys.map((k) => {
        const v = game[k];
        const bad = k === 'wear' ? v >= 65 : v <= 25;
        return (
          <div key={k} className={bad ? 'meter bad' : 'meter'}>
            <dt title={METER_LABEL[k]}>{SHORT[k]}</dt>
            <dd>
              <span className="num">{v}</span>
              {bad && <span className="warn-mark" aria-label={k === 'wear' ? ' (high)' : ' (low)'}>!</span>}
              <span className="bar" aria-hidden="true">
                <i style={{ width: `${v}%` }} />
              </span>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/** The five meters as one tight row for the compact phone header (inside its button: phrasing content only). */
export function MetersCompact({ game }: { game: GameState }) {
  const keys: Delta['key'][] = ['trust', 'cast', 'assets', 'patience', 'wear'];
  return (
    <span className="mini-meters">
      {keys.map((k) => {
        const v = game[k];
        const bad = k === 'wear' ? v >= 65 : v <= 25;
        return (
          <span key={k} className={bad ? 'mm bad' : 'mm'}>
            <span className="mm-l">{SHORT[k]}</span>
            <span className="mm-v num">
              {v}
              {bad && <span className="warn-mark" aria-label={k === 'wear' ? ' (high)' : ' (low)'}>!</span>}
            </span>
            <span className="mm-bar" aria-hidden="true">
              <i style={{ width: `${v}%` }} />
            </span>
          </span>
        );
      })}
    </span>
  );
}

/** Small "+6 His trust" chips. More mileage is bad news; more of anything else is good. */
export function Deltas({ deltas }: { deltas: Delta[] }) {
  if (deltas.length === 0) return null;
  return (
    <ul className="deltas">
      {deltas.map((d) => {
        const good = d.key === 'wear' ? d.amount < 0 : d.amount > 0;
        return (
          <li key={d.key} className={good ? 'up' : 'down'}>
            {d.amount > 0 ? '+' : '−'}
            {Math.abs(d.amount)} {METER_LABEL[d.key]}
          </li>
        );
      })}
    </ul>
  );
}
