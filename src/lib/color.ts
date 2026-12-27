/**
 * Color math for the design tokens: WCAG 2 contrast, Artata's copper-to-ice ramp (interpolated
 * in linear light, like artata/src/appearance.ts) and alpha compositing over graphite.
 * /styleguide and e2e/design-system.spec.ts both read src/styles/tokens.css through this module,
 * so the contrast table can never drift from the tokens.
 */

export type Rgb = [number, number, number];

export function hexToRgb(hex: string): Rgb {
  const value = hex.trim().replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(value))
    throw new Error(`Not a #rrggbb color: ${hex}`);
  return [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16)) as Rgb;
}

export function rgbToHex(rgb: Rgb): string {
  const byte = (channel: number) =>
    Math.round(Math.min(255, Math.max(0, channel)))
      .toString(16)
      .padStart(2, '0');
  return `#${rgb.map(byte).join('')}`;
}

const toLinear = (channel: number) => {
  const v = channel / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const toSrgb = (v: number) =>
  255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Mixes two colors in linear light: CSS `color-mix(in srgb-linear, a, b t)`. */
export function mixLinear(a: string, b: string, t: number): string {
  const la = hexToRgb(a).map(toLinear);
  const lb = hexToRgb(b).map(toLinear);
  return rgbToHex(la.map((v, i) => toSrgb(v + (lb[i] - v) * t)) as Rgb);
}

/** `fg` at `alpha` over `bg`, composited in sRGB the way the browser paints it. */
export function composite(fg: string, bg: string, alpha: number): string {
  const f = hexToRgb(fg);
  const g = hexToRgb(bg);
  return rgbToHex(f.map((v, i) => v * alpha + g[i] * (1 - alpha)) as Rgb);
}

/**
 * The custom properties in `css` whose value is a #rrggbb color, a number, a px length or a var()
 * alias of one, by name. The first declaration wins, so @media overrides further down are ignored.
 */
export function readTokens(css: string): Record<string, string> {
  const raw: Record<string, string> = {};
  for (const [, name, value] of css.matchAll(
    /(--[\w-]+)\s*:\s*(#[0-9a-f]{6}|-?[\d.]+(?:px)?|var\(\s*--[\w-]+\s*\))\s*;/gi,
  ))
    raw[name] ??= value.toLowerCase().replace(/\s+/g, '');
  const resolve = (value: string, depth = 0): string | undefined => {
    const alias = /^var\((--[\w-]+)\)$/.exec(value);
    if (!alias) return value;
    const target = raw[alias[1]];
    return target && depth < 8 ? resolve(target, depth + 1) : undefined;
  };
  const tokens: Record<string, string> = {};
  for (const [name, value] of Object.entries(raw)) {
    const resolved = resolve(value);
    if (resolved) tokens[name] = resolved;
  }
  return tokens;
}

export interface Pair {
  text: string;
  background: string;
  /** What the pair is used for, in a few words. */
  use: string;
  /** 4.5 for body text; 3 for UI boundaries such as borders and the focus ring. */
  minimum: 4.5 | 3;
}

const pair = (
  text: string,
  background: string,
  use: string,
  minimum: 4.5 | 3 = 4.5,
): Pair => ({ text, background, use, minimum });

/**
 * Every text/background pair the system allows, and the non-text boundaries that need 3:1.
 * A pair that isn't listed isn't allowed: add it here before using it, and the test checks it.
 */
export const pairs: Pair[] = [
  pair('--color-text', '--color-graphite', 'Body text and headings'),
  pair('--color-text', '--color-graphite-1', 'Text on the header and code'),
  pair('--color-text', '--color-graphite-2', 'Text on a panel'),
  pair('--color-text', '--color-graphite-3', 'Text on a hovered panel'),
  pair('--color-text-2', '--color-graphite', 'Secondary text'),
  pair('--color-text-2', '--color-graphite-1', 'Secondary text on the header'),
  pair('--color-text-2', '--color-graphite-2', 'Secondary text on a panel'),
  pair(
    '--color-text-2',
    '--color-graphite-3',
    'Secondary text on a hovered panel',
  ),
  pair('--color-text-3', '--color-graphite', 'Labels and metadata'),
  pair('--color-text-3', '--color-graphite-1', 'Labels on the header'),
  pair('--color-text-3', '--color-graphite-2', 'Labels on a panel'),
  pair('--color-text-3', '--color-graphite-3', 'Labels on a hovered panel'),
  pair('--color-ramp-0', '--color-graphite', 'A copper data value'),
  pair('--color-ramp-50', '--color-graphite', 'A cream data value'),
  pair('--color-ramp-75', '--color-graphite', 'A pale-ice data value'),
  pair('--color-ramp-100', '--color-graphite', 'An ice data value'),
  pair('--color-on-action', '--color-action', 'Primary button'),
  pair('--color-on-action', '--color-action-hover', 'Primary button, hovered'),
  pair(
    '--color-on-action',
    '--color-action-pressed',
    'Primary button, pressed',
  ),
  pair('--color-on-selection', '--color-selection', 'Selected text'),
  pair(
    '--color-text',
    '--color-particle-line-max',
    'Text over the brightest line particle',
  ),
  pair('--color-focus-ring', '--color-graphite', 'Focus ring', 3),
  pair('--color-focus-ring', '--color-graphite-2', 'Focus ring on a panel', 3),
  pair('--color-rule-strong', '--color-graphite', 'A control’s border', 3),
  pair(
    '--color-rule-strong',
    '--color-graphite-2',
    'A diagram box’s border',
    3,
  ),
  pair(
    '--color-highlight',
    '--color-graphite',
    'My part in a diagram, against the page',
    3,
  ),
  pair(
    '--color-highlight',
    '--color-graphite-2',
    'My part in a diagram, against its box',
    3,
  ),
  pair('--color-text-3', '--color-graphite-2', 'A diagram’s connectors', 3),
];

/** What the art direction study at /lab/direction adds. Its own tokens are in src/styles/direction.css. */
export const studyPairs: Pair[] = [
  pair(
    '--colossal-ink',
    '--color-graphite',
    'Letters 80 px tall or more, before any light falls on them',
    3,
  ),
  pair('--color-text', '--direction-night', 'Text near the dark edges'),
  pair('--color-text-2', '--direction-night', 'Secondary text there'),
  pair('--color-text-3', '--direction-night', 'Labels there'),
];

/**
 * What the page with two sides at /lab/two-sided adds. Its own tokens are in src/styles/two-sided.css. The
 * scene lights its paper, so these are the lit colors where there is one, at their darker end.
 */
export const twoSidedPairs: Pair[] = [
  pair('--paper-ink', '--lit-cotton-low', 'Text on a front and on a card'),
  pair('--paper-ink-2', '--lit-cotton-low', 'File names and notes there'),
  pair('--paper-ink', '--lit-plaster-low', 'Text on a back'),
  pair('--paper-ink', '--lit-mark', 'The line the machine is at'),
  pair('--paper-ink-2', '--lit-mark', 'File names on that line'),
  pair('--paper-ink', '--paper-clay', 'Names on the pockets and the box'),
  pair('--paper-ink', '--lit-signal', '“Turn over”, and the ring in it'),
  pair('--paper-cotton', '--paper-pine', '“Approve”, and the ring in it'),
  pair('--paper-cotton', '--paper-ink', 'Selected text'),
];

export interface CheckedPair extends Pair {
  textHex: string;
  backgroundHex: string;
  ratio: number;
  passes: boolean;
}

export function checkPairs(
  tokens: Record<string, string>,
  list = pairs,
): CheckedPair[] {
  return list.map((entry) => {
    const textHex = tokens[entry.text];
    const backgroundHex = tokens[entry.background];
    if (!textHex?.startsWith('#') || !backgroundHex?.startsWith('#'))
      throw new Error(
        `No token has a color for ${entry.text} or ${entry.background}`,
      );
    const ratio = contrast(textHex, backgroundHex);
    return {
      ...entry,
      textHex,
      backgroundHex,
      ratio,
      passes: ratio >= entry.minimum,
    };
  });
}
