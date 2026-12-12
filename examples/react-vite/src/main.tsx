import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { derivePalette, FACE_STATES, type FaceState } from 'mind-faces/core';
import { notifyFaceState } from 'mind-faces/cube';
import { Face } from 'mind-faces/react';
import 'mind-faces/face.css';
import './page.css';

// One colour for idle; the rest of the palette comes from it.
const palette = derivePalette({ idle: '#69cea9' });

function App() {
  const [state, setState] = useState<FaceState>('idle');
  const show = (next: FaceState) => {
    // The page owns its state: html[data-state], then tell the library.
    document.documentElement.dataset.state = next;
    notifyFaceState();
    setState(next);
  };
  return (
    <main>
      <Face emotion="alegria" shape="nube" palette={palette} size="xl" live cubeState={state} />
      <nav>
        {FACE_STATES.map((name) => (
          <button key={name} type="button" aria-pressed={name === state} onClick={() => show(name)}>{name}</button>
        ))}
      </nav>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
