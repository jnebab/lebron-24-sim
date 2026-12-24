import { careerId } from '../game/shelf';
import type { GameState } from '../game/types';
import { Awards } from './Awards';
import { Ledger, Timeline } from './Ledger';
import { PastCareers } from './PastCareers';
import { SaveCare } from './SaveCare';

export type CareerView = 'compare' | 'timeline' | 'awards' | 'past';
export const CAREER_VIEWS: [CareerView, string][] = [
  ['compare', 'Compare'],
  ['timeline', 'Timeline'],
  ['awards', 'Awards'],
  ['past', 'Past careers'],
];

/** The Career tab: this career against the real one, and the ones before it. */
export function Career({ game, view }: { game: GameState; view: CareerView }) {
  if (view === 'compare') return <Ledger game={game} />;
  if (view === 'timeline') return <Timeline game={game} />;
  if (view === 'awards') return <Awards game={game} />;
  return (
    <>
      <PastCareers current={careerId(game)} />
      <div className="card">
        <SaveCare />
      </div>
    </>
  );
}
