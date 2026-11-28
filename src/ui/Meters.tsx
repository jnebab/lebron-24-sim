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
