import { allStarLine, ghostHonours, honourList } from '../game/awards';
import { GHOST, TEAMS, seasonLabel } from '../game/data';
import { ghostTotals, yourTotals, type Totals } from '../game/engine';
import type { GameState } from '../game/types';
import { Term } from './Term';
import { TrophyShelf } from './Trophy';

/** The trophy case: career honours, yours against the real career. */
export function AwardsGrid({ you, real, caption }: { you: Totals; real: Totals; caption: string }) {
  const nba = (t: Totals) => `${t.allNba1} first, ${t.allNba2} second, ${t.allNba3} third`;
  const def = (t: Totals) => `${t.allDefense1} first, ${t.allDefense2} second`;
  const tiles: { label: string; term?: string; a: number; b: number; split?: [string, string]; wide?: 'full' | 'two' }[] = [
    { label: 'NBA titles', a: you.rings, b: real.rings },
    { label: 'Finals MVP', a: you.fmvps, b: real.fmvps },
    { label: 'MVP', term: 'mvp', a: you.mvps, b: real.mvps },
    { label: 'All-Star', term: 'allstar', a: you.allStars, b: real.allStars },
    { label: 'All-Star MVP', a: you.asgMvps, b: real.asgMvps },
    { label: 'Scoring titles', term: 'honours', a: you.scoringTitles, b: real.scoringTitles },
    { label: 'All-NBA', term: 'allnba', a: you.allNba, b: real.allNba, split: [nba(you), nba(real)], wide: 'full' },
    { label: 'All\u2011Defensive', a: you.allDefense, b: real.allDefense, split: [def(you), def(real)], wide: 'two' },
    { label: 'Rookie of the Year', a: you.roy, b: real.roy },
  ];
  return (
    <figure className="trophies">
      <figcaption>{caption}</figcaption>
      <ul>
        {tiles.map((t, i) => (
          <li key={t.label} className={t.wide ? `wide ${t.wide}` : undefined}>
            <span className="t-label">{t.term ? <Term id={t.term}>{t.label}</Term> : t.label}</span>
            <b className={t.a > t.b ? 'ahead' : t.a < t.b ? 'behind' : ''}>{t.a}</b>
            {t.split ? (
              <span className="t-real">
                <small>Yours: {t.split[0]}</small>
                <small>Real: {t.split[1]}</small>
              </span>
            ) : (
              <span className="t-real">
                {i === 0 ? <Term id="ghost">Real</Term> : 'Real'} {t.b}
              </span>
            )}
          </li>
        ))}
      </ul>
    </figure>
  );
}

function realAllStar(idx: number): string {
  const g = GHOST[idx];
  if (!g) return '';
  const a = g.awards;
  if (!a.allStar) return 'Not an All-Star.';
  if (a.allStar === 'dnp') return 'All-Star; did not play (injured).';
  return `All-Star${a.asgMvp ? ' and All-Star Game MVP' : ''}${a.allStarNote ? ` (${a.allStarNote})` : ''}.`;
}

export function Awards({ game }: { game: GameState }) {
  const n = game.history.length;
  if (n === 0) {
    return (
      <section className="card">
        <h2>Awards</h2>
        <TrophyShelf game={game} />
        <p>The trophy case is empty. After each season, his honours land here: All-Star Games, All-NBA teams, MVPs and the rest, set against the real career.</p>
      </section>
    );
  }
  return (
    <section>
      <div className="card">
        <h2>Awards</h2>
        <TrophyShelf game={game} />
        <AwardsGrid you={yourTotals(game)} real={ghostTotals(n)} caption={`Yours against the real career, through ${n} ${n === 1 ? 'season' : 'seasons'}`} />
      </div>

      <div className="card">
        <h3>Season by season</h3>
        <ol className="honours-list">
          {[...game.history].reverse().map((h) => {
            const mine = honourList(h.awards).filter((x) => !x.startsWith('All-Star'));
            const real = GHOST[h.idx];
            const theirs = ghostHonours(h.idx).filter((x) => !x.startsWith('All-Star'));
            return (
              <li key={h.idx}>
                <p className="h-season">
                  <b>{seasonLabel(h.idx)}</b> {TEAMS[h.teamId].city}
                </p>
                <p className={mine.length ? 'h-mine' : 'h-mine none'}>{mine.length ? mine.join(' · ') : 'No major honours'}</p>
                <p className="h-asg">{allStarLine(h.awards.allStar)}</p>
                <p className="h-real">
                  <span>Real:</span> {real ? `${theirs.length ? theirs.join(' · ') + '. ' : ''}${realAllStar(h.idx)}` : 'In progress.'}
                </p>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
