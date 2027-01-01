/**
 * Color math for the design tokens: WCAG 2 contrast, and the tokens themselves as src/styles/tokens.css has
 * them. /styleguide and e2e/design-system.spec.ts both read that file through this module, so the contrast
 * table can never drift from the tokens.
 */

const toLinear = (channel: number) => {
  const v = channel / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

function luminance(hex: string): number {
  if (!/^#[0-9a-f]{6}$/i.test(hex))
    throw new Error(`Not a #rrggbb color: ${hex}`);
  const [r, g, b] = [1, 3, 5].map((i) =>
    toLinear(parseInt(hex.slice(i, i + 2), 16)),
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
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

interface Pair {
  text: string;
  background: string;
  /** What the pair is used for, in a few words. */
  use: string;
  /** 4.5 for text; 3 for boundaries such as the focus ring. */
  minimum: 4.5 | 3;
}

const pair = (
  text: string,
  background: string,
  use: string,
  minimum: 4.5 | 3 = 4.5,
): Pair => ({ text, background, use, minimum });

/**
 * Every text/background pair the system allows, and the boundaries that need 3:1. A pair that isn't
 * listed isn't allowed: add it here before using it, and the test checks it.
 */
export const pairs: Pair[] = [
  pair(
    '--color-light-name',
    '--color-light-void',
    'The name and all plain text',
  ),
  pair(
    '--color-light-quiet',
    '--color-light-void',
    'Labels in a full story, education, a note under a picture, “Pause motion”',
  ),
  pair('--color-light-artata', '--color-light-void', 'Artata’s text'),
  pair('--color-light-cmmc', '--color-light-void', 'The CMMC program’s text'),
  pair('--color-light-sprint', '--color-light-void', 'Sprint Start Pro’s text'),
  pair('--color-light-triage', '--color-light-void', 'Ticket Triage’s text'),
  pair('--color-light-bay', '--color-light-void', 'The story map’s text'),
  pair('--color-text', '--color-light-panel', 'Code'),
  pair('--color-on-action', '--color-action', 'The skip link'),
  pair('--color-on-selection', '--color-selection', 'Selected text'),
  pair('--color-focus-ring', '--color-light-void', 'The focus ring', 3),
  pair(
    '--color-text-quiet',
    '--color-canvas',
    'A diagram’s boxes and connectors',
    3,
  ),
  pair('--color-highlight', '--color-canvas', 'My part in a diagram', 3),
];

export interface CheckedPair extends Pair {
  textHex: string;
  backgroundHex: string;
  ratio: number;
  passes: boolean;
}

export function checkPairs(tokens: Record<string, string>): CheckedPair[] {
  return pairs.map((entry) => {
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
