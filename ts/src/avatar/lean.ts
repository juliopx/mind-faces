/**
 * `mind-faces/avatar/lean`: `mind-faces/avatar` without the table of the 14 shapes' meshes. Its
 * `AvatarView` needs `env.meshes`, and its `createAvatarMeshLoader` the shapes it may load, each with
 * the import of its mesh (`mind-faces/avatar/meshes/<id>`), so a page's bundle holds only the meshes
 * it names. Everything else is `mind-faces/avatar`'s, the same objects.
 */
export * from './avatarGpu.js';
export * from './avatarShading.js';
export * from './avatarViewLean.js';
export * from './meshCodec.js';
export * from './meshLoader.js';
export * from './shapes.js';
export * from './silhouettes.js';
