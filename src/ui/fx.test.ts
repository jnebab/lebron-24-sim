import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

const KEY = 'twentyfour-seasons.ui';

function storage(initial?: string) {
  const data = new Map<string, string>(initial === undefined ? [] : [[KEY, initial]]);
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    stored: () => JSON.parse(data.get(KEY) ?? 'null') as unknown,
  };
}

/** A fresh module, as after a reload. */
async function load() {
  vi.resetModules();
  return import('./fx');
}

/** The switch as a component sees it, and the setter it is handed. */
function use(fx: typeof import('./fx')) {
  let got!: ReturnType<typeof fx.useFx>;
  renderToString(
    createElement(() => {
      got = fx.useFx();
      return null;
    }),
  );
  return got;
}

afterEach(() => vi.unstubAllGlobals());

describe('the 3D scenes switch', () => {
  it('is on by default', async () => {
    vi.stubGlobal('localStorage', storage());
    const fx = await load();
    expect(fx.fxOn()).toBe(true);
    expect(use(fx)[0]).toBe(true);
  });

  it('is remembered', async () => {
    vi.stubGlobal('localStorage', storage());
    let fx = await load();
    use(fx)[1](false);
    expect(fx.fxOn()).toBe(false);
    expect(use(fx)[0]).toBe(false);
    fx = await load();
    expect(fx.fxOn()).toBe(false);
    use(fx)[1](true);
    expect((await load()).fxOn()).toBe(true);
  });

  it('keeps the folds and hints stored beside it', async () => {
    const s = storage(JSON.stringify({ folds: { a: true }, hints: { b: true } }));
    vi.stubGlobal('localStorage', s);
    use(await load())[1](false);
    expect(s.stored()).toEqual({ folds: { a: true }, hints: { b: true }, scenes: false });
  });

  it.each(['not json', 'null', '7', '"x"', '[1]', '{"scenes":"no"}'])('survives stored nonsense: %s', async (text) => {
    const s = storage(text);
    vi.stubGlobal('localStorage', s);
    const fx = await load();
    expect(fx.fxOn()).toBe(true);
    use(fx)[1](false);
    expect(fx.fxOn()).toBe(false);
    expect((s.stored() as { scenes: boolean }).scenes).toBe(false);
  });

  it('lasts for the session when storage is missing or full', async () => {
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    for (const broken of [undefined, full]) {
      vi.stubGlobal('localStorage', broken);
      const fx = await load();
      expect(fx.fxOn()).toBe(true);
      expect(() => use(fx)[1](false)).not.toThrow();
      expect(fx.fxOn()).toBe(false);
    }
  });
});
