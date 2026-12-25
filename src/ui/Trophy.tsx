import { seasonLabel } from '../game/data';
import type { GameState } from '../game/types';
import { shelfHeight } from '../three/rows';
import { useFx } from './fx';
import { Scene } from './Scene';

export function Trophy({ width = 64 }: { width?: number }) {
  return (
    <svg className="po-trophy" viewBox="0 0 48 60" width={width} height={width * 1.25} aria-hidden="true">
      <circle cx="24" cy="15" r="12" fill="none" stroke="currentColor" strokeWidth="2.5" />
      <path d="M12.5 12c7 5 16 5 23 0M24 3v24M14.5 23l4 18h11l4-18" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13 46h22v9H13z" fill="currentColor" />
    </svg>
  );
}

/** The trophy just won. */
export function BigTrophy({ idx }: { idx: number }) {
  const [on] = useFx();
  return (
    <Scene order={{ name: 'champions', season: idx, label: seasonLabel(idx) }} className="po-gold">
      <Trophy width={on ? 144 : 64} />
    </Scene>
  );
}

/** Every trophy he has won, side by side, oldest first. The tiles below say the same in numbers, so this is only for the eye. */
export function TrophyShelf({ game }: { game: GameState }) {
  const titles = game.history.filter((h) => h.playoff === 5).map((h) => ({ season: h.idx, label: seasonLabel(h.idx) }));
  return (
    <Scene order={{ name: 'shelf', titles }} className="shelf-3d" style={{ height: shelfHeight(titles.length) }}>
      {titles.length > 0 && (
        <ul className="shelf-flat" aria-hidden="true">
          {titles.map((t) => (
            <li key={t.season}>
              <Trophy width={titles.length > 5 ? 32 : 40} />
              <small>{t.label}</small>
            </li>
          ))}
        </ul>
      )}
    </Scene>
  );
}
