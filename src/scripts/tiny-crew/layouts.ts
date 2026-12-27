/**
 * The sets, in design pixels: the page is laid out in a frame of `width` by `height`, scaled as one piece to
 * the window (see styles/tiny-crew.css). The same numbers place the page's letters, the pictures made by
 * bake.ts and everything that moves in play/, so all three always agree.
 */
export type Name = 'when-wide' | 'work-wide' | 'when-tall';

export interface Layout {
  width: number;
  height: number;
  /** What the pictures cover: the frame and a margin for windows of another shape. */
  plate: { x: number; y: number; width: number; height: number };
  /** Focal length, vanishing point and pixels to the unit (see lens.ts). */
  focal: number;
  axis: [number, number];
  unit: number;
  /** The headline: its size, its lines' baselines from the top, and each letter's line and left edge. */
  size: number;
  baselines: number[];
  letters: [char: string, line: number, x: number][];
  /** Heights: the water and the top of the lock's walls and gates. Depth of the quay's edge. */
  water: number;
  wall: number;
  edge: number;
  /** The gate: its depth, and the page's x where its halves begin, meet and end. */
  gate: { z: number; from: number; meet: number; to: number };
  /** Size of the piece, the barge and the crew aboard, and of the crew on the quay. */
  scale: number;
  hands: number;
  /** The barge: where it waits (the page's position of its deck), its heading, and where it unloads. */
  barge: { at: [number, number]; turn: number; quay: [number, number] };
  /** Where the crane stands on the barge, and its size. */
  crane: { x: number; z: number; size: number };
}

const wide = {
  width: 1440,
  height: 900,
  plate: { x: -300, y: -60, width: 2040, height: 1140 },
  unit: 100,
  scale: 1.8,
};

export const layouts: Record<Name, Layout> = {
  'when-wide': {
    ...wide,
    focal: 1100,
    axis: [640, 130],
    size: 330,
    baselines: [366],
    letters: [['S', 0, 55], ['a', 0, 204.81], ['y', 0, 355.3], ['w', 0, 559.06], ['h', 0, 800.3], ['e', 0, 959.69], ['n', 0, 1105.38], ['.', 0, 1264.77]], // prettier-ignore
    water: -1.3,
    wall: -0.42,
    edge: 1.05,
    gate: { z: 3.2, from: 590, meet: 1010, to: 1430 },
    hands: 1.16,
    barge: { at: [1010, 768], turn: 10, quay: [4.73, 1.92] },
    crane: { x: -0.66, z: -0.08, size: 0.8 },
  },
  'work-wide': {
    ...wide,
    focal: 1100,
    axis: [660, 400],
    size: 290,
    baselines: [331, 621],
    letters: [['I', 0, 52], ['p', 0, 179.45], ['u', 0, 317.63], ['t', 0, 456.69], ['A', 0, 600.09], ['I', 0, 732.63], ['t', 1, 52], ['o', 1, 148.56], ['w', 1, 342.86], ['o', 1, 552.39], ['r', 1, 686.08], ['k', 1, 783.38], ['.', 1, 909.81]], // prettier-ignore
    water: -0.62,
    wall: -0.06,
    edge: 1.05,
    gate: { z: 2.6, from: 700, meet: 1080, to: 1460 },
    hands: 1.1,
    barge: { at: [1112, 806], turn: 10, quay: [4.25, 1.92] },
    crane: { x: -0.66, z: -0.08, size: 0.8 },
  },
  'when-tall': {
    width: 390,
    height: 844,
    plate: { x: -160, y: -40, width: 710, height: 1000 },
    unit: 45,
    focal: 495,
    axis: [195, 200],
    size: 150,
    baselines: [180, 330],
    letters: [],
    water: -1.3,
    wall: -0.42,
    edge: 1.05,
    gate: { z: 3.2, from: 40, meet: 200, to: 370 },
    scale: 1.8,
    hands: 1.16,
    barge: { at: [200, 520], turn: 10, quay: [3.4, 1.92] },
    crane: { x: -0.66, z: -0.08, size: 0.8 },
  },
};

/** The slot in the quay for the part of a letter that hangs below its line: left and right, in ems. */
export const TAILS: Record<string, [number, number]> = {
  p: [0.022, 0.202],
  y: [0.012, 0.345],
};
