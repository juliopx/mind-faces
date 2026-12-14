import {
  memo, useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode, type RefObject,
} from 'react';
import { AVATAR_SILHOUETTES, MAX_SHUTTER_MS } from 'mind-faces/avatar';
import { DEFAULT_EXPRESSIONS, type ExpressionEntry } from 'mind-faces/catalogue';
import {
  AVATAR_SHAPES, AVATAR_STATES, DEFAULT_PICKS, PASTELS, PICKED_STATES, contrastReport, passesAA,
  pickWarnings,
  type AvatarShapeId, type AvatarState, type FaceSize, type PickedState,
} from 'mind-faces/core';
import type { AvatarAccessoryId } from 'mind-faces/core';
import { Face } from 'mind-faces/react';
import type { Messages } from './i18n.js';
import { useMessages } from './language.js';
import type { FaceSlot, Mind } from './mind.js';
import { Choices, Switch, type Choice } from './ui.js';

/*
 * The playground's controls: everything a host can ask of the face, in five calm groups. On a desktop
 * they stack beside the stage; on a phone one shows at a time, picked from a bar under the thumb, so
 * the face stays in view.
 */

const isPicked = (state: AvatarState): state is PickedState => (PICKED_STATES as readonly string[]).includes(state);

// ── Panels and the phone's tabs ────────────────────────────────────────────────────────────────

/** The groups, by their ids (the panels' and tabs' DOM ids); their names are the dictionary's. */
const TABS = ['estado', 'forma', 'color', 'expresion', 'tamano'] as const satisfies readonly (keyof Messages['playground']['tabs'])[];
type TabId = (typeof TABS)[number];

function Panel({ id, title, hint, compact, active, children }: {
  id: TabId; title: string; hint: ReactNode; compact: boolean; active: boolean; children: ReactNode;
}) {
  return (
    <section
      className="panel"
      id={`panel-${id}`}
      role={compact ? 'tabpanel' : undefined}
      aria-labelledby={compact ? `tab-${id}` : `panel-${id}-title`}
      hidden={compact && !active}
    >
      <header className="panel-head">
        <h3 id={`panel-${id}-title`}>{title}</h3>
        <p>{hint}</p>
      </header>
      {children}
    </section>
  );
}

function TabBar({ tab, shown, onPick }: { tab: TabId; shown: boolean; onPick(tab: TabId): void }) {
  const t = useMessages();
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const at = TABS.indexOf(tab);
    const next = TABS[(at + step + TABS.length) % TABS.length]!;
    onPick(next);
    document.getElementById(`tab-${next}`)?.focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label={t.playground.tabsLabel} data-shown={shown ? '' : undefined} onKeyDown={onKey}>
      {TABS.map((id) => (
        <button
          key={id}
          type="button"
          className="tab"
          role="tab"
          id={`tab-${id}`}
          aria-selected={tab === id}
          aria-controls={`panel-${id}`}
          tabIndex={tab === id ? 0 : -1}
          onClick={() => onPick(id)}
        >
          {t.playground.tabs[id]}
        </button>
      ))}
    </div>
  );
}

// ── State and voice ────────────────────────────────────────────────────────────────────────────

/** What the voice says: any phrase, said word by word until it is told to stop. */
export function SayForm({ mind }: { mind: Mind }) {
  const t = useMessages();
  const [text, setText] = useState(mind.typedSpeech ?? '');
  const field = useId();
  const submit = (event: FormEvent) => { event.preventDefault(); mind.say(text); };
  return (
    <form className="say" onSubmit={submit}>
      <label htmlFor={field}>{t.playground.sayLabel}</label>
      <div className="say-row">
        <input
          id={field}
          type="text"
          value={text}
          maxLength={160}
          placeholder={t.speech}
          autoComplete="off"
          enterKeyHint="send"
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit" className="chip">{t.playground.say}</button>
      </div>
    </form>
  );
}

/** The motion blur, to judge live: how long each frame of a turn is exposed (0: no blur), and a turn
 *  with the spin to watch it on. */
