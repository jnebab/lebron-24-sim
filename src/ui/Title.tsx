import { ACTS } from '../game/data';
import type { Loaded } from '../game/vault';
import { PastCareers } from './PastCareers';
import { BackupLink, SaveNotice } from './SaveCare';
import { Scene } from './Scene';

interface Props {
  onStart: (mode: 'history' | 'lottery') => void;
  /** Why a stored career was not opened, and its text */
  problem?: Loaded['problem'];
  problemRaw?: string | null;
}

export function Title({ onStart, problem, problemRaw }: Props) {
  return (
    <div className="app title">
      <Scene order={{ name: 'ball' }} className="title-ball" />
      <p className="kicker">An alternate history in 24 seasons</p>
      <h1>24 Seasons</h1>
      {problem && problemRaw != null && <SaveNotice problem={problem} raw={problemRaw} />}
      <p className="lede">
        It is June 2003. The best high-school player anyone has seen is about to be drafted first overall, and you run the team that gets him. Where he goes, you go. Keep him winning, keep him
        healthy, and keep his trust for twenty-four years.
      </p>

      <div className="start">
        <button className="primary" onClick={() => onStart('history')}>
          Start in Cleveland
          <small>The lottery falls as it really did</small>
        </button>
        <button className="primary alt" onClick={() => onStart('lottery')}>
          Spin the 2003 lottery
          <small>Six teams had a real chance at him</small>
        </button>
      </div>

      <PastCareers hideWhenEmpty />
      <div className="title-save">
        <BackupLink>Back up or restore a career</BackupLink>
      </div>

      <h2>How it plays</h2>
      <ol className="how">
        <li>Each summer you set the plan: LeBron’s minutes, who runs the offence, who plays with him.</li>
        <li>Every choice shows what it does to your chances before you make it.</li>
        <li>Then the season is played. You can change the plan once, at the trade deadline.</li>
        <li>In the playoffs you coach every game: his minutes, the defence and the offence. Or let a series play itself out.</li>
        <li>Some years are turning points, where his career can leave the path it really took.</li>
      </ol>

      <h2>The four acts</h2>
      <ul className="acts">
        {ACTS.map((a) => (
          <li key={a.n}>
            <strong>
              {a.name} <span>years {a.from + 1}–{a.to + 1}</span>
            </strong>
            {a.brief}
          </li>
        ))}
      </ul>
      <footer className="fine">An unofficial fan-made alternate history. Not affiliated with the NBA, its teams or any player. Every message and quote is fiction.</footer>
    </div>
  );
}
