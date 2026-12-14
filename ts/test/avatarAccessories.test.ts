import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ACCESSORY_SLOTS, AVATAR_ACCESSORIES, AVATAR_ACCESSORY_TABLE, accessoryColours, accessorySlot, hexToRgb,
  isAvatarAccessory, parseAvatarAccessories,
} from '../src/core/index.js';
import { featureOf } from '../src/cube/cubePalette.js';

/*
 * The accessory catalogue (docs/design.md, "Accessories"): the append-only id list, the slots, how a
 * stored value is read back, and the colours with and without the tint.
 */

describe('AVATAR_ACCESSORIES', () => {
  it('is the approved list, in order (append-only: a new one goes at the end, never in the middle)', () => {
    expect(AVATAR_ACCESSORIES).toEqual([
      'copa', 'gorro', 'boina', 'corona', 'lazo', 'brote', 'gafas', 'gafasdesol', 'monoculo', 'manillar', 'morsa',
      'bigotito', 'pajarita', 'bufanda',
    ]);
    expect(ACCESSORY_SLOTS).toEqual(['head', 'eyes', 'face', 'neck']);
  });

  it('has one table row per id, in the same order, with valid colours and a label', () => {
    expect(Object.keys(AVATAR_ACCESSORY_TABLE)).toEqual([...AVATAR_ACCESSORIES]);
    for (const id of AVATAR_ACCESSORIES) {
      const row = AVATAR_ACCESSORY_TABLE[id];
      expect(row.id).toBe(id);
      expect(row.label.length).toBeGreaterThan(0);
      expect(() => hexToRgb(row.main)).not.toThrow();
      expect(() => hexToRgb(row.accent)).not.toThrow();
      expect(row.main).toBe(row.main.toLowerCase());
    }
  });

  it('puts each accessory in its slot', () => {
    const slots = Object.fromEntries(AVATAR_ACCESSORIES.map((id) => [id, accessorySlot(id)]));
    expect(slots).toEqual({
      copa: 'head', gorro: 'head', boina: 'head', corona: 'head', lazo: 'head', brote: 'head',
      gafas: 'eyes', gafasdesol: 'eyes', monoculo: 'eyes',
      manillar: 'face', morsa: 'face', bigotito: 'face',
      pajarita: 'neck', bufanda: 'neck',
    });
  });

  it('knows its ids and nothing else', () => {
    for (const id of AVATAR_ACCESSORIES) expect(isAvatarAccessory(id)).toBe(true);
    for (const out of ['sol', 'fino', 'COPA', '', 'cubo', 0, null, undefined, {}]) expect(isAvatarAccessory(out)).toBe(false);
  });
});

describe('parseAvatarAccessories', () => {
  it('keeps a valid pick, with or without a colour, and lower-cases the colour', () => {
    expect(parseAvatarAccessories({ head: { id: 'copa' }, eyes: { id: 'gafas', colour: '#AABBCC' }, tint: true }))
      .toEqual({ head: { id: 'copa' }, eyes: { id: 'gafas', colour: '#aabbcc' }, tint: true });
  });

  it('drops an unknown id, an id in the wrong slot and a pick that is not an object', () => {
    expect(parseAvatarAccessories({
      head: { id: 'sombrero' }, eyes: { id: 'copa' }, face: 'morsa', neck: { id: 'bufanda' },
    })).toEqual({ neck: { id: 'bufanda' } });
    expect(parseAvatarAccessories({ head: null, eyes: [], face: 3 })).toEqual({});
  });

  it('drops a bad colour and keeps the accessory', () => {
    for (const colour of ['red', '#abc', '#abcdef0', 'abcdef', '#ggghhh', 7, null, '']) {
      expect(parseAvatarAccessories({ face: { id: 'morsa', colour } })).toEqual({ face: { id: 'morsa' } });
    }
  });

  it('counts tint only as true, and reads anything else as nothing worn', () => {
    expect(parseAvatarAccessories({ tint: 'yes' })).toEqual({});
    expect(parseAvatarAccessories({ tint: false })).toEqual({});
    for (const junk of [undefined, null, 5, 'copa', [], [{ id: 'copa' }]]) expect(parseAvatarAccessories(junk)).toEqual({});
  });

  it('ignores keys that are not slots, even a prototype key', () => {
    const parsed = parseAvatarAccessories(JSON.parse('{"__proto__":{"id":"copa"},"hat":{"id":"copa"}}'));
    expect(parsed).toEqual({});
    expect(Object.keys(parsed)).toEqual([]);
  });
});

