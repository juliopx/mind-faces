// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_EXPRESSIONS, type ExpressionEntry } from '../src/catalogue/index.js';
import * as loopModule from '../src/cube/index.js';
import { pastelOf, rgbCss } from '../src/cube/index.js';
import { Face, preloadAvatarView } from '../src/react/index.js';
import * as avatarModule from '../src/avatar/index.js';
import { hexToRgb } from '../src/core/colour.js';
import { DEFAULT_PALETTE, derivePalette } from '../src/core/palette.js';
import { RED_PALETTE } from './fixtures/avatarPalette.js';

/*
 * MindFace's face: the same component in
 * the header, the loader, the entity list and the sign-in screens. Decorative (aria-hidden). The
 * MindEmotion is drawn as SVG on an avatar's body in the state's colour, Mind's cube in Mind's colours
 * by default; the ASCII spans are gone. Its motion is the shared loop's (faceLoop.test.ts,
 * avatarFace.test.ts); jsdom has no GPU and lays nothing out, so here every body is its silhouette and a
 * live face registers but never moves: every change lands at once, as under reduced motion. The renderer
 * is loaded once for the file; «Face before its renderer is here» loads a fresh copy of the component.
 */

const face = (container: HTMLElement) => container.querySelector<HTMLElement>('.face')!;
/** Let a lazily loaded renderer (and the page's GPU choice) arrive. */
const settleAvatar = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); };
const hull = (container: HTMLElement) => container.querySelector<SVGPathElement>('.avatar-hull')!;

beforeAll(async () => { await preloadAvatarView(); });
beforeEach(() => { avatarModule.setAvatarGpuPreference('none'); });
afterEach(() => { loopModule.resetFaceLoop(); avatarModule.resetAvatarGpu(); vi.restoreAllMocks(); });

