import { AvatarView, createAvatarMeshLoader } from 'mind-faces/avatar/lean';
import { resolveGlyph } from 'mind-faces/core';
import { faceLoop } from 'mind-faces/cube';
import 'mind-faces/face.css';

// The lean entry: only the cube's mesh is in the build, as a chunk fetched when the face first draws.
const meshes = createAvatarMeshLoader({
  cubo: () => import('mind-faces/avatar/meshes/cubo'),
});

const box = document.getElementById('face')!;
const view = new AvatarView(box, {
  shape: 'cubo',
  state: 'idle',
  glyph: resolveGlyph('curiosidad'),
  size: 'xl',
  env: { meshes },
});

// The shared loop moves every face on the page: blinks, breathing, glances.
const rig = faceLoop().register(
  { face: box, head: box, renderer: view },
  { size: 'xl', layout: 'parts', knocked: false },
);

// Every three seconds, another state: the cube rolls to its colour (and its face, for some).
const states = ['idle', 'listening', 'thinking', 'speaking'] as const;
let next = 0;
const timer = setInterval(() => {
  next = (next + 1) % states.length;
  const state = states[next]!;
  document.documentElement.dataset.state = state;
  view.setTarget(state, resolveGlyph(state === 'thinking' ? 'curiosidad' : 'alegria'));
}, 3000);

// What a page does when the face goes away.
window.addEventListener('pagehide', () => {
  clearInterval(timer);
  rig.unregister();
  view.dispose();
});
