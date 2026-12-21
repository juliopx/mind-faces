import { describe, expect, it } from 'vitest';
import { AVATAR_SHAPES } from '../src/core/avatarShapes.js';
import { AVATAR_FRAMING, FRAMED_NECK_ACCESSORIES, FRAMING_REFERENCE, HEAD_ACCESSORIES, avatarView } from '../src/core/avatarFraming.js';
import { NECK_ACCESSORIES, deriveAvatarFraming, framingLiteral } from '../tools/avatarFraming.js';

describe('the avatars\' framing', () => {
  it('is what the shapes and the accessories give (run `pnpm frame:avatars` and paste it otherwise)', async () => {
    const derived = await deriveAvatarFraming();
    const stale: string[] = [];
    for (const id of AVATAR_SHAPES) {
      if (Math.abs(AVATAR_FRAMING[id].zoom - derived[id].zoom) > 6e-4) stale.push(`${id} zoom`);
      const rows = [['head', AVATAR_FRAMING[id].head, derived[id].head] as const,
        ...FRAMED_NECK_ACCESSORIES.map((n) => [n, AVATAR_FRAMING[id].neck[n] ?? {}, derived[id].neck[n]!] as const)];
      for (const [name, table, fresh] of rows) {
        for (const h of HEAD_ACCESSORIES) {
          const [zoom, drop] = table[h] ?? [Number.NaN, Number.NaN];
          if (!(Math.abs(zoom - fresh[h]!.zoom) <= 6e-4 && Math.abs(drop - fresh[h]!.drop) <= 6e-3)) stale.push(`${id} ${name} ${h}`);
        }
      }
    }
    expect(stale, stale.length ? await framingLiteral() : '').toEqual([]);
  });

  it('gives a row of its own to every neck accessory that hangs under the body, and only to those', async () => {
    const derived = await deriveAvatarFraming();
    for (const n of NECK_ACCESSORIES) {
      const differs = AVATAR_SHAPES.some((id) => HEAD_ACCESSORIES.some((h) =>
        Math.abs(derived[id].neck[n]![h]!.zoom - derived[id].head[h]!.zoom) > 6e-4));
      expect(differs, n).toBe((FRAMED_NECK_ACCESSORIES as readonly string[]).includes(n));
    }
    expect(avatarView('bola', { head: { id: 'copa' }, neck: { id: 'bufanda' } }).zoom).toBeLessThan(avatarView('bola', { head: { id: 'copa' } }).zoom);
    expect(avatarView('bola', { head: { id: 'copa' }, neck: { id: 'pajarita' } })).toEqual(avatarView('bola', { head: { id: 'copa' } }));
    expect(avatarView('bola', { neck: { id: 'bufanda' } })).toEqual(avatarView('bola'));
  });

  it('keeps the reference shape as it always was, and never zooms a hat-wearer in past its bare size', () => {
    expect(AVATAR_FRAMING[FRAMING_REFERENCE].zoom).toBe(1);
    for (const id of AVATAR_SHAPES) {
      for (const h of HEAD_ACCESSORIES) {
        const [zoom, drop] = AVATAR_FRAMING[id].head[h]!;
        expect(zoom).toBeLessThanOrEqual(AVATAR_FRAMING[id].zoom);
        expect(drop).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('frames an unknown shape as the default one', () => {
    expect(avatarView('nope')).toEqual(avatarView('cubo'));
    expect(avatarView('nope', { head: { id: 'gorro' } })).toEqual(avatarView('cubo', { head: { id: 'gorro' } }));
  });
});
