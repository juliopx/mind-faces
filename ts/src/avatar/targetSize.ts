/*
 * One render target per backend, sized to the largest live face (docs/design.md):
 * every face draws into the target's corner (viewport and scissor), so the target's bytes are the
 * largest face's alone, whatever the number of faces and sizes. A face that resizes, or the largest
 * face going away, refits the target: it grows and it shrinks. Sizes round up to TARGET_STEP_PX so a
 * face being resized by a window drag reallocates once per step, not every frame; a 900 px face takes
 * 912 × 912 (7.9 MiB at 10 bytes a pixel, within the plan's 8 MB).
 */

/** Target sizes are multiples of this (device px). */
export const TARGET_STEP_PX = 16;

export interface TargetSize {
  readonly width: number;
  readonly height: number;
}

const step = (px: number): number => Math.ceil(Math.max(0, px) / TARGET_STEP_PX) * TARGET_STEP_PX;

/** The sizes of a backend's live faces (one entry per surface, its last frame's size). */
export class LiveSizes {
  private readonly sizes = new Map<object, TargetSize>();

  /** A surface drew at this size (device px). */
  set(owner: object, width: number, height: number): void {
    this.sizes.set(owner, { width, height });
  }

  /** A surface went away. */
  delete(owner: object): void {
    this.sizes.delete(owner);
  }

  /** The target every live face fits in: the largest width and height, rounded up to the step;
   *  0 × 0 with no live face (no target at all). */
  get target(): TargetSize {
    let width = 0, height = 0;
    for (const size of this.sizes.values()) {
      width = Math.max(width, size.width);
      height = Math.max(height, size.height);
    }
    return { width: step(width), height: step(height) };
  }
}