describe('Face (Mind\'s cube by default)', () => {
  it('is Mind\'s cube at rest: with no GPU its silhouette in the idle pastel, the glyph drawn on it', () => {
    const { container } = render(<Face emotion="calma" />);
    expect(face(container)).toHaveAttribute('data-avatar-shape', 'cubo');
    expect(face(container)).toHaveAttribute('data-avatar-body', 'silhouette');
    expect(hull(container).getAttribute('d')).toBe(avatarModule.AVATAR_SILHOUETTES.cubo);
    expect(hull(container).getAttribute('fill')).toBe(rgbCss(pastelOf('idle')));
    expect(container.querySelector('canvas')).toBeNull();
    expect(face(container)).toHaveAttribute('data-glyph', '•ᴗ•');
    expect(face(container)).toHaveAttribute('data-cube-state', 'idle');
    expect(face(container)).toHaveAttribute('data-emotion', 'calma');
    expect(container.querySelectorAll('.cube-eye')).toHaveLength(2);
    expect(container.querySelector('.cube-mouth path')).not.toBeNull();
  });

  it('has no ASCII rendering left: no glyph text, no eye/mouth/plain spans', () => {
    const { container } = render(<Face emotion="confianza" />);
    expect(face(container).textContent).toBe('');
    expect(container.querySelector('.face-head, .face-eye, .face-mouth, .face-plain')).toBeNull();
    expect(face(container)).not.toHaveAttribute('data-layout');
    // •̀֊•́: the accents became brows over round eyes.
    expect(container.querySelectorAll('.cube-eye path')).toHaveLength(2);
  });

  it('splits a decomposed glyph as its NFC form (o + U+0300 is ò, one grapheme)', () => {
    const entries: ExpressionEntry[] = [{ name: 'picardía', glyph: 'o\u0300ᴗo\u0301', layout: 'parts' }];
    const register = vi.fn<(elements: loopModule.RigElements | loopModule.RenderedRigElements, options: loopModule.RigOptions) => loopModule.RigHandle>(
      () => ({ update: vi.fn(), measure: vi.fn(), unregister: vi.fn(), lookAt: vi.fn(), amplitude: 1 }));
    vi.spyOn(loopModule, 'faceLoop').mockReturnValue({ register } as unknown as loopModule.FaceLoop);
    const { container } = render(<Face emotion="picardía" entries={entries} live />);
    expect(register.mock.calls[0]![1].layout).toBe('parts');
    expect(container.querySelectorAll('.cube-eye ellipse')).toHaveLength(2);
  });

  it('wears its accessories (the face layer\'s glasses and moustache), compared by value', () => {
    const { container, rerender } = render(<Face emotion="calma" accessories={{ eyes: { id: 'gafas' }, face: { id: 'morsa' } }} />);
    expect(container.querySelector('.cube-acc-eyes')!.childElementCount).toBe(3);
    expect(container.querySelector('.cube-acc-face')!.childElementCount).toBe(2);
    const lens = container.querySelector('.cube-acc-eyes > g');
    rerender(<Face emotion="calma" accessories={{ eyes: { id: 'gafas' }, face: { id: 'morsa' } }} />);
    expect(container.querySelector('.cube-acc-eyes > g')).toBe(lens);
    rerender(<Face emotion="calma" accessories={{ eyes: { id: 'monoculo' } }} />);
    expect(container.querySelector('.cube-acc-eyes')!.childElementCount).toBe(2);
    expect(container.querySelector('.cube-acc-face')!.childElementCount).toBe(0);
  });

  it('falls back to text inside the same box for a glyph that is not 3 graphemes', () => {
    const entries: ExpressionEntry[] = [{ name: 'guiño', glyph: '(◕‿◕)', layout: 'whole' }];
    const { container } = render(<Face emotion="guiño" entries={entries} />);
    expect(container.querySelector('.cube-plain text')).toHaveTextContent('(◕‿◕)');
    expect(container.querySelectorAll('.cube-eye > *')).toHaveLength(0);
  });

  it('takes the state\'s pastel from cubeState: error while knocked by default, sleeping through the seam', () => {
    const { container, rerender } = render(<Face emotion="noqueado" knocked />);
    expect(face(container)).toHaveAttribute('data-cube-state', 'error');
    expect(hull(container).getAttribute('fill')).toBe(rgbCss(pastelOf('error')));
    rerender(<Face emotion="sueño" cubeState="sleeping" />);
    expect(face(container)).toHaveAttribute('data-cube-state', 'sleeping');
    expect(hull(container).getAttribute('fill')).toBe(rgbCss(pastelOf('sleeping')));
    expect(face(container)).toHaveAttribute('data-glyph', '-.-');
    rerender(<Face emotion="calma" cubeState="thinking" />);
    expect(hull(container).getAttribute('fill')).toBe(rgbCss(pastelOf('thinking')));
  });

  it('keeps its elements across a new emotion: the renderer redraws the face in place', () => {
    const { container, rerender } = render(<Face emotion="calma" live />);
    const before = container.querySelector('.cube-face');
    rerender(<Face emotion="alegria" live />);
    expect(container.querySelector('.cube-face')).toBe(before);
    expect(face(container)).toHaveAttribute('data-glyph', 'ᵔᗜᵔ');
    expect(container.querySelector('.face-particles, .face-glyph-out')).toBeNull();
  });

  it('spins when asked (the loader): the renderer is told', () => {
    const { container, rerender } = render(<Face emotion="calma" size="lg" live spin cubeState="thinking" />);
    expect(face(container)).toHaveAttribute('data-spin', '');
    expect(face(container)).toHaveAttribute('data-cube-state', 'thinking');
    rerender(<Face emotion="calma" size="lg" live cubeState="thinking" />);
    // Off, the body finishes its turn: the attribute stays until the spin has stopped (no frames here).
    expect(face(container)).toHaveAttribute('data-spin', '');
  });

  it('follows the pointer while live and asked: passive window listeners, the offset to its centre, gone on unmount', () => {
    const lookAt = vi.fn();
    const register = vi.fn(() => ({ update: vi.fn(), measure: vi.fn(), unregister: vi.fn(), lookAt, amplitude: 1 }));
    vi.spyOn(loopModule, 'faceLoop').mockReturnValue({ register } as unknown as loopModule.FaceLoop);
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const { container, unmount } = render(<Face emotion="calma" size="xl" live spin follow cubeState="thinking" />);
    expect(face(container)).toHaveAttribute('data-follow', '');
    const added = add.mock.calls.filter(([type]) => type === 'pointermove' || type === 'pointerdown');
    expect(added.map(([type]) => type).sort()).toEqual(['pointerdown', 'pointermove']);
    for (const [, , options] of added) expect(options).toMatchObject({ passive: true });
    // The face's centre at (200, 300) in a 1000 × 800 window: the pointer at the right edge is +1.
    vi.spyOn(face(container), 'getBoundingClientRect').mockReturnValue({ left: 150, top: 250, width: 100, height: 100, right: 250, bottom: 350, x: 150, y: 250, toJSON: () => ({}) });
    vi.stubGlobal('innerWidth', 1000); vi.stubGlobal('innerHeight', 800);
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 700, clientY: 300 }));
    expect(lookAt).toHaveBeenLastCalledWith(1, 0);
    window.dispatchEvent(new MouseEvent('pointerdown', { clientX: 200, clientY: 100 }));
    expect(lookAt).toHaveBeenLastCalledWith(0, -0.5);
    unmount();
    const removed = remove.mock.calls.filter(([type]) => type === 'pointermove' || type === 'pointerdown');
    expect(removed).toHaveLength(2);
    for (const [type, handler] of added) expect(removed.some(([t, h]) => t === type && h === handler)).toBe(true);
    vi.unstubAllGlobals();
  });

  it('never listens to the pointer when not following or not live', () => {
    const add = vi.spyOn(window, 'addEventListener');
    render(<Face emotion="calma" size="xl" live />);
    render(<Face emotion="calma" size="xl" follow />);
    expect(add.mock.calls.filter(([type]) => String(type).startsWith('pointer'))).toEqual([]);
  });

  it('is decorative, sized, and keeps the caller class', () => {
    const { container } = render(<Face emotion="calma" size="lg" className="auth-face is-idle" />);
    expect(face(container)).toHaveAttribute('aria-hidden', 'true');
    expect(face(container)).toHaveClass('face', 'face-lg', 'auth-face', 'is-idle');
    for (const svg of container.querySelectorAll('svg')) expect(svg).toHaveAttribute('aria-hidden', 'true');
  });

  it('defaults to the header size (md) and to a still face', () => {
    const { container } = render(<Face emotion="calma" />);
    expect(face(container)).toHaveClass('face-md');
    expect(face(container)).not.toHaveAttribute('data-live');
    expect(face(container).getAttributeNames().filter((name) => name.startsWith('data-')).sort())
      .toEqual(['data-avatar-body', 'data-avatar-shape', 'data-cube-state', 'data-emotion', 'data-glyph']);
  });

  it('resolves through the default map and falls back to calma for an unknown name', () => {
    const { container, rerender } = render(<Face emotion="noqueado" />);
    expect(face(container)).toHaveAttribute('data-glyph', 'x_x');
    rerender(<Face emotion="no-such-emotion" />);
    expect(face(container)).toHaveAttribute('data-glyph', '•ᴗ•');
    // The entity's own map wins (Mind's knocked face is X_X, drawn as a cross too).
    rerender(<Face emotion="noqueado" entries={[...DEFAULT_EXPRESSIONS, { name: 'noqueado', glyph: 'X_X', layout: 'parts' }]} />);
    expect(face(container)).toHaveAttribute('data-glyph', 'X_X');
    expect(container.querySelector('text')).toBeNull();
  });

  it('a live face registers its renderer with the loop and unregisters when it goes; a still one never does', () => {
    const unregister = vi.fn();
    const update = vi.fn();
    const register = vi.fn<(elements: loopModule.RigElements | loopModule.RenderedRigElements, options: loopModule.RigOptions) => loopModule.RigHandle>(
      () => ({ update, measure: vi.fn(), unregister, lookAt: vi.fn(), amplitude: 1 }));
    vi.spyOn(loopModule, 'faceLoop').mockReturnValue({ register } as unknown as loopModule.FaceLoop);
    const still = render(<Face emotion="calma" />);
    still.unmount();
    expect(register).not.toHaveBeenCalled();
    const live = render(<Face emotion="calma" size="lg" live knocked />);
    expect(register).toHaveBeenCalledTimes(1);
    expect(register.mock.calls[0]![1]).toEqual({ size: 'lg', layout: 'parts', knocked: true });
    const elements = register.mock.calls[0]![0] as loopModule.RenderedRigElements;
    expect(elements.face).toHaveClass('face');
    expect(typeof elements.renderer.draw).toBe('function');
    live.rerender(<Face emotion="alegria" size="lg" live />);
    expect(update).toHaveBeenLastCalledWith({ size: 'lg', layout: 'parts', knocked: false });
    live.unmount();
    expect(unregister).toHaveBeenCalledTimes(1);
  });
});

