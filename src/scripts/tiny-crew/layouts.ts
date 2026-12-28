/**
 * The sets, in design pixels: the page is laid out in a frame of `width` by `height`, scaled as one piece to
 * the window (see styles/tiny-crew.css). The same numbers place the page's letters, the pictures made by
 * bake.ts and everything that moves in play/, so all three always agree.
 */
/** The hero's two headlines on trial, and the last one, which says goodbye. */
export type Headline = 'when' | 'work' | 'hello';
export type Name = `${Headline | 'triage'}-${'wide' | 'tall'}`;

/** When the page shows the sets made for a phone held upright. tiny-crew.css repeats it. */
export const TALL = '(max-width: 1099px) and (max-aspect-ratio: 4/5)';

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
  /**
   * How far a line stands behind the next one, in ems. With `terraces` the crew can get to all of them: each
   * has a quay wide enough to work on, and enough room behind it for a letter that falls.
   */
  apart: number;
  terraces?: boolean;
  /** Height of the water, depth of the quay's edge, and the size of the crew on it. */
  water: number;
  edge: number;
  hands: number;
  lock?: Lock;
  shed?: Shed;
  /** The reader's own side of the water, where the words are in a wide window: how far away, and how high. */
  bank?: { z: number; y: number };
  /** What casts a shadow: the middle of it, half its size as the light sees it, and the shadow's pixels. */
  shade: { middle: [number, number, number]; half: [number, number]; map: [number, number] }; // prettier-ignore
}

/** The lock before the headline: a gate, and the barge that brings the finished piece. */
export interface Lock {
  /** The top of its walls and gates. */
  wall: number;
  /** The gate: its depth, and the page's x where its halves begin, meet and end. */
  gate: { z: number; from: number; meet: number; to: number };
  /** Size of the piece, the barge and the crew aboard. */
  scale: number;
  /** The barge: where it waits (the page's position of its deck), its heading, and where it unloads. */
  barge: { at: [number, number]; turn: number; quay: [number, number] };
  /** Where the crane stands on the barge, and its size. */
  crane: { x: number; z: number; size: number };
}

/** A long shed on the quay, with one bay and one door for every team. */
export interface Shed {
  /** The page's x where its first bay begins and its last one ends. */
  from: number;
  to: number;
  /**
   * Where the tall building beside it ends, right at the water. Tickets come out of it, and it carries the
   * words. Without it they come from outside the picture.
   */
  house?: number;
}

const wide = {
  width: 1440,
  height: 900,
  plate: { x: -300, y: -60, width: 2040, height: 1140 },
  unit: 100,
  apart: 0.9,
  shade: { middle: [0.4, -0.4, 1.8], half: [8.2, 4.2], map: [2048, 1024] },
} satisfies Partial<Layout>;

/** A phone, held upright: the headline on two terraces, and the lock right below. */
const tall = {
  width: 390,
  height: 600,
  plate: { x: -20, y: -20, width: 430, height: 680 },
  unit: 52,
  focal: 588,
  axis: [195, 100],
  terraces: true,
  water: -1,
  edge: 1.05,
  lock: {
    wall: -0.3,
    gate: { z: 2.6, from: 8, meet: 195, to: 382 },
    scale: 1.7,
    barge: { at: [195, 490], turn: 10, quay: [1.08, 1.9] },
    crane: { x: -0.66, z: -0.08, size: 0.8 },
  },
  shade: { middle: [0, 0.6, 0.8], half: [5, 5.2], map: [1024, 1024] },
} satisfies Partial<Layout>;

/** The shed. A wide window sees it from the same place as a phone, with a building for the words beside it. */
const shed = {
  unit: 52,
  focal: 588,
  size: 135.2,
  letters: [],
  apart: 0,
  water: -0.6,
  edge: 2.35,
  hands: 2,
} satisfies Partial<Layout>;