function BlurControl({ mind }: { mind: Mind }) {
  const t = useMessages();
  const text = t.playground;
  const field = useId();
  const value = text.blurValue(Math.round(mind.shutterMs));
  return (
    <div className="blur">
      <label htmlFor={field}>{text.blurLabel}</label>
      <div className="blur-row">
        <input
          id={field}
          type="range"
          min={0}
          max={MAX_SHUTTER_MS}
          step={1}
          value={Math.round(mind.shutterMs)}
          aria-valuetext={value}
          onChange={(event) => mind.setShutterMs(Number(event.target.value))}
        />
        <output htmlFor={field}>{value}</output>
      </div>
      <div className="actions">
        <button type="button" className="chip" aria-pressed={mind.picked === 'thinking'} onClick={mind.turnAndSpin}>{text.turnAndSpin}</button>
      </div>
    </div>
  );
}

function StatePanel({ mind }: { mind: Mind }) {
  const t = useMessages();
  const options = useMemo<readonly Choice<AvatarState>[]>(
    () => AVATAR_STATES.map((value) => ({ value, label: t.states[value] })), [t]);
  return (
    <>
      <Choices legend={t.playground.stateLegend} name="estado" options={options} value={mind.picked} onChange={mind.pick} />
      {/* The phrase belongs to speaking alone; its place is kept, so the groups below hold still. */}
      <div className="say-slot" inert={mind.picked !== 'speaking'}><SayForm mind={mind} /></div>
      <BlurControl mind={mind} />
    </>
  );
}

// ── Shape ──────────────────────────────────────────────────────────────────────────────────────

const shapeChoices = (names: Messages['shapeNames']): readonly Choice<AvatarShapeId>[] => AVATAR_SHAPES.map((id) => ({
    value: id,
    label: (
      <>
        <svg viewBox="-50 -50 100 100" aria-hidden="true"><path d={AVATAR_SILHOUETTES[id]} /></svg>
        <span>{names[id]}</span>
      </>
    ),
}));

/** What each slot offers: nothing, or one of its accessories. */
const SLOT_ACCESSORIES = {
  head: ['copa', 'gorro', 'boina', 'corona', 'lazo', 'brote'],
  eyes: ['gafas', 'gafasdesol', 'monoculo'],
  face: ['manillar', 'morsa', 'bigotito'],
  neck: ['pajarita', 'bufanda'],
} as const satisfies Readonly<Record<FaceSlot, readonly AvatarAccessoryId[]>>;
const NONE = 'none';

function AccessoryChoices({ slot, accessories, setAccessory }: { slot: FaceSlot } & Pick<Mind, 'accessories' | 'setAccessory'>) {
  const t = useMessages();
  const options = useMemo<readonly Choice<AvatarAccessoryId | typeof NONE>[]>(() => [
    { value: NONE, label: t.playground.noAccessory },
    ...SLOT_ACCESSORIES[slot].map((id) => ({ value: id, label: t.accessoryNames[id] })),
  ], [t, slot]);
  const worn = accessories[slot]?.id;
  return (
    <Choices
      legend={t.playground.slotLegends[slot]}
      hideLegend={false}
      name={`accesorio-${slot}`}
      options={options}
      value={worn ?? NONE}
      onChange={(value) => { setAccessory(slot, value === NONE ? null : value); }}
    />
  );
}

const ShapePanel = memo(function ShapePanel(
  { shape, setShape, rollAvatar, accessories, setAccessory, setAccessoryTint }:
  Pick<Mind, 'shape' | 'setShape' | 'rollAvatar' | 'accessories' | 'setAccessory' | 'setAccessoryTint'>,
) {
  const t = useMessages();
  const options = useMemo(() => shapeChoices(t.shapeNames), [t]);
  return (
    <>
      <Choices legend={t.playground.shapeLegend} name="forma" className="tiles" itemClass="tile" options={options} value={shape} onChange={setShape} />
      {(['head', 'eyes', 'face', 'neck'] as const).map((slot) => (
        <AccessoryChoices key={slot} slot={slot} accessories={accessories} setAccessory={setAccessory} />
      ))}
      <Switch label={t.playground.tint} hint={t.playground.tintHint} on={accessories.tint === true} onChange={setAccessoryTint} />
      <div className="actions">
        <button type="button" className="chip" onClick={rollAvatar}>{t.playground.randomEntity}</button>
      </div>
    </>
  );
});

