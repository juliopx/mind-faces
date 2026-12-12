import { StrictMode, useEffect, useRef, useState, type RefObject } from 'react';
import { createRoot } from 'react-dom/client';
import { DEFAULT_EXPRESSIONS } from 'mind-faces/catalogue';
import { AVATAR_SHAPES } from 'mind-faces/core';
import 'mind-faces/face.css';
import './demo.css';
import './glow.css';
import { Everything, HowItWorks, Pieces } from './explain.js';
import { startGlow } from './glow.js';
import { MESSAGES, type Messages } from './i18n.js';
import { LanguageSwitch, MessagesProvider, useLanguage } from './language.js';
import { PARAMS, useMind } from './mind.js';
import { Playground } from './playground.js';
import { COMPACT_QUERY, Stage } from './stage.js';
import { useMediaQuery } from './ui.js';
import { Usage } from './usage.js';

/*
 * The page of mind-faces: what the library is, how it works and how to use it, around a live demo of
 * everything it draws. The page is a host like any other: it names the library only by its public
 * entries. Its Mind lives in mind.ts, its colours come from the avatar's palette (theme.ts), its texts
 * from the dictionary of its language (i18n.ts, English or Spanish), and its two layouts (a phone's and
 * a desktop's) share every part.
 */

/** The page's sections, for the menu (the ids are the page's anchors). */
const SECTIONS: readonly { id: string; label: keyof Messages['nav'] }[] = [
  { id: 'demo', label: 'demo' },
  { id: 'como', label: 'how' },
  { id: 'piezas', label: 'pieces' },
  { id: 'uso', label: 'use' },
];
const PERF = { open: PARAMS.has('bench') || PARAMS.has('perf'), bench: PARAMS.has('bench') };

/** The section on screen, for the menu: the last one whose top has passed the upper third. */
function useCurrentSection(): string | null {
  const [current, setCurrent] = useState<string | null>(null);
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      const line = window.innerHeight / 3;
      let found: string | null = null;
      for (const { id } of SECTIONS) {
        const top = document.getElementById(id)?.getBoundingClientRect().top;
        if (top !== undefined && top <= line) found = id;
      }
      setCurrent(found);
    };
    const schedule = () => { if (frame === 0) frame = requestAnimationFrame(read); };
    read();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', schedule); window.removeEventListener('resize', schedule); };
  }, []);
  return current;
}

/** The phone's menu: a sheet under the bar, closed by a pick, Escape or a touch outside it. */
function useMenu(): { open: boolean; toggle(): void; close(): void; bar: RefObject<HTMLElement | null> } {
  const [open, setOpen] = useState(false);
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !bar.current?.contains(event.target)) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('pointerdown', onPointer); };
  }, [open]);
  return { open, toggle: () => setOpen((was) => !was), close: () => setOpen(false), bar };
}

function Page() {
  const [language, setLanguage] = useLanguage();
  const t = MESSAGES[language];
  const mind = useMind(language);
  const compact = useMediaQuery(COMPACT_QUERY);
  const current = useCurrentSection();
  const light = mind.theme === 'light';
  const menu = useMenu();
  return (
    <MessagesProvider value={t}>
      <a className="skip" href="#demo">{t.header.skip}</a>
      <header className="top" ref={menu.bar}>
        <a className="wordmark" href="#inicio">mind-faces</a>
        <button type="button" className="menu-toggle" aria-expanded={menu.open} aria-controls="menu" onClick={menu.toggle}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d={menu.open ? 'M3.5 3.5l9 9M12.5 3.5l-9 9' : 'M2 5.5h12M2 10.5h12'} /></svg>
          {t.header.menu}
        </button>
        <nav className="menu" id="menu" aria-label={t.header.sections} data-open={menu.open ? '' : undefined} onClick={menu.close}>
          {SECTIONS.map(({ id, label }) => (
            <a key={id} href={`#${id}`} aria-current={current === id ? 'true' : undefined}>{t.nav[label]}</a>
          ))}
        </nav>
        <LanguageSwitch language={language} onChange={setLanguage} />
        <button
          type="button"
          className="theme"
          role="switch"
          aria-checked={light}
          aria-label={t.header.lightTheme}
          title={light ? t.header.toDark : t.header.toLight}
          onClick={() => mind.setTheme(light ? 'dark' : 'light')}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.25" /><path d="M10 2.75a7.25 7.25 0 0 1 0 14.5z" /></svg>
        </button>
      </header>

      <main>
        <div className="play" id="inicio">
          <div className="stage-col"><Stage mind={mind} /></div>
          <div className="play-col">
            <section className="hero" aria-labelledby="hero-title">
              <p className="kicker">{t.hero.kicker}</p>
              <h1 id="hero-title">{t.hero.title}</h1>
              <p className="lead">{t.hero.lead(DEFAULT_EXPRESSIONS.length)}</p>
              <p className="doors">
                <a className="door" href="#demo">{t.hero.tryIt}</a>
                <a className="door quiet" href="#uso">{t.hero.useIt}</a>
              </p>
              <ul className="facts">
                <li>{t.hero.bodies(AVATAR_SHAPES.length)}</li>
                <li>{t.hero.backends}</li>
                <li>{t.hero.watch}</li>
                <li>Apache 2.0</li>
              </ul>
            </section>
            <Playground mind={mind} compact={compact} />
          </div>
        </div>
        <Everything mind={mind} compact={compact} perf={PERF} />
        <HowItWorks mind={mind} />
        <Pieces />
        <Usage />
      </main>

      <footer className="foot">
        <p>
          <b>mind-faces</b> · {t.footer.createdBy} Julio Manuel López Tercero ·{' '}
          <a href="https://artificialmind.chat" rel="noreferrer">artificialmind.chat</a>
        </p>
        <p>{t.footer.licence}</p>
      </footer>
    </MessagesProvider>
  );
}

startGlow();
createRoot(document.getElementById('root')!).render(<StrictMode><Page /></StrictMode>);
