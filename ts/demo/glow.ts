/*
 * The hover bloom's script, ported from the sister landing page (itself from the
 * Mind app's glow.ts): it picks one of three paths at random for each pass, the shape that suits the
 * element's proportions, and how far the light may reach before something would cut it. A pointer
 * starts it by hovering; a finger has no hover, so a tap plays it once.
 */

/** What blooms. glow.css lists the same selectors. */
export const GLOW_TARGETS = '.chip, .door, .tile, .menu a, .tab';
const GLOW_TAP_MS = 700;
/** From this width-to-height ratio the bloom would smear: the row gets an oval of its own. */
const GLOW_WIDE_RATIO = 3;
/** How far the light reaches past an element at its widest. */
const GLOW_REACH_PX = 32;
/** Under this much room, a near-square element's bloom is held in. */
const GLOW_HELD_PX = 20;
/** How far from each side to look for a neighbour, and where along the side. */
const PROBE_PX = [4, 10, 16, 24, GLOW_REACH_PX] as const;
const PROBE_ALONG = [0.2, 0.5, 0.8] as const;
const SOLID_ALPHA = 0.3;

type Axis = 'x' | 'y';
type Point = readonly [x: number, y: number];

const targetOf = (node: EventTarget | null): HTMLElement | null =>
  (node instanceof Element ? node.closest<HTMLElement>(GLOW_TARGETS) : null);

/** A background that hides what is behind it: the bloom paints at -1, under any such neighbour. */
function isSolid(background: string): boolean {
  if (background === 'transparent') return false;
  const alpha = /\/\s*([\d.]+)\)$/.exec(background)?.[1] ?? /^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)$/.exec(background)?.[1];
  return alpha === undefined || Number(alpha) > SOLID_ALPHA;
}

/** Whether what sits at a point hides the light of `element`: something solid outside its own branch. */
function covers(element: Element, hit: Element | null): boolean {
  for (let node = hit; node !== null && !node.contains(element); node = node.parentElement) {
    if (element.contains(node)) return false;
    if (isSolid(getComputedStyle(node).backgroundColor)) return true;
  }
  return false;
}

/** The room around an element before something stops its light: a box that clips it, or a solid neighbour. */
function roomOf(element: Element): Record<Axis, number> {
  const own = element.getBoundingClientRect();
  const room: Record<Axis, number> = { x: GLOW_REACH_PX, y: GLOW_REACH_PX };
  for (let node = element.parentElement; node !== null && node !== document.body; node = node.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(node);
    const box = node.getBoundingClientRect();
    if (overflowX !== 'visible') room.x = Math.min(room.x, own.left - box.left, box.right - own.right);
    if (overflowY !== 'visible') room.y = Math.min(room.y, own.top - box.top, box.bottom - own.bottom);
  }
  const free = (axis: Axis, point: (reach: number, along: number) => Point): void => {
    for (const reach of PROBE_PX) {
      if (reach > room[axis]) return;
      for (const along of PROBE_ALONG) {
        if (covers(element, document.elementFromPoint(...point(reach, along)))) { room[axis] = reach - PROBE_PX[0]; return; }
      }
    }
  };
  const across = (along: number): number => own.left + own.width * along;
  const down = (along: number): number => own.top + own.height * along;
  free('y', (reach, along) => [across(along), own.top - reach]);
  free('y', (reach, along) => [across(along), own.bottom + reach]);
  free('x', (reach, along) => [own.left - reach, down(along)]);
  free('x', (reach, along) => [own.right + reach, down(along)]);
  return { x: Math.max(0, Math.floor(room.x)), y: Math.max(0, Math.floor(room.y)) };
}

/** The look that suits the element: none for near-square (the bloom), else glow.css's contained ones. */
function shapeOf(element: Element, room: Record<Axis, number>): 'wide' | 'held' | undefined {
  const { width, height } = element.getBoundingClientRect();
  if (height > 0 && width / height >= GLOW_WIDE_RATIO) return 'wide';
  return Math.min(room.x, room.y) < GLOW_HELD_PX ? 'held' : undefined;
}

function prepare(element: HTMLElement): void {
  element.dataset.glowDir = String(Math.floor(Math.random() * 3));
  const room = roomOf(element);
  const shape = shapeOf(element, room);
  if (shape === undefined) delete element.dataset.glowShape; else element.dataset.glowShape = shape;
  element.style.setProperty('--glow-room-x', `${room.x}px`);
  element.style.setProperty('--glow-room-y', `${room.y}px`);
}

/** Listens once on the document, so a control rendered later needs nothing of its own. */
export function startGlow(root: Document = document): void {
  const timers = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
  root.addEventListener('pointerover', (event) => {
    if (event.pointerType === 'touch') return;
    for (let element = targetOf(event.target); element !== null; element = targetOf(element.parentElement)) {
      if (!(event.relatedTarget instanceof Node) || !element.contains(event.relatedTarget)) prepare(element);
    }
  });
  root.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'touch') return;
    const element = targetOf(event.target);
    if (element === null) return;
    clearTimeout(timers.get(element));
    prepare(element);
    element.removeAttribute('data-glow-tap');
    void element.offsetWidth; // a second tap restarts the animation
    element.setAttribute('data-glow-tap', '');
    timers.set(element, setTimeout(() => { element.removeAttribute('data-glow-tap'); timers.delete(element); }, GLOW_TAP_MS));
  });
}
