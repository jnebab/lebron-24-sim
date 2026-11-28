import { useState } from 'react';
import { SEASONS, seasonLabel, teamName } from '../game/data';
import { ghostTotals, verdict, yourTotals } from '../game/engine';
import type { GameState } from '../game/types';
import { CompareTable, Timeline } from './Ledger';

export function Finale({ game, onRestart }: { game: GameState; onRestart: () => void }) {
  const [copied, setCopied] = useState(false);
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
    `Real career: ${real.rings} championships, ${real.finals} Finals, ${real.mvps} MVPs, ${real.points.toLocaleString()} points (23 seasons)`,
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
      <article className="paper">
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

      <Timeline game={game} />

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
