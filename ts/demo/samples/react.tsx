import { derivePalette } from 'mind-faces/core';
import { Face } from 'mind-faces/react';
import 'mind-faces/face.css';

// One colour for idle; the rest of the palette comes from it.
const palette = derivePalette({ idle: '#69cea9' });

export function Hello() {
  return <Face emotion="alegria" shape="nube" palette={palette} size="lg" live />;
}
