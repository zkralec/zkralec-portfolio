// What /lab/ribbon and its worker say to each other.
import type { PaintStyle } from '../../lib/archive-form';
import type { LoadIn, Stage } from '../../lib/hero-motion';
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

/** The page as it was measured. Slots name a repo; the worker knows which thread that is. */
export interface MeasuredPage extends Omit<PageLayout, 'slots' | 'band'> {
  slots: (Box & Pick<Slot, 'id'> & { repo?: number })[];
}

export type ToWorker =
  | { type: 'prepare'; url: string }
  | { type: 'route'; id: number; page: MeasuredPage }
  | { type: 'load-in'; id: number; stage: Stage };

export type FromWorker =
  | { type: 'field'; field: RibbonField }
  | { type: 'route'; id: number; route: Route }
  | { type: 'load-in'; id: number; load: LoadIn };
