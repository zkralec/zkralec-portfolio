// What /lab/ribbon and its worker say to each other.
import type { PaintStyle } from '../../lib/archive-form';
import type { LoadIn, Stage } from '../../lib/hero-motion';
import type { River } from '../../lib/ribbon-river';
import type { Box, PageLayout, Route, Slot } from '../../lib/ribbon-route';

/** What the renderer uploads once: everything about a set of particles that never changes. */
export interface ParticleSet {
  count: number;
  /** Radius (disc radii) and angle (radians, clockwise from the top) in the Eye. */
  rest: Float32Array;
  /** Index of the particle's thread, innermost ring first. */
  thread: Uint8Array;
  sizes: Float32Array;
  /** r g b, and a random byte that a particle shares with the rest of its commit. */
  colors: Uint8Array;
}

export interface Thread {
  /** Index into the dataset's repos. */
  repo: number;
  /** The middle of its ring in the Eye, in disc radii. */
  middle: number;
  /** How wide that ring is, in disc radii. */
  width: number;
  /** Turns a second. */
  speed: number;
}

export interface RibbonField {
  lines: ParticleSet;
  stars: ParticleSet;
  threads: Thread[];
  paint: PaintStyle;
  /** A line's diameter, in disc radii. */
  line: number;
  /** The disc's hole and rim, in disc radii. */
  band: [number, number];
}

/** Artata's thread again, and where each of its lines is in Artata's lily. */
export interface LilySet {
  lines: ParticleSet;
  /** x, y up and z toward the viewer, per line, as shares of the flower's radius. */
  positions: Int16Array;
  /** r g b per line. */
  colors: Uint8Array;
}

/** The page as it was measured. Slots name a repo; the worker knows which thread that is. */
export interface MeasuredPage extends Omit<
  PageLayout,
  'slots' | 'band' | 'small'
> {
  slots: (Box & Pick<Slot, 'id'> & { repo?: number })[];
  /** Repos whose threads get a small loop of their own. */
  asides: number[];
  /** Rows of the list under the case studies: their middle, and the repos behind them. */
  rows: { y: number; repos: number[] }[];
}

export type ToWorker =
  | { type: 'prepare'; url: string }
  | { type: 'route'; id: number; page: MeasuredPage }
  /** Asks for the river along the latest route. */
  | { type: 'river'; id: number }
  | { type: 'lily'; url: string; repo: number }
  | { type: 'load-in'; id: number; stage: Stage };

export type FromWorker =
  | { type: 'field'; field: RibbonField }
  | { type: 'route'; id: number; route: Route }
  | { type: 'river'; id: number; river: River }
  | { type: 'lily'; lily: LilySet }
  | { type: 'load-in'; id: number; load: LoadIn };
