/**
 * `mind-faces/avatar/lean`: `mind-faces/avatar` without the table of the 14 shapes' meshes. Its
 * `AvatarView` needs `env.meshes`, and its `createAvatarMeshLoader` the shapes it may load, each with
 * the import of its mesh (`mind-faces/avatar/meshes/<id>`), so a page's bundle holds only the meshes
 * it names. The same for the body accessories: `env.accessories` from `createAccessoryMeshLoader` with
 * the imports of those it draws (`mind-faces/avatar/accessories/<id>`); without it, none is drawn.
 * Everything else is `mind-faces/avatar`'s, the same objects.
 */
export * from './accessoryCodec.js';
export * from './accessoryDraw.js';
export * from './accessoryLoader.js';
export * from './accessoryWear.js';
export * from './avatarGpu.js';
export * from './avatarShading.js';
export * from './avatarViewLean.js';
export * from './meshCodec.js';
export * from './meshLoader.js';
export * from './shapes.js';
export * from './silhouettes.js';
