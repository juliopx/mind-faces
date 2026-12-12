import { memo, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { avatarGpu, type AvatarGpuPreference } from 'mind-faces/avatar';
import { DEFAULT_EXPRESSIONS, STATE_FACES } from 'mind-faces/catalogue';
import {
  AVATAR_SHAPES, FACE_STATES, PASTELS, charDuration, contrastReport, resolveGlyph,
  type AvatarPalette, type AvatarShapeId, type AvatarState,
} from 'mind-faces/core';
import { CUBE_STATES, type CubeState } from 'mind-faces/cube';
import { Face } from 'mind-faces/react';
import type { Messages } from './i18n.js';
import { useMessages } from './language.js';
import { useSpokenWord, wordsOf, type Mind, type MindFaceProps } from './mind.js';
import { PerfOverlay } from './perf.js';
import { SayForm } from './playground.js';
import watchSample from './samples/watch.c?raw';
import { Choices, Code, More, Rich, Switch, useMediaQuery, type Choice } from './ui.js';

/*
 * The library, explained down the scroll: every shape in every state at once, then how the face works,
 * one idea at a time. Each idea has a short text, the detail folded under it and a figure drawn by the
 * library itself with the page's own Mind, so what the text says can be seen and tried.
 */

/** The avatar a figure draws: the page's shape and colours. */
type Body = Pick<MindFaceProps, 'shape' | 'palette'>;
const bodyOf = ({ shape, palette }: MindFaceProps): Body => ({ shape, palette });
/** The state face each column shows: sueño asleep, noqueado on error, else the page's own. */
const faceOf = (state: CubeState, emotion: string): string =>
  (state === 'sleeping' ? 'sueño' : state === 'error' ? 'noqueado' : emotion);

// ── Every shape in every state ─────────────────────────────────────────────────────────────────

type MatrixLayout = 'rows' | 'pair' | 'columns';
interface MatrixProps { palette: AvatarPalette; emotion: string; live: boolean; t: Messages }

function MatrixFace({ shape, state, palette, emotion, live }: Omit<MatrixProps, 't'> & { shape: AvatarShapeId; state: CubeState }) {
  return (
    <Face
      emotion={faceOf(state, emotion)}
      shape={shape}
      palette={palette}
      cubeState={state}
      knocked={state === 'error'}
      size="lg"
      live={live}
    />
  );
}

/** A phone's grid: a state a column, and each shape's name over its row of faces. */
function ShapeRows({ shapes, t, ...faces }: MatrixProps & { shapes: readonly AvatarShapeId[] }) {
  return (
    <table className="matrix">
      <thead>
        <tr>{CUBE_STATES.map((state) => <th key={state} scope="col">{t.states[state]}</th>)}</tr>
      </thead>
      {shapes.map((shape) => (
        <tbody key={shape}>
          <tr><th className="matrix-shape" colSpan={CUBE_STATES.length} scope="rowgroup">{t.shapeNames[shape]}</th></tr>
          <tr>{CUBE_STATES.map((state) => <td key={state}><MatrixFace {...faces} shape={shape} state={state} /></td>)}</tr>
        </tbody>
      ))}
    </table>
  );
}

/** A wide screen's grid, on its side: a shape a column, a state a row. */
function ShapeColumns({ t, ...faces }: MatrixProps) {
  return (
    <table className="matrix matrix-wide">
      <thead>
        <tr><td />{AVATAR_SHAPES.map((shape) => <th key={shape} scope="col">{t.shapeNames[shape]}</th>)}</tr>
      </thead>
      <tbody>
        {CUBE_STATES.map((state) => (
          <tr key={state}>
            <th scope="row">{t.states[state]}</th>
            {AVATAR_SHAPES.map((shape) => <td key={shape}><MatrixFace {...faces} shape={shape} state={state} /></td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const HALF = Math.ceil(AVATAR_SHAPES.length / 2);

/** Every shape in every state, laid out for the screen: one list, two side by side, or the wide table. */
const Matrix = memo(function Matrix({ layout, ...faces }: MatrixProps & { layout: MatrixLayout }) {
  if (layout === 'columns') return <ShapeColumns {...faces} />;
  if (layout === 'rows') return <ShapeRows {...faces} shapes={AVATAR_SHAPES} />;
  return (
    <>
      <ShapeRows {...faces} shapes={AVATAR_SHAPES.slice(0, HALF)} />
      <ShapeRows {...faces} shapes={AVATAR_SHAPES.slice(HALF)} />
    </>
  );
});

/** From this width the grid lies on its side (demo.css switches its styles at the same width). */
const WIDE_QUERY = '(min-width: 1080px)';

export function Everything({ mind, compact, perf }: { mind: Mind; compact: boolean; perf: { open: boolean; bench: boolean } }) {
  const t = useMessages();
  const [live, setLive] = useState(false);
  const wide = useMediaQuery(WIDE_QUERY);
  const layout: MatrixLayout = wide ? 'columns' : compact ? 'rows' : 'pair';
  return (
    <section className="band" id="todas" aria-labelledby="todas-title">
      <header className="section-head">
        <h2 id="todas-title">{t.everything.title}</h2>
        <p className="lead">{t.everything.lead(AVATAR_SHAPES.length, CUBE_STATES.length, AVATAR_SHAPES.length * CUBE_STATES.length)}</p>
        <div className="section-tools">
          <Switch label={t.everything.animate} on={live} onChange={setLive} />
          <PerfOverlay open={perf.open} bench={perf.bench} drive={mind.drive} />
        </div>
      </header>
      <div className="matrix-scroll">
        <Matrix layout={layout} palette={mind.palette} emotion={mind.emotion} live={live} t={t} />
      </div>
    </section>
  );
}

// ── Figures ────────────────────────────────────────────────────────────────────────────────────

const StatesFigure = memo(function StatesFigure({ body, emotion, labels }: { body: Body; emotion: string; labels: Messages['states'] }) {
  return (
    <ul className="fig-row">
      {CUBE_STATES.map((state) => (
        <li key={state}>
          <Face {...body} emotion={faceOf(state, emotion)} cubeState={state} knocked={state === 'error'} size="lg" />
          <span>{labels[state]}</span>
        </li>
      ))}
    </ul>
  );
});

function MotionFigure({ mind }: { mind: Mind }) {
  const t = useMessages();
  const turn = () => mind.pick(FACE_STATES[(FACE_STATES.indexOf(mind.state) + 1) % (FACE_STATES.length - 1)]!);
  return (
    <div className="fig-live">
      <div className="fig-live-face"><Face {...mind.face} size="xl" live follow /></div>
      <div className="actions">
        <button type="button" className="chip" onClick={turn}>{t.how.motion.turn}</button>
        <button type="button" className="chip" aria-pressed={mind.state === 'thinking'} onClick={() => mind.pick(mind.state === 'thinking' ? 'idle' : 'thinking')}>
          {t.how.motion.think}
        </button>
      </div>
      <p className="fig-caption">{t.stateNow[mind.cubeState]}</p>
    </div>
  );
}

/** Px of rule per ms of sound: a vowel's rule is half as long again as a consonant's. */
const RULE_PX_PER_MS = 1 / 6;

function MouthFigure({ mind }: { mind: Mind }) {
  const t = useMessages();
  const spoken = useSpokenWord();
  return (
    <div className="fig-mouth">
      <p className="rhythm" aria-hidden="true">
        {wordsOf(mind.speech).map((word, index) => (
          <span key={index} className="rhythm-word" data-now={spoken === index ? '' : undefined}>
            {[...word].map((char, at) => (
              <span key={at} style={{ '--rule': `${charDuration(char) * RULE_PX_PER_MS}px` } as CSSProperties}>{char}</span>
            ))}
          </span>
        ))}
      </p>
      <p className="fig-caption">{t.how.mouth.rhythm(charDuration('a'), charDuration('m'), charDuration(','))}</p>
      <SayForm mind={mind} />
      <div className="actions">
        <button type="button" className="chip" aria-pressed={mind.picked === 'speaking'} onClick={() => mind.pick(mind.picked === 'speaking' ? 'idle' : 'speaking')}>
          {mind.picked === 'speaking' ? t.how.mouth.hush : t.how.mouth.talk}
        </button>
      </div>
    </div>
  );
}

const SAMPLE_EMOTIONS = ['alegria', 'curiosidad', 'ternura', 'tristeza', 'enfado', 'sorpresa'] as const;

const EmotionsFigure = memo(function EmotionsFigure({ body, pickEmotion, putOn }: { body: Body; pickEmotion: Mind['pickEmotion']; putOn: string }) {
  return (
    <ul className="fig-row">
      {SAMPLE_EMOTIONS.map((name) => (
        <li key={name}>
          <Face {...body} emotion={name} size="lg" />
          <button type="button" className="fig-link" onClick={() => pickEmotion(name)} title={putOn}>
            <span lang="es">{name}</span>
          </button>
          <span className="glyph" aria-hidden="true">{resolveGlyph(name)}</span>
        </li>
      ))}
    </ul>
  );
});

function TokensFigure({ mind }: { mind: Mind }) {
  const t = useMessages();
  const text = t.how.colours;
  const state: AvatarState = mind.cubeState;
  const tokens = mind.palette[state];
  const report = contrastReport(tokens);
  return (
    <div className="fig-tokens">
      <p className="fig-caption">{text.pickedFor(t.states[state])}</p>
      <div className="token-body"><span style={{ background: tokens.body }} /><b>{text.body}</b><code>{tokens.body}</code></div>
      <div className="token-themes">
        {(['dark', 'light'] as const).map((theme) => (
          <div key={theme} className="token-theme" style={{ background: tokens[theme].canvas, color: tokens[theme].accent }}>
            <b>{theme === 'dark' ? text.dark : text.light}</b>
            <span className="token-line">{text.accent} <code>{tokens[theme].accent}</code></span>
            <span className="token-line">{text.canvas} <code>{tokens[theme].canvas}</code></span>
            <span className="token-ratio">{report[theme].accentOnCanvas.toFixed(1)}:1</span>
            <span className="token-glows" aria-hidden="true">
              {tokens[theme].glow.map((glow, index) => <i key={index} style={{ background: glow.color, opacity: Math.min(1, glow.alpha + 0.35) }} />)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

type GpuKind = 'webgpu' | 'webgl2' | 'none' | 'choosing';
const GPU_STEPS: readonly Exclude<GpuKind, 'choosing'>[] = ['webgpu', 'webgl2', 'none'];
const GPU_PREFERENCES: readonly AvatarGpuPreference[] = ['auto', 'webgl2', 'none'];

/** The backend the page's faces draw on right now. */
function useGpuKind(preference: AvatarGpuPreference): GpuKind {
  const [kind, setKind] = useState<GpuKind>('choosing');
  useEffect(() => {
    let current = true;
    const read = () => {
      const backend = avatarGpu().backend;
      if (current) setKind(backend === undefined ? 'choosing' : backend?.kind ?? 'none');
    };
    read();
    void avatarGpu().ready().then(read, read);
    const unsubscribe = avatarGpu().subscribe(read);
    return () => { current = false; unsubscribe(); };
  }, [preference]);
  return kind;
}

function GpuFigure({ mind }: { mind: Mind }) {
  const text = useMessages().how.gpu;
  const kind = useGpuKind(mind.gpu);
  const names: Readonly<Record<(typeof GPU_STEPS)[number], string>> = { webgpu: 'WebGPU', webgl2: 'WebGL2', none: text.noGpu };
  const choices: readonly Choice<AvatarGpuPreference>[] = GPU_PREFERENCES.map((value) => ({ value, label: text.choices[value] }));
  return (
    <div className="fig-gpu">
      <ol className="chain">
        {GPU_STEPS.map((step) => (
          <li key={step} aria-current={kind === step ? 'step' : undefined}>
            <b>{names[step]}</b>
            <span>{text.steps[step]}</span>
            {kind === step ? <em>{text.current}</em> : null}
          </li>
        ))}
      </ol>
      <Choices legend={text.legend} name="gpu" hideLegend={false} options={choices} value={mind.gpu} onChange={mind.setGpu} />
    </div>
  );
}

// ── How it works ───────────────────────────────────────────────────────────────────────────────

/** One idea: its title, a short lead, the detail folded under it (each a dictionary text) and its figure. */
function Idea({ title, lead, more, slots, children }: {
  title: string; lead: string; more: readonly string[]; slots?: Readonly<Record<string, ReactNode>>; children: ReactNode;
}) {
  return (
    <article className="idea">
      <div className="idea-copy">
        <h3>{title}</h3>
        <p className="lead"><Rich text={lead} slots={slots} /></p>
        <More>{more.map((paragraph, index) => <p key={index}><Rich text={paragraph} /></p>)}</More>
      </div>
      <div className="idea-figure">{children}</div>
    </article>
  );
}

export function HowItWorks({ mind }: { mind: Mind }) {
  const t = useMessages();
  const how = t.how;
  const body = bodyOf(mind.face);
  const families = new Set(DEFAULT_EXPRESSIONS.map((entry) => entry.family)).size;
  const colourMore = how.colours.more.map((paragraph) => (typeof paragraph === 'function' ? paragraph(PASTELS.length) : paragraph));
  return (
    <section className="band" id="como" aria-labelledby="como-title">
      <header className="section-head">
        <h2 id="como-title">{how.title}</h2>
        <p className="lead">{how.lead}</p>
      </header>

      <Idea title={how.states.title} lead={how.states.lead} more={how.states.more}>
        <StatesFigure body={body} emotion={mind.emotion} labels={t.states} />
      </Idea>

      <Idea title={how.motion.title} lead={how.motion.lead} more={how.motion.more}>
        <MotionFigure mind={mind} />
      </Idea>

      <Idea title={how.mouth.title} lead={how.mouth.lead} more={how.mouth.more}>
        <MouthFigure mind={mind} />
      </Idea>

      <Idea
        title={how.emotions.title(DEFAULT_EXPRESSIONS.length)}
        lead={how.emotions.lead(families)}
        more={how.emotions.more}
        slots={{ glyph: <span className="glyph">{STATE_FACES.calma}</span> }}
      >
        <EmotionsFigure body={body} pickEmotion={mind.pickEmotion} putOn={how.emotions.putOn} />
      </Idea>

      <Idea title={how.colours.title} lead={how.colours.lead} more={colourMore}>
        <TokensFigure mind={mind} />
      </Idea>

      <Idea title={how.gpu.title} lead={how.gpu.lead} more={how.gpu.more}>
        <GpuFigure mind={mind} />
      </Idea>

      <Idea title={how.watch.title} lead={how.watch.lead} more={how.watch.more}>
        <Code code={watchSample} language="c" title="watch.c" />
      </Idea>
    </section>
  );
}

// ── The pieces ─────────────────────────────────────────────────────────────────────────────────

/** Each entry of the library and its key in the dictionary. */
const PIECES: readonly (readonly [name: string, key: Exclude<keyof Messages['pieces'], 'title' | 'lead'>])[] = [
  ['mind-faces/catalogue', 'catalogue'],
  ['mind-faces/core', 'core'],
  ['mind-faces/cube', 'cube'],
  ['mind-faces/avatar', 'avatar'],
  ['mind-faces/react', 'react'],
  ['mind-faces/face.css', 'css'],
  ['c/ · mind_cubo', 'c'],
];

export function Pieces() {
  const text = useMessages().pieces;
  return (
    <section className="band" id="piezas" aria-labelledby="piezas-title">
      <header className="section-head">
        <h2 id="piezas-title">{text.title}</h2>
        <p className="lead">{text.lead}</p>
      </header>
      <dl className="pieces">
        {PIECES.map(([name, key]) => {
          const { what, needs } = text[key];
          return (
            <div key={name}>
              <dt><code>{name}</code></dt>
              <dd>{typeof what === 'function' ? what(AVATAR_SHAPES.length) : what}<small>{needs}</small></dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