export const layouts: Record<Name, Layout> = {
  'when-wide': {
    ...wide,
    focal: 1100,
    axis: [640, 130],
    size: 330,
    baselines: [366],
    letters: [['S', 0, 55], ['a', 0, 204.81], ['y', 0, 355.3], ['w', 0, 559.06], ['h', 0, 800.3], ['e', 0, 959.69], ['n', 0, 1105.38], ['.', 0, 1264.77]], // prettier-ignore
    water: -1.3,
    edge: 1.05,
    hands: 1.16,
    lock: {
      wall: -0.42,
      gate: { z: 3.2, from: 590, meet: 1010, to: 1430 },
      scale: 1.8,
      barge: { at: [1010, 768], turn: 10, quay: [4.73, 1.92] },
      crane: { x: -0.66, z: -0.08, size: 0.8 },
    },
  },
  'work-wide': {
    ...wide,
    focal: 1100,
    axis: [660, 400],
    size: 290,
    baselines: [331, 621],
    letters: [['I', 0, 52], ['p', 0, 179.45], ['u', 0, 317.63], ['t', 0, 456.69], ['A', 0, 600.09], ['I', 0, 732.63], ['t', 1, 52], ['o', 1, 148.56], ['w', 1, 342.86], ['o', 1, 552.39], ['r', 1, 686.08], ['k', 1, 783.38], ['.', 1, 909.81]], // prettier-ignore
    water: -0.62,
    edge: 1.05,
    hands: 1.1,
    lock: {
      wall: -0.06,
      gate: { z: 2.6, from: 700, meet: 1080, to: 1460 },
      scale: 1.8,
      barge: { at: [1112, 806], turn: 10, quay: [4.25, 1.92] },
      crane: { x: -0.66, z: -0.08, size: 0.8 },
    },
  },
  'when-tall': {
    ...tall,
    size: 136,
    baselines: [166, 307],
    letters: [['S', 0, 16], ['a', 0, 77.74], ['y', 0, 139.76], ['w', 1, 16], ['h', 1, 115.42], ['e', 1, 181.11], ['n', 1, 241.15], ['.', 1, 306.84]], // prettier-ignore
    apart: 1.57,
    hands: 1.16,
  },
  'work-tall': {
    ...tall,
    size: 100,
    baselines: [203, 307],
    letters: [['I', 0, 16], ['p', 0, 59.95], ['u', 0, 107.6], ['t', 0, 155.55], ['A', 0, 205], ['I', 0, 250.7], ['t', 1, 16], ['o', 1, 49.3], ['w', 1, 116.3], ['o', 1, 188.55], ['r', 1, 234.65], ['k', 1, 268.2], ['.', 1, 311.8]], // prettier-ignore
    apart: 2,
    hands: 1.05,
  },
  'hello-wide': {
    ...wide,
    focal: 1100,
    axis: [640, 164],
    size: 330,
    baselines: [400],
    letters: [['S', 0, 55], ['a', 0, 204.81], ['y', 0, 355.3], ['h', 0, 562.03], ['e', 0, 721.42], ['l', 0, 864.16], ['l', 0, 937.91], ['o', 0, 1005.72], ['.', 0, 1151.91]], // prettier-ignore
    water: -0.5,
    edge: 1.05,
    hands: 1.16,
    bank: { z: 4.85, y: -0.3 },
  },
  'hello-tall': {
    ...tall,
    lock: undefined,
    height: 470,
    water: -0.45,
    plate: { x: -20, y: -20, width: 430, height: 530 },
    size: 136,
    baselines: [166, 307],
    letters: [['S', 0, 16], ['a', 0, 77.73], ['y', 0, 139.75], ['h', 1, 16], ['e', 1, 81.69], ['l', 1, 140.5], ['l', 1, 170.89], ['o', 1, 198.84], ['.', 1, 259.09]], // prettier-ignore
    apart: 1.57,
    hands: 1.16,
  },
  'triage-wide': {
    ...shed,
    width: 655,
    height: 409,
    plate: { x: -110, y: -30, width: 880, height: 500 },
    axis: [451, 40],
    baselines: [242],
    shed: { from: 290, to: 640, house: 240 },
    shade: { middle: [2.4, 0.4, 1], half: [6.4, 4.8], map: [2048, 1536] },
  },
  'triage-tall': {
    ...shed,
    width: 390,
    height: 380,
    plate: { x: -45, y: -20, width: 480, height: 490 },
    axis: [195, 60],
    baselines: [262],
    shed: { from: 12, to: 378 },
    shade: { middle: [0, 0.4, 1], half: [4.2, 3.4], map: [1024, 1024] },
  },
};

/** The slot in the quay for the part of a letter that hangs below its line: left and right, in ems. */
export const TAILS: Record<string, [number, number]> = {
  p: [0.022, 0.202],
  y: [0.012, 0.345],
};
