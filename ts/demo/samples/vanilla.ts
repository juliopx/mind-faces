import { AvatarView } from 'mind-faces/avatar';
import { derivePalette, resolveGlyph } from 'mind-faces/core';
import { faceLoop } from 'mind-faces/cube';
import 'mind-faces/face.css';

// `box` is a <span class="face face-lg">. Returns how to remove the face.
export function mount(box: HTMLElement): () => void {
  const view = new AvatarView(box, {
    shape: 'gota',
    state: 'idle',
    glyph: resolveGlyph('curiosidad'),
    size: 'lg',
    palette: derivePalette({ idle: '#f59d8a' }),
  });
  // The shared loop moves it: blinks, breathing, glances.
  const rig = faceLoop().register(
    { face: box, head: box, renderer: view },
    { size: 'lg', layout: 'parts', knocked: false },
  );
  return () => { rig.unregister(); view.dispose(); };
}