describe('Face (the avatars)', () => {
  it('without shape or palette is Mind\'s: the cube in the default palette, the same as asking for them', () => {
    const plain = render(<Face emotion="calma" cubeState="thinking" />);
    const asked = render(<Face emotion="calma" cubeState="thinking" shape="cubo" palette={DEFAULT_PALETTE} />);
    expect(face(plain.container).outerHTML).toBe(face(asked.container).outerHTML);
    expect(hull(plain.container).getAttribute('fill')).toBe(rgbCss(hexToRgb(DEFAULT_PALETTE.thinking.body)));
  });

  it('with a shape draws its silhouette (no GPU here), the face on top, in the palette\'s colour', () => {
    const { container } = render(<Face emotion="calma" shape="nube" palette={RED_PALETTE} />);
    expect(face(container)).toHaveAttribute('data-avatar-shape', 'nube');
    expect(hull(container).getAttribute('d')).toBe(avatarModule.AVATAR_SILHOUETTES.nube);
    expect(hull(container).getAttribute('fill')).toBe(rgbCss(hexToRgb(RED_PALETTE.idle.body)));
    expect(container.querySelectorAll('.cube-eye')).toHaveLength(2);
  });

  it('rebuilds the body when the shape changes, and repaints on a new palette', () => {
    const { container, rerender } = render(<Face emotion="calma" shape="bola" palette={DEFAULT_PALETTE} />);
    expect(face(container)).toHaveAttribute('data-avatar-shape', 'bola');
    rerender(<Face emotion="calma" shape="gota" palette={DEFAULT_PALETTE} />);
    expect(face(container)).toHaveAttribute('data-avatar-shape', 'gota');
    expect(hull(container).getAttribute('d')).toBe(avatarModule.AVATAR_SILHOUETTES.gota);
    const red = derivePalette({ idle: '#d04040' });
    rerender(<Face emotion="calma" shape="gota" palette={red} />);
    expect(hull(container).getAttribute('fill')).toBe(rgbCss(hexToRgb(red.idle.body)));
  });

  it('hands its renderer the motion blur\'s shutter: the library\'s when none is given', () => {
    const asked = vi.spyOn(avatarModule.AvatarView.prototype, 'setShutter');
    const { rerender } = render(<Face emotion="calma" shape="bola" />);
    expect(asked).toHaveBeenLastCalledWith(undefined);
    rerender(<Face emotion="calma" shape="bola" shutterMs={0} />);
    expect(asked).toHaveBeenLastCalledWith(0);
    rerender(<Face emotion="calma" shape="bola" shutterMs={40} />);
    expect(asked).toHaveBeenLastCalledWith(40);
  });

  it('a palette alone draws the cube in it; with no GPU, the cube\'s silhouette', () => {
    const { container, rerender } = render(<Face emotion="calma" palette={RED_PALETTE} />);
    expect(face(container)).toHaveAttribute('data-avatar-shape', 'cubo');
    expect(face(container)).toHaveAttribute('data-avatar-body', 'silhouette');
    expect(hull(container).getAttribute('d')).toBe(avatarModule.AVATAR_SILHOUETTES.cubo);
    expect(hull(container).getAttribute('fill')).toBe(rgbCss(hexToRgb(RED_PALETTE.idle.body)));
    const blue = derivePalette({ idle: '#3050c0' });
    rerender(<Face emotion="calma" palette={blue} />);
    expect(hull(container).getAttribute('fill')).toBe(rgbCss(hexToRgb(blue.idle.body)));
  });
});

