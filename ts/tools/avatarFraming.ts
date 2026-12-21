import { AVATAR_SHAPES, type AvatarShapeId } from '../src/core/avatarShapes.js';
import { AVATAR_ACCESSORIES, accessorySlot, type AvatarAccessoryId } from '../src/core/avatarAccessories.js';
import { FRAMING_HAT_TOP, FRAMING_REACH, FRAMING_REFERENCE, HEAD_ACCESSORIES, type AvatarView } from '../src/core/avatarFraming.js';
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

const NECK_ACCESSORIES = AVATAR_ACCESSORIES.filter((id) => accessorySlot(id) === 'neck');

/** Each shape's framing, unrounded: bare, and with each head accessory. */
export async function deriveAvatarFraming(): Promise<Record<AvatarShapeId, { zoom: number; head: Partial<Record<AvatarAccessoryId, AvatarView>> }>> {
  const reference = outlineArea(AVATAR_SILHOUETTES[FRAMING_REFERENCE]);
  const out = {} as Record<AvatarShapeId, { zoom: number; head: Partial<Record<AvatarAccessoryId, AvatarView>> }>;
  for (const id of AVATAR_SHAPES) {
    const reach = await meshReach(id);
    const zoom = Math.min(Math.sqrt(reference / outlineArea(AVATAR_SILHOUETTES[id])), FRAMING_REACH / reach);
    const worn = ACCESSORY_SILHOUETTES[id] as Readonly<Record<string, readonly string[]>>;
    // The lowest the body can reach (a turn: the mesh's reach), or the lowest a neck accessory hangs at rest.
    const low = Math.max(reach, bottom([AVATAR_SILHOUETTES[id]]), ...NECK_ACCESSORIES.map((n) => bottom(worn[n]!)));
    const head: Partial<Record<AvatarAccessoryId, AvatarView>> = {};
    for (const h of HEAD_ACCESSORIES) {
      const high = top(worn[h]!);
      const z = Math.min(zoom, (FRAMING_REACH - FRAMING_HAT_TOP) / (low - high));
      head[h] = { zoom: z, drop: Math.max(0, FRAMING_HAT_TOP - high * z) };
    }
    out[id] = { zoom, head };
  }
  return out;
}

const r3 = (n: number): string => (Math.round(n * 1000) / 1000).toString();
const r2 = (n: number): string => (Math.round(n * 100) / 100).toString();

/** The table as `AVATAR_FRAMING`'s literal. */
export async function framingLiteral(): Promise<string> {
  const derived = await deriveAvatarFraming();
  const rows = AVATAR_SHAPES.map((id) => {
    const { zoom, head } = derived[id];
    const hats = HEAD_ACCESSORIES.filter((h) => head[h]).map((h) => `${h}: [${r3(head[h]!.zoom)}, ${r2(head[h]!.drop)}]`).join(', ');
    return `  ${id}: { zoom: ${r3(zoom)}, head: { ${hats} } },`;
  });
  return `{\n${rows.join('\n')}\n}`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  void framingLiteral().then((text) => process.stdout.write(`${text}\n`));
}
