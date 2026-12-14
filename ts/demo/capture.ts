import {
  AvatarView, BODY_ACCESSORIES, avatarAccessoryMeshes, avatarGpu, avatarMeshes, bodyMatrices, exposureJitter, setAvatarGpuPreference,
  type BodyAccessoryId, type BodyFrame,
} from 'mind-faces/avatar';
import {
  AVATAR_SHAPES, DEFAULT_PALETTE, FRAME_MS, NEUTRAL_POSE, accessorySlot, derivePalette, isAvatarAccessory, isAvatarShape,
  parseAvatarAccessories, seededRandom, type AvatarShapeId,
} from 'mind-faces/core';
import 'mind-faces/face.css';

/*
 * The capture page (docs/design.md): avatars drawn at known moments,
 * for a headless browser to photograph. Each box is a face's box at `?box=` CSS px on the prototype's
 * canvas colour, with no loop: the page drives each view itself with the neutral pose, so a frame is the
 * same every run.
 *   ?shapes=all | <id>,<id>…   which shapes (all 14 by default)
 *   ?mode=rest | turn | both   at rest, or mid-turn (a state change at progress ?p=, 0.4 by default), or both
 *   ?face=0                    hide the painted face (the body alone, for the frame diffs)
 *   ?gpu=webgl2 | none         narrow the fallback chain
 *   ?acc=<id>,<id>…            what every face wears (one accessory per slot); ?tint=1 in the state's colour
 * When everything is drawn, `window.__capture` holds each box's rectangle and what drew it.
 * `window.__time(sizes, exposures, frames)` times the backend alone: it renders `frames` body frames of
 * `exposures` exposures to one canvas per size, round-robin, and gives the main thread's ms per frame.
 */

const params = new URLSearchParams(location.search);
const gpu = params.get('gpu');
if (gpu === 'webgl2' || gpu === 'none') setAvatarGpuPreference(gpu);
const shapes: AvatarShapeId[] = (params.get('shapes') ?? 'all') === 'all'
  ? [...AVATAR_SHAPES]
  : (params.get('shapes') ?? '').split(',').filter(isAvatarShape);
const mode = params.get('mode') ?? 'both';
const box = Number(params.get('box') ?? 380);
const progress = Number(params.get('p') ?? 0.4);
const worn = parseAvatarAccessories({
  ...Object.fromEntries((params.get('acc') ?? '').split(',').filter(isAvatarAccessory).map((id) => [accessorySlot(id), { id }])),
  tint: params.get('tint') === '1',
});
const bodyWorn = (['head', 'neck'] as const).map((slot) => worn[slot]?.id)
  .filter((id): id is BodyAccessoryId => (BODY_ACCESSORIES as readonly string[]).includes(id ?? ''));
const GLYPH = '•ᴗ•';
/** Mid-turn in the idle colour: every state's body is idle's, so a state change turns without a tint. */
const IDLE = DEFAULT_PALETTE.idle.body;
const IDLE_EVERYWHERE = derivePalette({ idle: IDLE, listening: IDLE, thinking: IDLE, speaking: IDLE, error: IDLE });

const style = document.createElement('style');
style.textContent = `
  body { margin: 0; background: #13121e; }
  #boxes { display: flex; flex-wrap: wrap; gap: 0; }
  .shot { width: ${box}px; height: ${box}px; background: #13121e; position: relative; }
  .shot .face { width: ${box}px; height: ${box}px; font-size: ${box / 2.06}px; }
  ${params.get('face') === '0' ? '.cube-face { visibility: hidden; }' : ''}
`;
document.head.append(style);

interface Shot { shape: AvatarShapeId; mode: 'rest' | 'turn'; rect: DOMRect; drawing: string; kind: string; progress: number | null }

async function main(): Promise<void> {
  const backend = await avatarGpu().ready();
  await Promise.all(shapes.map((id) => avatarMeshes().load(id)));
  await Promise.all(bodyWorn.map((id) => avatarAccessoryMeshes().load(id)));
  const holder = document.getElementById('boxes')!;
  const env = { pixelRatio: () => window.devicePixelRatio || 1, maxExposures: 32 };
  const made: Array<{ view: AvatarView; shape: AvatarShapeId; mode: 'rest' | 'turn'; el: HTMLElement; progress: number | null }> = [];
  for (const shape of shapes) {
    for (const m of mode === 'both' ? (['rest', 'turn'] as const) : [mode as 'rest' | 'turn']) {
      const shot = document.createElement('div');
      shot.className = 'shot';
      const face = document.createElement('span');
      face.className = 'face face-xl';
      face.setAttribute('aria-hidden', 'true');
      shot.append(face);
      holder.append(shot);
      const view = new AvatarView(face, {
        shape, state: 'idle', glyph: GLYPH, size: 'xl', palette: m === 'turn' ? IDLE_EVERYWHERE : DEFAULT_PALETTE,
        random: seededRandom(7), env, accessories: worn,
      });
      let at: number | null = null;
      if (m === 'turn') {
        const frame = { pose: NEUTRAL_POSE, mouth: 1, amplitude: 1, dt: FRAME_MS };
        view.draw(frame);
        view.setTarget('listening', GLYPH);
        for (let i = 0; i < 400; i++) {
          view.draw(frame);
          const turn = view.rolls.rolling;
          if (!turn) break;
          at = (view.rolls.now - turn.start) / turn.ms;
          if (at >= progress) break;
        }
      }
      made.push({ view, shape, mode: m, el: shot, progress: at });
    }
  }
  // Rest frames draw when their mesh is in; give them a frame or two.
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  const shots: Shot[] = made.map(({ view, shape, mode: m, el, progress: p }) => ({
    shape, mode: m, rect: el.getBoundingClientRect(), drawing: view.drawing, kind: backend?.kind ?? 'none', progress: p,
  }));
  (window as unknown as { __capture: unknown }).__capture = shots.map((s) => ({ ...s, rect: { x: s.rect.x, y: s.rect.y, w: s.rect.width, h: s.rect.height } }));
}

async function time(sizes: number[], exposures: number, frames: number): Promise<{ kind: string; msPerFrame: number; worst: number }> {
  const backend = await avatarGpu().ready();
  if (!backend) return { kind: 'none', msPerFrame: 0, worst: 0 };
  const mesh = await avatarMeshes().load('nube');
  const surfaces = sizes.map(() => backend.createSurface(document));
  for (const s of surfaces) document.body.append(s.canvas);
  let worst = 0;
  const started = performance.now();
  for (let f = 0; f < frames; f++) {
    const i = f % sizes.length;
    const a = f * 0.01;
    const world: [[number, number, number], [number, number, number], [number, number, number]] = [[Math.cos(a), 0, Math.sin(a)], [0, 1, 0], [-Math.sin(a), 0, Math.cos(a)]];
    const frame: BodyFrame = {
      shape: 'nube', width: sizes[i]!, height: sizes[i]!, colour: [166, 152, 221], motion: 0.5,
      exposures: Array.from({ length: exposures }, (_, e) => bodyMatrices(world, 1, exposureJitter(e))),
    };
    const t = performance.now();
    surfaces[i]!.render(frame, mesh);
    worst = Math.max(worst, performance.now() - t);
  }
  const msPerFrame = (performance.now() - started) / frames;
  for (const s of surfaces) s.dispose();
  return { kind: backend.kind, msPerFrame, worst };
}
(window as unknown as { __time: typeof time }).__time = time;

void main();
