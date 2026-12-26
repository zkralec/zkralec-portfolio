import type { Palette } from './scene/machine';

/** The page's own colors, from src/styles/two-sided.css. */
export function readPalette(): Palette {
  const tokens = getComputedStyle(document.documentElement);
  const read = (name: string) => {
    const hex = tokens.getPropertyValue(`--paper-${name}`).trim();
    const [red, green, blue] = [1, 3, 5].map((i) =>
      parseInt(hex.slice(i, i + 2), 16),
    );
    return [red, green, blue] as Palette['ink'];
  };
  return {
    cotton: read('cotton'),
    plaster: read('plaster'),
    signal: read('signal'),
    mustard: read('mustard'),
    ochre: read('ochre'),
    clay: read('clay'),
    pine: read('pine'),
    mark: read('mark'),
    ink: read('ink'),
    wall: read('wall'),
    edge: read('wall-edge'),
  };
}
