import { Fragment, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useMessages } from './language.js';

/* The page's small parts: rich text, the folded detail, a code sample, a group of exclusive choices and a switch. */

/** Whether a media query matches, kept up to date. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (listener) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', listener);
      return () => media.removeEventListener('change', listener);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

const RICH_MARK = /(`[^`]+`|\{\w+\})/;

/**
 * A dictionary text (i18n.ts) with its marks rendered: `code` in backticks becomes <code>, and
 * `{name}` the node `slots` gives for it.
 */
export function Rich({ text, slots = {} }: { text: string; slots?: Readonly<Record<string, ReactNode>> }) {
  return (
    <>
      {text.split(RICH_MARK).map((part, index) => {
        if (part.startsWith('`') && part.endsWith('`') && part.length > 1) return <code key={index}>{part.slice(1, -1)}</code>;
        const slot = /^\{(\w+)\}$/.exec(part)?.[1];
        return <Fragment key={index}>{slot !== undefined && slot in slots ? slots[slot] : part}</Fragment>;
      })}
    </>
  );
}

/** The longer explanation, folded under each short one. */
export function More({ label, children }: { label?: string; children: ReactNode }) {
  const t = useMessages();
  return (
    <details className="more">
      <summary><i aria-hidden="true" />{label ?? t.more}</summary>
      <div>{children}</div>
    </details>
  );
}

// ── Code ───────────────────────────────────────────────────────────────────────────────────────

export type CodeLanguage = 'ts' | 'c' | 'css' | 'sh';

const KEYWORDS: Readonly<Record<CodeLanguage, RegExp | null>> = {
  ts: /^(?:import|from|export|function|return|const|let|type|if|else|null|new|void)\b/,
  c: /^(?:static|void|const|char|include)\b/,
  css: null,
  sh: null,
};
const LINE_COMMENT: Readonly<Record<CodeLanguage, RegExp | null>> = { ts: /^\/\/[^\n]*/, c: null, css: null, sh: /^#[^\n]*/ };
const BLOCK_COMMENT = /^\/\*[\s\S]*?\*\//;
const STRING = /^(?:'[^'\n]*'|"[^"\n]*"|`[^`]*`)/;
const WORD = /^[A-Za-z_$][\w$-]*/;

type Token = readonly [kind: 'comment' | 'string' | 'keyword' | 'plain', text: string];

/** A sample's text in four kinds of token: enough to tell code from comment and string at a glance. */
function tokensOf(code: string, language: CodeLanguage): Token[] {
  const tokens: Token[] = [];
  const push = (kind: Token[0], text: string) => {
    const last = tokens[tokens.length - 1];
    if (last && last[0] === kind) tokens[tokens.length - 1] = [kind, last[1] + text]; else tokens.push([kind, text]);
  };
  let rest = code;
  while (rest.length > 0) {
    const comment = (language === 'sh' ? null : BLOCK_COMMENT.exec(rest)) ?? LINE_COMMENT[language]?.exec(rest) ?? null;
    const string = comment ? null : STRING.exec(rest);
    const keyword = comment || string ? null : KEYWORDS[language]?.exec(rest) ?? null;
    const word = comment || string || keyword ? null : WORD.exec(rest);
    const [kind, text]: Token = comment ? ['comment', comment[0]] : string ? ['string', string[0]]
      : keyword ? ['keyword', keyword[0]] : ['plain', word ? word[0] : rest[0]!];
    push(kind, text);
    rest = rest.slice(text.length);
  }
  return tokens;
}

const COPIED_MS = 1600;

/** A code sample with its language and a copy button. `code` is the file the page runs, read as text. */
export function Code({ code, language, title }: { code: string; language: CodeLanguage; title: string }) {
  const t = useMessages();
  const text = code.trim();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = () => { void navigator.clipboard?.writeText(text).then(() => setCopied(true), () => {}); };
  return (
    <figure className="code">
      <figcaption>
        <span>{title}</span>
        <button type="button" className="code-copy" onClick={copy}>
          <span aria-live="polite">{copied ? t.code.copied : t.code.copy}</span>
        </button>
      </figcaption>
      <pre tabIndex={0} aria-label={title}><code>
        {tokensOf(text, language).map(([kind, part], index) => (
          kind === 'plain' ? part : <span key={index} className={`tok-${kind}`}>{part}</span>
        ))}
      </code></pre>
    </figure>
  );
}

// ── Choices ────────────────────────────────────────────────────────────────────────────────────

export interface Choice<Value extends string> {
  value: Value;
  label: ReactNode;
  /** The accessible name, when the label is not text enough. */
  name?: string;
}

/**
 * One choice among several, as native radios (the keyboard and the screen reader get the group for
 * free): each option is a label that looks like `itemClass` and holds its input.
 */
export function Choices<Value extends string>(
  { legend, name, options, value, onChange, className = 'chips', itemClass = 'chip', hideLegend = true }: {
    legend: string;
    name: string;
    options: readonly Choice<Value>[];
    value: Value | null;
    onChange(value: Value): void;
    className?: string;
    itemClass?: string;
    hideLegend?: boolean;
  },
) {
  return (
    <fieldset className={`choices ${className}`}>
      <legend className={hideLegend ? 'sr-only' : undefined}>{legend}</legend>
      {options.map((option) => (
        <label key={option.value} className={itemClass}>
          <input
            type="radio"
            className="sr-only"
            name={name}
            value={option.value}
            checked={option.value === value}
            aria-label={option.name}
            onChange={() => onChange(option.value)}
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}

/** An on/off control that says what it does, with a line of help under its name. */
export function Switch({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange(on: boolean): void }) {
  return (
    <button type="button" className="switch" role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      <span className="switch-track" aria-hidden="true"><span /></span>
      <span className="switch-text">
        <span>{label}</span>
        {hint ? <small>{hint}</small> : null}
      </span>
    </button>
  );
}
