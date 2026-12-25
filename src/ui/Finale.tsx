import { useState } from 'react';
import { SEASONS, seasonLabel, teamName } from '../game/data';
import { ghostTotals, verdict, yourTotals } from '../game/engine';
import { careerId } from '../game/shelf';
import type { GameState } from '../game/types';
import { AwardsGrid } from './Awards';
import { CompareTable, Timeline } from './Ledger';
import { PastCareers } from './PastCareers';
import { TrophyShelf } from './Trophy';
import { usePaperToss } from './usePaperToss';

export function Finale({ game, onRestart }: { game: GameState; onRestart: () => void }) {
  const [copied, setCopied] = useState(false);
  const paper = usePaperToss(`${careerId(game)}:career`);
  const you = yourTotals(game);
  const real = ghostTotals(SEASONS);
  const v = verdict(game);
  const stints = game.stints.map((s, i) => {
    const end = (game.stints[i + 1]?.fromIdx ?? SEASONS) - 1;
    return `${teamName(s.teamId)} (${seasonLabel(s.fromIdx).slice(0, 4)}–${2004 + end})`;
  });

  const summary = [
    `24 Seasons: "${v.title}"`,
    `${you.rings} championships, ${you.finals} Finals, ${you.mvps} MVPs, ${you.points.toLocaleString()} points`,
    `${you.allStars} All-Star selections (${you.asgMvps} All-Star MVPs), ${you.allNba} All-NBA (${you.allNba1} first team), ${you.allDefense} All-Defensive, ${you.fmvps} Finals MVPs, ${you.scoringTitles} scoring titles${you.roy ? ', Rookie of the Year' : ''}`,
    `Real career: ${real.rings} championships, ${real.finals} Finals, ${real.mvps} MVPs, ${real.points.toLocaleString()} points (23 seasons)`,
    `Real honours: ${real.allStars} All-Star selections (${real.asgMvps} All-Star MVPs), ${real.allNba} All-NBA (${real.allNba1} first team), ${real.allDefense} All-Defensive, ${real.fmvps} Finals MVPs, ${real.scoringTitles} scoring title, Rookie of the Year`,
    stints.join(' → '),
    ...game.forks.map((f) => `• ${f.text}`),
  ].join('\n');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section>
      <article {...paper}>
        <p className="masthead">
          Career retrospective <span>2003–2027</span>
        </p>
        <h2 className="headline">{v.title}</h2>
        <p className="lede">{v.line}</p>
        <p className="stints">{stints.join(' → ')}</p>
      </article>

      <div className="card">
        <CompareTable you={you} real={real} caption="Your 24 seasons against the real career (23 seasons completed)" />
      </div>

      <div className="card">
        <h3>The trophy case</h3>
        <TrophyShelf game={game} />
        <AwardsGrid you={you} real={real} caption="Career honours: yours over 24 seasons, the real career over 23" />
      </div>

      <Timeline game={game} />

      <PastCareers heading="How this one compares" current={careerId(game)} hideWhenEmpty />

      <div className="row">
        <button className="primary" onClick={copy}>
          {copied ? 'Copied' : 'Copy career summary'}
        </button>
        <button className="primary alt" onClick={onRestart}>
          Start a new career
        </button>
      </div>
    </section>
  );
}
