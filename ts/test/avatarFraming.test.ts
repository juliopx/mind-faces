import { describe, expect, it } from 'vitest';
import { AVATAR_SHAPES } from '../src/core/avatarShapes.js';
import { AVATAR_FRAMING, FRAMING_REFERENCE, HEAD_ACCESSORIES, avatarView } from '../src/core/avatarFraming.js';
import { deriveAvatarFraming, framingLiteral } from '../tools/avatarFraming.js';

describe('the avatars\' framing', () => {
  it('is what the shapes and the accessories give (run `pnpm frame:avatars` and paste it otherwise)', async () => {
    const derived = await deriveAvatarFraming();
    const stale: string[] = [];
    for (const id of AVATAR_SHAPES) {
      if (Math.abs(AVATAR_FRAMING[id].zoom - derived[id].zoom) > 6e-4) stale.push(`${id} zoom`);
      for (const h of HEAD_ACCESSORIES) {
        const [zoom, drop] = AVATAR_FRAMING[id].head[h] ?? [Number.NaN, Number.NaN];
        const fresh = derived[id].head[h]!;
        if (!(Math.abs(zoom - fresh.zoom) <= 6e-4 && Math.abs(drop - fresh.drop) <= 6e-3)) stale.push(`${id} ${h}`);
      }
    }
    expect(stale, stale.length ? await framingLiteral() : '').toEqual([]);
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
