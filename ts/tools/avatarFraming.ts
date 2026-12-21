import { AVATAR_SHAPES, type AvatarShapeId } from '../src/core/avatarShapes.js';
import { AVATAR_ACCESSORIES, accessorySlot, type AvatarAccessoryId } from '../src/core/avatarAccessories.js';
import { FRAMING_HAT_TOP, FRAMING_REACH, FRAMED_NECK_ACCESSORIES, FRAMING_REFERENCE, HEAD_ACCESSORIES, type AvatarView } from '../src/core/avatarFraming.js';
import { AVATAR_SILHOUETTES } from '../src/avatar/silhouettes.js';
import { ACCESSORY_SILHOUETTES } from '../src/avatar/accessorySilhouettes.js';
import { decodeAvatarMesh } from '../src/avatar/meshCodec.js';
import { AVATAR_MESH_IMPORTERS } from '../src/avatar/meshes.js';

/*
 * Where `AVATAR_FRAMING` (src/core/avatarFraming.ts) comes from: each shape's rest outline, its mesh's
 * reach and the body accessories' rest outlines on it. `test/avatarFraming.test.ts` derives it again and
 * fails while the table differs; `pnpm frame:avatars` prints a fresh table to paste.
 */

const points = (d: string): Array<[number, number]> =>
  [...d.matchAll(/(-?[\d.]+)[ ,](-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);

/** The area an outline encloses (box units²): every loop's shoelace sum, outer loops only. */
function outlineArea(d: string): number {
  let area = 0;
  for (const loop of d.split('M').filter(Boolean)) {
    const p = points(`M${loop}`);
    let a = 0;
    for (let i = 0; i < p.length; i++) {
      const [x1, y1] = p[i]!, [x2, y2] = p[(i + 1) % p.length]!;
      a += x1 * y2 - x2 * y1;
    }
    area += a / 2;
  }
  return Math.abs(area);
}

/** How far the mesh reaches from the body's centre (box units): what a turn can bring to the box's edge. */
async function meshReach(id: AvatarShapeId): Promise<number> {
  const { positions } = decodeAvatarMesh((await AVATAR_MESH_IMPORTERS[id]()).MESH);
  let reach = 0;
  for (let i = 0; i < positions.length; i += 3) reach = Math.max(reach, Math.hypot(positions[i]!, positions[i + 1]!, positions[i + 2]!));
  return reach;
}

const top = (paths: readonly string[]): number => Math.min(...paths.flatMap((d) => points(d).map(([, y]) => y)));
const bottom = (paths: readonly string[]): number => Math.max(...paths.flatMap((d) => points(d).map(([, y]) => y)));

export const NECK_ACCESSORIES = AVATAR_ACCESSORIES.filter((id) => accessorySlot(id) === 'neck');

type Rows = Partial<Record<AvatarAccessoryId, AvatarView>>;
export interface DerivedFraming { zoom: number; head: Rows; neck: Partial<Record<AvatarAccessoryId, Rows>> }

/** Each shape's framing, unrounded: bare, with each head accessory, and with each head accessory over
 *  each neck accessory (every one, so the test can tell which need their own row). */
export async function deriveAvatarFraming(): Promise<Record<AvatarShapeId, DerivedFraming>> {
  const reference = outlineArea(AVATAR_SILHOUETTES[FRAMING_REFERENCE]);
  const out = {} as Record<AvatarShapeId, DerivedFraming>;
  for (const id of AVATAR_SHAPES) {
    const reach = await meshReach(id);
    const zoom = Math.min(Math.sqrt(reference / outlineArea(AVATAR_SILHOUETTES[id])), FRAMING_REACH / reach);
    const worn = ACCESSORY_SILHOUETTES[id] as Readonly<Record<string, readonly string[]>>;
    // The lowest the body can reach (a turn: the mesh's reach), or the lowest a neck accessory hangs at rest.
    const rows = (low: number): Rows => {
      const head: Rows = {};
      for (const h of HEAD_ACCESSORIES) {
        const high = top(worn[h]!);
        const z = Math.min(zoom, (FRAMING_REACH - FRAMING_HAT_TOP) / (low - high));
        head[h] = { zoom: z, drop: Math.max(0, FRAMING_HAT_TOP - high * z) };
      }
      return head;
    };
    const bare = Math.max(reach, bottom([AVATAR_SILHOUETTES[id]]));
    out[id] = { zoom, head: rows(bare), neck: Object.fromEntries(NECK_ACCESSORIES.map((n) => [n, rows(Math.max(bare, bottom(worn[n]!)))])) };
  }
  return out;
}

const r3 = (n: number): string => (Math.round(n * 1000) / 1000).toString();
const r2 = (n: number): string => (Math.round(n * 100) / 100).toString();
const rowLiteral = (rows: Rows): string =>
  `{ ${HEAD_ACCESSORIES.map((h) => `${h}: [${r3(rows[h]!.zoom)}, ${r2(rows[h]!.drop)}]`).join(', ')} }`;

/** The table as `AVATAR_FRAMING`'s literal. */
export async function framingLiteral(): Promise<string> {
  const derived = await deriveAvatarFraming();
  const rows = AVATAR_SHAPES.map((id) => {
    const { zoom, head, neck } = derived[id];
    const necks = FRAMED_NECK_ACCESSORIES.map((n) => `${n}: ${rowLiteral(neck[n]!)}`).join(', ');
    return `  ${id}: {\n    zoom: ${r3(zoom)},\n    head: ${rowLiteral(head)},\n    neck: { ${necks} },\n  },`;
  });
  return `{\n${rows.join('\n')}\n}`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  void framingLiteral().then((text) => process.stdout.write(`${text}\n`));
}
