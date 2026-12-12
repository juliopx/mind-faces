import { TEXT_DARK, TEXT_LIGHT, type Glow, type StateTokens, type Theme } from 'mind-faces/core';

/*
 * The page's colours are the avatar's (docs/design.md): the tokens `derivePalette` gives for the
 * state on show, in the page's theme, written as the variables demo.css and glow.css build on. It is
 * what a host does with a palette; the library derives, the page paints.
 */

const glowCss = ({ color, alpha }: Glow): string =>
  `color-mix(in srgb, ${color} ${(alpha * 100).toFixed(1)}%, transparent)`;

export function applyTheme(tokens: StateTokens, theme: Theme): void {
  const root = document.documentElement;
  const { canvas, accent, glow, shares } = tokens[theme];
  const write: Readonly<Record<string, string>> = {
    '--canvas': canvas,
    '--current-color': accent,
    '--body-color': tokens.body,
    '--text': theme === 'dark' ? TEXT_DARK : TEXT_LIGHT,
    '--glow-c1': glowCss(glow[0]),
    '--glow-c2': glowCss(glow[1]),
    '--glow-c3': glowCss(glow[2]),
    '--share-control': `${shares.controlRest}%`,
    '--share-selected': `${shares.tintSelected}%`,
  };
  for (const [name, value] of Object.entries(write)) root.style.setProperty(name, value);
  root.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', canvas);
}

const LIGHT_QUERY = '(prefers-color-scheme: light)';

/** The theme the person's system asks for. */
export const systemTheme = (): Theme =>
  (typeof window.matchMedia === 'function' && window.matchMedia(LIGHT_QUERY).matches ? 'light' : 'dark');