describe('accessoryColours', () => {
  const close = (got: readonly number[], want: readonly number[]) =>
    got.forEach((v, i) => expect(v).toBeCloseTo(want[i]!, 6));

  it('uses the catalogue colours when nothing is picked', () => {
    const c = accessoryColours('copa', undefined, [10, 20, 30], false);
    expect(c.main).toEqual([0xec, 0xe3, 0xd5]);
    expect(c.accent).toEqual([0x3a, 0x33, 0x46]);
  });

  it('takes a picked colour as the main one and keeps the catalogue accent', () => {
    const c = accessoryColours('gorro', { id: 'gorro', colour: '#336699' }, [10, 20, 30], false);
    expect(c.main).toEqual([0x33, 0x66, 0x99]);
    expect(c.accent).toEqual([0xf8, 0xed, 0xdd]);
  });

  it('darkens the main colour by a fifth of its lightness (HSL), grey and black included', () => {
    // #808080 is HSL l = 128/255; a fifth less is 0.8 of it.
    close(accessoryColours('boina', { id: 'boina', colour: '#808080' }, [0, 0, 0], false).dark, [102.4, 102.4, 102.4]);
    close(accessoryColours('boina', { id: 'boina', colour: '#000000' }, [0, 0, 0], false).dark, [0, 0, 0]);
    // pure red: l = 0.5, so 0.4 at full saturation
    close(accessoryColours('boina', { id: 'boina', colour: '#ff0000' }, [0, 0, 0], false).dark, [204, 0, 0]);
  });

  it('ignores the pick when tinted: the body\'s feature colour, a quarter deeper, and a whitened accent', () => {
    const body = [166, 152, 221] as const; // idle
    const feature = featureOf(body);
    const c = accessoryColours('copa', { id: 'copa', colour: '#ff0000' }, body, true);
    expect(c.main).toEqual(feature);
    expect(c.accent[0]).toBeCloseTo(166 + (255 - 166) * 0.55, 9);
    expect(c.accent[1]).toBeCloseTo(152 + (255 - 152) * 0.55, 9);
    expect(c.accent[2]).toBeCloseTo(221 + (255 - 221) * 0.55, 9);
    expect(accessoryColours('bufanda', undefined, body, true).main).toEqual(feature);
    const own = accessoryColours('copa', { id: 'copa', colour: '#ff0000' }, body, false).dark;
    expect(c.dark).not.toEqual(own);
    expect(Math.max(...c.dark)).toBeLessThan(Math.max(...c.main));
  });
});

describe('the C header', () => {
  const header = readFileSync(fileURLToPath(new URL('../c/mind_faces.h', import.meta.url)), 'utf8');

  it('carries the count, the slot count and one row per accessory, in order', () => {
    expect(header).toContain(`#define MF_AVATAR_ACCESSORY_COUNT (${AVATAR_ACCESSORIES.length})`);
    expect(header).toContain(`#define MF_AVATAR_ACCESSORY_SLOT_COUNT (${ACCESSORY_SLOTS.length})`);
    const macro = header.slice(header.indexOf('#define MF_AVATAR_ACCESSORIES(X)'));
    const rows = [...macro.matchAll(/^ {2}X\("(\w+)", (\w+), 0x([0-9a-f]{6})u, 0x([0-9a-f]{6})u\)/gm)].slice(0, AVATAR_ACCESSORIES.length);
    expect(rows.map((row) => row[1])).toEqual([...AVATAR_ACCESSORIES]);
    rows.forEach((row, i) => {
      const entry = AVATAR_ACCESSORY_TABLE[AVATAR_ACCESSORIES[i]!];
      expect(row[2]).toBe(entry.slot.toUpperCase());
      expect(`#${row[3]}`).toBe(entry.main);
      expect(`#${row[4]}`).toBe(entry.accent);
    });
  });
});
