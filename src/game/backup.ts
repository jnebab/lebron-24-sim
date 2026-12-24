/**
 * Backup codes: a save as one line of text. An imported code is untrusted input: it is size-limited,
 * checked, decoded and then handed to readSave like any other save. Nothing is ever evaluated.
 *
 *   24S1.<g = gzip | p = plain>.<checksum>.<base64url>
 */
import { readSave, type ReadResult } from './save';

export const MAX_CODE_CHARS = 1_500_000;
export const MAX_SAVE_BYTES = 3_000_000;
const PREFIX = '24S1';

const gzip = () => typeof CompressionStream === 'function';
const gunzip = () => typeof DecompressionStream === 'function';

function checksum(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64(text: string): Uint8Array {
  const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** Runs bytes through a (de)compression stream, stopping as soon as the output passes `limit`. */
async function pipe(bytes: Uint8Array, stream: ReadableWritablePair<Uint8Array, BufferSource>, limit: number): Promise<Uint8Array> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(stream).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new Error('too big');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

export async function encodeSave(json: string, opts: { compress?: boolean } = {}): Promise<string> {
  let bytes: Uint8Array = new TextEncoder().encode(json);
  let kind = 'p';
  if ((opts.compress ?? true) && gzip()) {
    try {
      bytes = await pipe(bytes, new CompressionStream('gzip'), Infinity);
      kind = 'g';
    } catch {
      kind = 'p';
    }
  }
  const body = toBase64(bytes);
  return `${PREFIX}.${kind}.${checksum(body)}.${body}`;
}

export type Decoded = { ok: true; json: string } | { ok: false; why: string };

/** A backup code, or the raw text of a save (what "Copy it" gives for a save that could not be opened). */
export async function decodeSave(input: string): Promise<Decoded> {
  const no = (why: string): Decoded => ({ ok: false, why });
  const big = 'That is far too big to be a 24 Seasons save.';
  if (input.length > MAX_SAVE_BYTES) return no(big);
  const trimmed = input.trim();
  if (!trimmed) return no('Paste a code, or choose a file.');
  if (trimmed.startsWith('{')) return { ok: true, json: trimmed };
  const code = trimmed.replace(/\s+/g, '');
  if (code.length > MAX_CODE_CHARS) return no(big);
  const m = /^24S1\.([gp])\.([0-9a-z]+)\.([A-Za-z0-9_-]+)$/.exec(code);
  if (!m) return no('That is not a 24 Seasons backup code.');
  const [, kind, sum, body] = m;
  if (checksum(body) !== sum) return no('Part of the code is missing or changed. Copy the whole code and try again.');
  try {
    let bytes = fromBase64(body);
    if (kind === 'g') {
      if (!gunzip()) return no('This browser is too old to open this code.');
      bytes = await pipe(bytes, new DecompressionStream('gzip'), MAX_SAVE_BYTES);
    }
    if (bytes.length > MAX_SAVE_BYTES) return no(big);
    return { ok: true, json: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    return no('The code could not be read.');
  }
}

/** Decode and validate in one step. */
export async function readBackup(input: string): Promise<ReadResult | { kind: 'unreadable'; why: string }> {
  const d = await decodeSave(input);
  return d.ok ? readSave(d.json) : { kind: 'unreadable', why: d.why };
}
