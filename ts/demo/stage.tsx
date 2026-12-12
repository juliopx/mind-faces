import { useEffect, useRef, type RefObject } from 'react';
import { Face } from 'mind-faces/react';
import { useMessages } from './language.js';
import type { Mind } from './mind.js';

/*
 * The stage: the page's one big face, which stays in view while the controls change it. On a desktop it
 * is a column of its own beside the page's first half. On a phone it starts as the hero and shrinks, as
 * the page scrolls, into a small stage pinned over the controls: the face keeps its layout size and is
 * only scaled, so the renderer never re-measures and the canvas stays sharp.
 */

/** The phone layout (demo.css uses the same width). */
export const COMPACT_QUERY = '(max-width: 819px)';

/** Writes the stage's scale for the scroll position (phone only): 1 at the top, the small stage past the hero. */
function useStageShrink(stage: RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    const element = stage.current;
    const face = element?.querySelector<HTMLElement>('.stage-face');
    if (!element || !face) return undefined;
    const compact = window.matchMedia(COMPACT_QUERY);
    let frame = 0;
    const update = () => {
      frame = 0;
      if (!compact.matches) {
        element.style.removeProperty('--stage-scale');
        element.style.removeProperty('--stage-face-now');
        return;
      }
      const hero = face.offsetWidth;
      const mini = Number.parseFloat(getComputedStyle(element).getPropertyValue('--face-mini')) || hero;
      const travel = Math.max(1, hero - mini);
      const progress = Math.min(1, Math.max(0, window.scrollY / travel));
      const scale = 1 - progress * (1 - mini / hero);
      element.style.setProperty('--stage-scale', scale.toFixed(4));
      element.style.setProperty('--stage-face-now', `${(hero * scale).toFixed(1)}px`);
    };
    const schedule = () => { if (frame === 0) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    compact.addEventListener('change', schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      compact.removeEventListener('change', schedule);
    };
  }, [stage]);
}

export function Stage({ mind }: { mind: Mind }) {
  const t = useMessages();
  const stage = useRef<HTMLDivElement>(null);
  useStageShrink(stage);
  return (
    <div className="stage" ref={stage}>
      <div className="stage-face"><Face {...mind.face} size="xl" live follow /></div>
      <div className="stage-bar">
        <p className="stage-status">
          <span className="stage-dot" aria-hidden="true" />
          <span>{t.stateNow[mind.cubeState]}</span>
          <span className="stage-emotion" lang="es">{mind.emotion}</span>
        </p>
        <button
          type="button"
          className="chip chip-demo"
          aria-pressed={mind.conversation}
          title={mind.conversation ? t.stage.playing : t.stage.paused}
          onClick={() => mind.setConversation(!mind.conversation)}
        >
          <svg viewBox="0 0 12 12" aria-hidden="true">
            {mind.conversation
              ? <path d="M2.5 1.5h2.4v9H2.5zM7.1 1.5h2.4v9H7.1z" />
              : <path d="M3 1.2 10.2 6 3 10.8z" />}
          </svg>
          {t.stage.demoMode}
        </button>
      </div>
    </div>
  );
}
