import { AvatarView as LeanAvatarView, type AvatarViewOptions } from './avatarViewLean.js';
import { avatarAccessoryMeshes } from './accessoryMeshes.js';
import { avatarMeshes } from './meshes.js';

/*
 * `mind-faces/avatar`'s AvatarView: the renderer of avatarViewLean.ts with the page's loader of every
 * shape's mesh (meshes.ts, `avatarMeshes()`) and of every body accessory (accessoryMeshes.ts,
 * `avatarAccessoryMeshes()`) when the options give none (null: no body accessory drawn). Each mesh still loads only
 * when a face draws its shape, but a bundler emits all 14 (and a single-file build inlines them):
 * `mind-faces/avatar/lean` is the renderer without them.
 */

export * from './avatarViewLean.js';

export class AvatarView extends LeanAvatarView {
  constructor(root: HTMLElement, options: AvatarViewOptions) {
    super(root, {
      ...options,
      env: { ...options.env, meshes: options.env?.meshes ?? avatarMeshes(), accessories: options.env?.accessories === undefined ? avatarAccessoryMeshes() : options.env.accessories },
    });
  }
}
