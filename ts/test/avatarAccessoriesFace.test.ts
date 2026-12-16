// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { NEUTRAL_POSE } from '../src/core/faceMotion.js';
import { FRAME_MS } from '../src/core/motionConstants.js';
import { accessoryColours } from '../src/core/avatarAccessories.js';
import { hexToRgb } from '../src/core/colour.js';
import { DEFAULT_PALETTE } from '../src/core/palette.js';
import { MOUTH_Y_MOUSTACHE } from '../src/cube/accessoryFace.js';
import { FACE_LAYOUT, rgbCss } from '../src/cube/index.js';
import { settle, setup } from './fixtures/avatarEnv.js';

/*
 * The face accessories on the web (cube/facePlane.ts, avatar/avatarViewLean.ts): the glasses and the
 * moustache in the face layer, in front of the features, in their colour or the body's; the mouth lower
 * under a moustache; sunglasses hiding the eyes but their brows; the parts moving with the face.
 */

const frame = (mouth = 1) => ({ pose: NEUTRAL_POSE, mouth, amplitude: 1, dt: FRAME_MS });
const mouthPlace = (root: HTMLElement) => root.querySelector('.cube-mouth')!.parentElement!;

describe('the face accessories on the web', () => {
  it('wear nothing by default: empty slots, the mouth where it was', () => {
    const { root } = setup();
    expect(root.querySelector('.cube-acc-eyes')!.childElementCount).toBe(0);
    expect(root.querySelector('.cube-acc-face')!.childElementCount).toBe(0);
    expect(mouthPlace(root).getAttribute('transform')).toBe(`translate(0,${FACE_LAYOUT.mouthY}) scale(${FACE_LAYOUT.mouthScale})`);
  });

  it('draw the glasses and the moustache after the features, in their own colour, the mouth lowered', () => {
    const { root } = setup({ accessories: { eyes: { id: 'gafas' }, face: { id: 'manillar', colour: '#112233' } } });
    const svg = root.querySelector('.cube-face svg')!;
    const kids = [...svg.children].map((el) => el.getAttribute('class'));
    expect(kids.slice(-2)).toEqual(['cube-acc cube-acc-face', 'cube-acc cube-acc-eyes']);
    expect(root.querySelector('.cube-acc-eyes')!.childElementCount).toBe(3);
    expect(root.querySelector('.cube-acc-face')!.childElementCount).toBe(2);
    expect((root.querySelector('.cube-acc-face') as SVGElement).style.getPropertyValue('--cube-acc')).toBe(rgbCss([0x11, 0x22, 0x33]));
    const own = accessoryColours('gafas', undefined, hexToRgb(DEFAULT_PALETTE.idle.body), false).main;
    expect((root.querySelector('.cube-acc-eyes') as SVGElement).style.getPropertyValue('--cube-acc')).toBe(rgbCss(own));
    expect(mouthPlace(root).getAttribute('transform')).toBe(`translate(0,${MOUTH_Y_MOUSTACHE}) scale(${FACE_LAYOUT.mouthScale})`);
  });

  it('take the body\'s colour when tinted', () => {
    const { root } = setup({ accessories: { eyes: { id: 'monoculo' }, tint: true } });
    const body = hexToRgb(DEFAULT_PALETTE.idle.body);
    const tinted = accessoryColours('monoculo', undefined, body, true).main;
    expect((root.querySelector('.cube-acc-eyes') as SVGElement).style.getPropertyValue('--cube-acc')).toBe(rgbCss(tinted));
  });

  it('behind sunglasses: only the brows of the eyes are drawn', () => {
    const { root, view } = setup({ glyph: '•̀ᴗ•́', accessories: { eyes: { id: 'gafasdesol' } } });
    for (const eye of root.querySelectorAll('.cube-eye')) expect(eye.childElementCount).toBe(1);
    view.setAccessories({});
    for (const eye of root.querySelectorAll('.cube-eye')) expect(eye.childElementCount).toBe(2);
    view.setAccessories({ eyes: { id: 'gafasdesol' } });
    view.setTarget('idle', 'x_x');
    for (const eye of root.querySelectorAll('.cube-eye')) expect(eye.childElementCount).toBe(0);
  });

  it('react to the face live: the glasses ease up on a happy face, the moustache moves with the mouth', async () => {
    const { root, view } = setup({ glyph: 'ᵔᗜᵔ', accessories: { eyes: { id: 'gafas' }, face: { id: 'morsa' } } });
    await settle();
    const lens = () => root.querySelector('.cube-acc-eyes > g')!.getAttribute('transform');
    const half = () => root.querySelector('.cube-acc-face > g')!.getAttribute('transform');
    view.draw(frame());
    const first = lens();
    for (let i = 0; i < 60; i++) view.draw(frame());
    expect(lens()).not.toBe(first);
    const still = half();
    view.draw(frame(1.6));
    expect(half()).not.toBe(still);
  });

  it('tilt the glasses on a dazed face without flattening them: every coefficient keeps its digits', async () => {
    const { root, view } = setup({ glyph: 'x_x', accessories: { eyes: { id: 'gafas' } } });
    await settle();
    for (let i = 0; i < 120; i++) view.draw(frame());
    const matrix = root.querySelector('.cube-acc-eyes > g')!.getAttribute('transform')!;
    const [a, b, c, d] = matrix.slice('matrix('.length, -1).split(',').map(Number);
    // a turn, as drawn: cos and sin of the dazed tilt, the lens neither squashed nor stretched
    expect(a).toBeCloseTo(d!, 3);
    expect(b).toBeCloseTo(-c!, 3);
    expect(Math.hypot(a!, b!)).toBeCloseTo(1, 2);
    expect(Math.abs(b!)).toBeGreaterThan(0.1);
  });

  it('ignore a body accessory and a value that says the same again', () => {
    const { root, view } = setup({ accessories: { head: { id: 'copa' } } });
    expect(root.querySelector('.cube-acc-eyes')!.childElementCount).toBe(0);
    view.setAccessories({ eyes: { id: 'gafas' } });
    const nodes = root.querySelector('.cube-acc-eyes')!.firstElementChild;
    view.setAccessories({ eyes: { id: 'gafas' } });
    expect(root.querySelector('.cube-acc-eyes')!.firstElementChild).toBe(nodes);
  });

  it('keep the springs when only the colour, the tint or a body accessory changes', async () => {
    const { root, view } = setup({ glyph: 'ᵔᗜᵔ', accessories: { eyes: { id: 'gafas' } } });
    await settle();
    const lens = () => root.querySelector('.cube-acc-eyes > g')!.getAttribute('transform');
    for (let i = 0; i < 300; i++) view.draw(frame());
    const settled = lens();
    expect(settled).not.toBe('matrix(1,0,0,1,-24,-12)');
    view.setAccessories({ eyes: { id: 'gafas', colour: '#123456' } });
    view.draw(frame());
    expect(lens()).toBe(settled);
    view.setAccessories({ eyes: { id: 'gafas', colour: '#123456' }, tint: true, head: { id: 'copa' } });
    view.draw(frame());
    expect(lens()).toBe(settled);
  });

  it('keep their pose through a size change on a still face', () => {
    const { root, view } = setup({ glyph: 'ᵔᗜᵔ', accessories: { eyes: { id: 'gafas' } } });
    const lens = () => root.querySelector('.cube-acc-eyes > g')!.getAttribute('transform');
    const before = lens();
    expect(before).toMatch(/^matrix\(/);
    view.setSize('md');
    expect(lens()).toBe(before);
  });
});
