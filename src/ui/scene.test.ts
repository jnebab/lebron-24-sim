import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import type { GameState } from '../game/types';
import { shelfHeight } from '../three/rows';

/** The page as it first paints, with the switch as given: before any 3D code has arrived. */
async function first(scenes: boolean, make: (ui: typeof import('./Trophy') & typeof import('./Scene')) => Parameters<typeof renderToString>[0]) {
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ scenes }), setItem: () => {} });
  vi.resetModules();
  return renderToString(make({ ...(await import('./Trophy')), ...(await import('./Scene')) }));
}
const won = (...idx: number[]) => ({ history: Array.from({ length: 24 }, (_, i) => ({ idx: i, playoff: idx.includes(i) ? 5 : 4 })) }) as unknown as GameState;

afterEach(() => vi.unstubAllGlobals());

describe('a scene before its 3D version exists', () => {
  it('shows the flat trophy, in the space the gold one will take', async () => {
    const html = await first(true, (ui) => createElement(ui.BigTrophy, { idx: 9 }));
    expect(html).toContain('class="scene po-gold"');
    expect(html).toContain('<svg class="po-trophy"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain('<canvas');
  });

  it('shows only the flat trophy when the switch is off', async () => {
    const html = await first(false, (ui) => createElement(ui.BigTrophy, { idx: 9 }));
    expect(html).toMatch(/^<svg class="po-trophy"[^>]*width="64" height="80"/);
    expect(html).not.toContain('scene');
  });

  it('leaves nothing on the title screen when the switch is off, and room for the ball when it is on', async () => {
    const ball = (ui: typeof import('./Scene')) => createElement(ui.Scene, { order: { name: 'ball' }, className: 'title-ball' });
    expect(await first(false, ball)).toBe('');
    expect(await first(true, ball)).toContain('title-ball');
  });

  it('lines up the flat trophies with their seasons, oldest first', async () => {
    for (const on of [true, false]) {
      const html = await first(on, (ui) => createElement(ui.TrophyShelf, { game: won(13, 8, 9, 17) }));
      expect(html.match(/<small>.*?<\/small>/g)).toEqual(['<small>2011–12</small>', '<small>2012–13</small>', '<small>2016–17</small>', '<small>2020–21</small>']);
      expect(html.includes(`height:${shelfHeight(4)}px`)).toBe(on);
    }
  });

  it('has room for the ball on its stand when nothing is won', async () => {
    const none = (ui: typeof import('./Trophy')) => createElement(ui.TrophyShelf, { game: won() });
    expect(await first(true, none)).toContain(`height:${shelfHeight(0)}px`);
    expect(await first(false, none)).toBe('');
  });
});
