/**
 * The headline of the Colossal direction at /lab/direction as a wall: every row is exactly as wide as the
 * others, whatever is in it, and the rows together fill the screen. Each row has its own cut of Anybody
 * and with that its own size. Which cuts depends on the shape of the screen: narrow letters in four rows
 * on a phone, ever wider ones in three rows on a monitor.
 */

/** Widths of the face that have a name: a canvas knows no others, and the scene draws the wall again. */
export type Cut = 50 | 62.5 | 75 | 87.5 | 100 | 112.5 | 125 | 150;

/** How wide a row's letters are, and how far the first is from the row's left, in its own size. */
type Ink = [width: number, edge: number];
const INK: Record<string, Partial<Record<Cut, Ink>>> = {
  'I build': {
    75: [2.547, 0.0325],
    87.5: [2.94, 0.0458],
    112.5: [3.728, 0.0723],
  },
  'and ship': {
    50: [2.5165, 0.0055],
    62.5: [3.106, 0.0108],
    75: [3.695, 0.0155],
  },
  'I build and ship': {
    50: [4.389, 0.006],
    62.5: [5.429, 0.0193],
    75: [6.469, 0.0325],
  },
  software: {
    50: [3.063, 0.006],
    62.5: [3.717, 0.0126],
    87.5: [5.027, 0.0259],
    100: [5.6815, 0.0325],
    112.5: [6.337, 0.0394],
  },
  'with AI.': {
    62.5: [2.805, 0.0068],
    87.5: [3.782, 0.0163],
    112.5: [4.759, 0.026],
    150: [6.225, 0.041],
  },
};
/** The height of an ascender, in ems, at every width. */
export const CAP = 0.785;

const FOUR = ['I build', 'and ship', 'software', 'with AI.'];
const THREE = ['I build and ship', 'software', 'with AI.'];

export interface Wall {
  name: string;
  /** The least width of a screen for its height. The first goes for everything narrower. */
  from: [width: number, height: number] | null;
  cuts: Cut[];
  /** Between two rows, for a wall of width 1: as little as leaves the p of "ship" clear of the row below. */
  gap: number;
}
export const walls: Wall[] = [
  { name: 'phone', from: null, cuts: [75, 50, 50, 62.5], gap: 0.0435 },
  {
    name: 'portrait',
    from: [7, 10],
    cuts: [87.5, 62.5, 50, 62.5],
    gap: 0.0268,
  },
  { name: 'square', from: [19, 20], cuts: [112.5, 75, 62.5, 87.5], gap: 0.025 },
  { name: 'tablet', from: [5, 4], cuts: [50, 62.5, 87.5], gap: 0.014 },
  { name: 'laptop', from: [3, 2], cuts: [50, 87.5, 112.5], gap: 0.0224 },
  { name: 'desktop', from: [31, 18], cuts: [62.5, 100, 150], gap: 0.0167 },
  { name: 'wide', from: [39, 20], cuts: [75, 112.5, 150], gap: 0.0145 },
];

export const mediaFor = ({ from }: Wall) =>
  from ? `(min-aspect-ratio: ${from.join('/')})` : undefined;

const rowsOf = ({ cuts }: Wall) =>
  (cuts.length === 4 ? FOUR : THREE).map((text, i) => {
    const [width, edge] = INK[text][cuts[i]]!;
    return { cut: cuts[i], size: 1 / width, edge };
  });

/** The height of a whole wall that is 1 wide. */
export const heightOf = (wall: Wall) =>
  rowsOf(wall).reduce((sum, { size }) => sum + CAP * size, 0) +
  wall.gap * (wall.cuts.length - 1);

/**
 * The numbers as custom properties: per row its cut, its size for a wall of width 1 and its edge; then the
 * gap and the whole height. Rows count from the bottom, so "with AI." is always the first.
 */
export const wallStyle = (selector: string) =>
  walls
    .map((wall) => {
      const vars = rowsOf(wall)
        .reverse()
        .flatMap(({ cut, size, edge }, i) => [
          `--cut-${i + 1}:${cut}%`,
          `--size-${i + 1}:${size.toFixed(5)}`,
          `--edge-${i + 1}:${-edge}em`,
        ]);
      const rule = `${selector}{${[
        ...vars,
        `--gap:${wall.gap}`,
        `--tall:${heightOf(wall).toFixed(4)}`,
      ].join(';')}}`;
      const media = mediaFor(wall);
      return media ? `@media ${media}{${rule}}` : rule;
    })
    .join('\n');
