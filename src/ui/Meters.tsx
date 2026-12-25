import { HOT_SEAT } from '../game/engine';
import { LEAVES, bodyLeft } from '../game/status';
import type { Delta, GameState } from '../game/types';
import { ratingWord } from './glossary';
import { Term } from './Term';

export const METER_LABEL: Record<Delta['key'], string> = {
  trust: 'LeBron’s trust',
  cast: 'Supporting cast',
  assets: 'Chips',
  patience: 'Owner’s patience',
  wear: 'Body',
};

/** The same five in the header's words, for "+4 LeBron" */
const SHORT: Record<Delta['key'], string> = { trust: 'LeBron', cast: 'Team', assets: 'Chips', patience: 'Owner', wear: 'Body' };

/** Where a number, as it is shown, turns red: he leaves, you lose the job, the chips are nearly gone, his body is. */
const inTrouble = (k: Delta['key'], v: number) => (k === 'wear' ? v <= 30 : k === 'trust' ? v < LEAVES : k === 'patience' ? v <= HOT_SEAT : v <= 25);

/** The glossary entry that explains each meter */
export const METER_TERM: Record<Delta['key'], string> = { trust: 'trust', cast: 'cast', assets: 'assets', patience: 'patience', wear: 'wear' };

export function Meters({ game }: { game: GameState }) {
  const keys: Delta['key'][] = ['trust', 'cast', 'assets', 'patience', 'wear'];
  return (
    <dl className="meters">
      {keys.map((k) => {
        const v = k === 'wear' ? bodyLeft(game.wear) : game[k];
        const bad = inTrouble(k, v);
        return (
          <div key={k} className={bad ? 'meter bad' : 'meter'}>
            <dt>
              <Term id={METER_TERM[k]} value={v}>
                {METER_LABEL[k]}
              </Term>
            </dt>
            <dd>
              <span className="num">{v}</span>
              {bad && <span className="warn-mark" aria-label=" (low)">!</span>}
              <span className="mw">· {ratingWord(METER_TERM[k], v)}</span>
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

/** The meters in a list of chips that no earlier list on the screen has shown: they get the explain-on-tap label. */
export function firstOf(seen: Set<string>, deltas: Delta[]): Set<string> {
  const out = new Set<string>();
  for (const d of deltas)
    if (!seen.has(d.key)) {
      seen.add(d.key);
      out.add(d.key);
    }
  return out;
}

/** Small "+6 LeBron" chips. Wear on his body counts down: "−3 Body". */
export function Deltas({ deltas, terms }: { deltas: Delta[]; /** Meters whose chip gets the tap-to-explain label (the first of each on a screen) */ terms?: Set<string> }) {
  if (deltas.length === 0) return null;
  return (
    <ul className="deltas">
      {deltas.map((d) => {
        const n = d.key === 'wear' ? -d.amount : d.amount;
        return (
          <li key={d.key} className={n > 0 ? 'up' : 'down'}>
            {terms?.has(d.key) ? <Term id={METER_TERM[d.key]}>{SHORT[d.key]}</Term> : SHORT[d.key]} {n > 0 ? '+' : '−'}
            {Math.abs(n)}
          </li>
        );
      })}
    </ul>
  );
}