describe('Face before its renderer is here', () => {
  /** A copy of the component whose renderer has not been loaded yet, on a page with no GPU. */
  async function freshFace() {
    vi.resetModules();
    (await import('../src/avatar/avatarGpu.js')).setAvatarGpuPreference('none');
    const loop = await import('../src/cube/index.js');
    const { Face: Fresh, preloadAvatarView: loaded } = await import('../src/react/index.js');
    // The renderer's module, as the fresh Face loads it: awaited, not counted in ticks, as its import
    // takes as many as the modules behind it and the machine's load make it.
    const settleRenderer = async () => { await loaded(); await settleAvatar(); };
    return { Fresh, loop, settleRenderer };
  }
  afterEach(() => { vi.doUnmock('../src/avatar/avatarView.js'); vi.resetModules(); });

  it('shows the cube at rest, silhouette and face, the very picture the renderer starts from, then hands it over', async () => {
    const { Fresh, loop, settleRenderer } = await freshFace();
    const register = vi.fn(() => ({ update: vi.fn(), measure: vi.fn(), unregister: vi.fn(), lookAt: vi.fn(), amplitude: 1 }));
    vi.spyOn(loop, 'faceLoop').mockReturnValue({ register } as unknown as loopModule.FaceLoop);
    const { container } = render(<Fresh emotion="alegria" cubeState="speaking" live />);
    const waiting = face(container).outerHTML;
    expect(hull(container).getAttribute('d')).toBe(avatarModule.AVATAR_SILHOUETTES.cubo);
    expect(hull(container).getAttribute('fill')).toBe(rgbCss(pastelOf('speaking')));
    expect(container.querySelectorAll('.cube-eye')).toHaveLength(2);
    expect(face(container)).toHaveAttribute('data-glyph', 'ᵔᗜᵔ');
    expect(register).not.toHaveBeenCalled();
    await settleRenderer();
    // The renderer took the face over (the loop drives it now) from the same picture.
    expect(register).toHaveBeenCalledTimes(1);
    expect(face(container).outerHTML).toBe(waiting);
  });

  it('shows any other shape\'s silhouette, its face waiting for the renderer and its layout', async () => {
    const { Fresh, settleRenderer } = await freshFace();
    const { container } = render(<Fresh emotion="calma" shape="nube" palette={RED_PALETTE} />);
    expect(hull(container).getAttribute('d')).toBe(avatarModule.AVATAR_SILHOUETTES.nube);
    expect(hull(container).getAttribute('fill')).toBe(rgbCss(hexToRgb(RED_PALETTE.idle.body)));
    expect(container.querySelector<HTMLElement>('.cube-face')!.style.visibility).toBe('hidden');
    await settleRenderer();
    expect(container.querySelector<HTMLElement>('.cube-face')!.style.visibility).toBe('');
    expect(hull(container).getAttribute('d')).toBe(avatarModule.AVATAR_SILHOUETTES.nube);
  });

  it('keeps showing the shape at rest if the renderer cannot load, and follows the props', async () => {
    vi.resetModules();
    vi.doMock('../src/avatar/avatarView.js', () => { throw new Error('offline'); });
    const { Face: Fresh } = await import('../src/react/index.js');
    const { container, rerender } = render(<Fresh emotion="calma" />);
    await settleAvatar();
    expect(hull(container).getAttribute('d')).toBe(avatarModule.AVATAR_SILHOUETTES.cubo);
    expect(container.querySelectorAll('.cube-eye')).toHaveLength(2);
    rerender(<Fresh emotion="alegria" cubeState="thinking" />);
    expect(hull(container).getAttribute('fill')).toBe(rgbCss(pastelOf('thinking')));
    expect(face(container)).toHaveAttribute('data-glyph', 'ᵔᗜᵔ');
  });
});
