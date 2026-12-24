import { describe, expect, it, vi } from 'vitest';
import { MAX_CODE_CHARS, MAX_SAVE_BYTES, decodeSave, encodeSave, readBackup } from './backup';
import { newGame } from './engine';

const json = JSON.stringify({ ...newGame('history', 5), extra: 'Ginóbili ★' });

describe('backup codes', () => {
  it('round-trips compressed and not', async () => {
    const small = await encodeSave(json);
    const plain = await encodeSave(json, { compress: false });
    expect(small).toMatch(/^24S1\.g\./);
    expect(plain).toMatch(/^24S1\.p\./);
    expect(small.length).toBeLessThan(plain.length / 2);
    for (const code of [small, plain]) {
      expect(await decodeSave(code)).toEqual({ ok: true, json });
      // Messaging apps wrap long lines.
      expect(await decodeSave(`  ${code.replace(/(.{60})/g, '$1\n')}\n`)).toEqual({ ok: true, json });
      expect((await readBackup(code)).kind).toBe('ok');
    }
  });

  it('falls back to a plain code without CompressionStream, which still opens', async () => {
    vi.stubGlobal('CompressionStream', undefined);
    const code = await encodeSave(json);
    vi.unstubAllGlobals();
    expect(code).toMatch(/^24S1\.p\./);
    expect(await decodeSave(code)).toEqual({ ok: true, json });
  });

  it('takes the raw text of a save too', async () => {
    expect((await readBackup(json)).kind).toBe('ok');
  });

  it('refuses a tampered or cut-off code', async () => {
    const code = await encodeSave(json);
    const at = code.length - 20;
    const flipped = code.slice(0, at) + (code[at] === 'A' ? 'B' : 'A') + code.slice(at + 1);
    for (const bad of [flipped, code.slice(0, -30), 'hello', '24S1.g.abc.***', '24S2.p.1.AAAA']) {
      expect((await decodeSave(bad)).ok, bad.slice(-30)).toBe(false);
    }
  });

  it('refuses what is too big, before and after unpacking', async () => {
    expect((await decodeSave('x'.repeat(MAX_SAVE_BYTES + 1))).ok).toBe(false);
    expect((await decodeSave(`24S1.p.0.${'A'.repeat(MAX_CODE_CHARS)}`)).ok).toBe(false);
    // A small code that unpacks into something huge.
    const bomb = await encodeSave(' '.repeat(MAX_SAVE_BYTES * 3));
    expect(bomb.length).toBeLessThan(MAX_CODE_CHARS);
    expect((await decodeSave(bomb)).ok).toBe(false);
  });

  it('hands what it decodes to the same checks as any save', async () => {
    expect((await readBackup(await encodeSave('{"version":99}'))).kind).toBe('newer');
    expect((await readBackup(await encodeSave('alert(1)'))).kind).toBe('damaged');
  });
});