// ── Colour ─────────────────────────────────────────────────────────────────────────────────────

const pastelChoices = (name: Messages['playground']['pastel']): readonly Choice<string>[] => PASTELS.map((hex, index) => ({
  value: hex,
  name: name(index + 1, PASTELS.length, hex),
  label: <span className="swatch-colour" style={{ background: hex }} />,
}));

function ColourPanel({ mind }: { mind: Mind }) {
  const t = useMessages();
  const text = t.playground;
  const { picks, palette, scheme, theme } = mind;
  const pastels = useMemo(() => pastelChoices(text.pastel), [text]);
  const derivedNote: Readonly<Partial<Record<AvatarState, string>>> = { sleeping: text.fromIdle, error: text.alwaysRed };
  const isDefault = PICKED_STATES.every((state) => picks[state] === DEFAULT_PICKS[state]) && picks.error === DEFAULT_PICKS.error;
  const allPass = useMemo(() => AVATAR_STATES.every((state) => passesAA(contrastReport(palette[state]))), [palette]);
  return (
    <>
      <Choices
        legend={text.colourLegend(PASTELS.length)}
        name="pastel"
        className="swatches"
        itemClass="swatch"
        options={pastels}
        value={PASTELS.includes(picks.idle) ? picks.idle : null}
        onChange={(hex) => mind.pickColour('idle', hex)}
      />
      <div className="actions">
        <button type="button" className="chip" onClick={mind.harmoniseNext}>
          {text.harmonise}{scheme ? <span className="chip-note">{t.schemes[scheme]}</span> : null}
        </button>
        <button type="button" className="chip" onClick={mind.rollAvatar}>{text.newEntity}</button>
        <button type="button" className="chip" onClick={mind.resetColours} disabled={isDefault}>{text.backToMind}</button>
      </div>
      <ul className="derived" aria-label={text.derivedLabel}>
        {AVATAR_STATES.map((state) => {
          const tokens = palette[state];
          const ratio = contrastReport(tokens)[theme].accentOnCanvas;
          const faint = isPicked(state) && pickWarnings(tokens.body, picks.error).faint;
          return (
            <li key={state}>
              {isPicked(state) ? (
                <label className="derived-pick" title={text.pickTitle}>
                  <input
                    type="color"
                    value={tokens.body}
                    aria-label={text.colourOf(t.states[state])}
                    onChange={(event) => mind.pickColour(state, event.target.value)}
                  />
                </label>
              ) : <span className="derived-pick derived-fixed" style={{ background: tokens.body }} aria-hidden="true" />}
              <button type="button" className="derived-state" aria-pressed={mind.cubeState === state} onClick={() => mind.pick(state)}>
                {t.states[state]}
              </button>
              <span className="derived-note">{faint ? text.faint : derivedNote[state] ?? tokens.body}</span>
              <span
                className="derived-accent"
                style={{ background: tokens[theme].canvas, color: tokens[theme].accent }}
                title={text.accentTitle}
              >
                Aa <span>{ratio.toFixed(1)}:1</span>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="note">
        {allPass ? text.allPass : text.someFail}
      </p>
    </>
  );
}

// ── Expressions ────────────────────────────────────────────────────────────────────────────────

/** The catalogue by family (its families are named in Spanish, as the library's data); `null`: none. */
const FAMILIES: readonly (readonly [family: string | null, entries: readonly ExpressionEntry[]])[] = (() => {
  const byFamily = new Map<string | null, ExpressionEntry[]>();
  for (const entry of DEFAULT_EXPRESSIONS) {
    const family = entry.family ?? null;
    byFamily.set(family, [...(byFamily.get(family) ?? []), entry]);
  }
  return [...byFamily];
})();

const ExpressionPanel = memo(function ExpressionPanel({ shown, pickEmotion }: Pick<Mind, 'shown' | 'pickEmotion'>) {
  const t = useMessages();
  return (
    <div className="catalogue">
      <button type="button" className="chip" aria-pressed={shown === null} onClick={() => pickEmotion(null)}>{t.playground.stateFace}</button>
      {FAMILIES.map(([family, entries]) => (
        <section key={family ?? ''} className="family" aria-label={family ?? t.playground.otherFamily} lang={family ? 'es' : undefined}>
          <h4>{family ?? t.playground.otherFamily}</h4>
          <div className="chips">
            {entries.map((entry) => (
              <button
                key={`${entry.name}-${entry.glyph}`}
                type="button"
                className="chip chip-glyph"
                aria-pressed={shown === entry.name}
                onClick={() => pickEmotion(entry.name)}
              >
                <span className="glyph" aria-hidden="true">{entry.glyph}</span>
                {entry.name}
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
});

// ── Sizes ──────────────────────────────────────────────────────────────────────────────────────

const SIZES: readonly FaceSize[] = ['md', 'lg', 'xl'];

function SizePanel({ mind }: { mind: Mind }) {
  const t = useMessages();
  return (
    <div className="sizes">
      {SIZES.map((size) => (
        <figure key={size}>
          <div className="sizes-face"><Face {...mind.face} size={size} live /></div>
          <figcaption><b>{size}</b><span>{t.playground.sizes[size]}</span></figcaption>
        </figure>
      ))}
    </div>
  );
}

// ── The playground ─────────────────────────────────────────────────────────────────────────────

/** The part of the screen the playground must reach for the phone's tab bar to show: past the hero's
 *  first screen, and until its last controls leave the upper third. */
const TABS_BAND = '-35% 0px -30% 0px';

/** Whether the playground is what the person is looking at: the phone's tab bar shows only then. */
function useInView(target: RefObject<HTMLElement | null>): boolean {
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const element = target.current;
    if (!element || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(([entry]) => setInView(entry?.isIntersecting ?? false), { rootMargin: TABS_BAND });
    observer.observe(element);
    return () => observer.disconnect();
  }, [target]);
  return inView;
}

export function Playground({ mind, compact }: { mind: Mind; compact: boolean }) {
  const t = useMessages();
  const text = t.playground;
  const [tab, setTab] = useState<TabId>('estado');
  const section = useRef<HTMLElement>(null);
  const panels = useRef<HTMLDivElement>(null);
  const inView = useInView(section);
  const pickTab = (next: TabId) => {
    setTab(next);
    // The new panel starts under the stage, wherever the last one was left.
    requestAnimationFrame(() => {
      const top = panels.current?.getBoundingClientRect().top ?? 0;
      const stage = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--stage-pinned')) || 0;
      if (top < stage) panels.current?.scrollIntoView({ block: 'start' });
    });
  };
  const panel = (id: TabId) => ({ id, compact, active: tab === id });
  return (
    <section className="playground" id="demo" aria-labelledby="demo-title" ref={section}>
      <header className="section-head">
        <h2 id="demo-title">{text.title}</h2>
        <p className="lead">{text.lead}</p>
      </header>
      <div className="panels" ref={panels}>
        <Panel {...panel('estado')} title={text.tabs.estado} hint={text.hints.estado}>
          <StatePanel mind={mind} />
        </Panel>
        <Panel {...panel('forma')} title={text.tabs.forma} hint={text.hints.forma}>
          <ShapePanel
            shape={mind.shape} setShape={mind.setShape} rollAvatar={mind.rollAvatar}
            accessories={mind.accessories} setAccessory={mind.setAccessory} setAccessoryTint={mind.setAccessoryTint}
          />
        </Panel>
        <Panel {...panel('color')} title={text.tabs.color} hint={text.hints.color}>
          <ColourPanel mind={mind} />
        </Panel>
        <Panel {...panel('expresion')} title={text.tabs.expresion} hint={text.hints.expresion(DEFAULT_EXPRESSIONS.length)}>
          <ExpressionPanel shown={mind.shown} pickEmotion={mind.pickEmotion} />
        </Panel>
        <Panel {...panel('tamano')} title={text.tabs.tamano} hint={text.hints.tamano}>
          <SizePanel mind={mind} />
        </Panel>
      </div>
      {compact ? <TabBar tab={tab} shown={inView} onPick={pickTab} /> : null}
    </section>
  );
}
