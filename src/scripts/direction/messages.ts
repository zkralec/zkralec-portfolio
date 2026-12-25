// What /lab/direction and its worker say to each other.
import type { Path, PathPlan } from '../../lib/direction-path';

/** Bytes per particle, and what is where in them: see `attributes` in field.ts. */
export const STRIDE = 16;
export const FORM_STRIDE = 8;

/** A set of particles, packed for the GPU. */
export interface ParticleSet {
  count: number;
  data: ArrayBuffer;
}

export interface Thread {
  /** Index into the dataset's repos. */
  repo: number;
  /** Its ring in the Eye, in disc radii. */
  inner: number;
  outer: number;
  lines: number;
  /** Turns a second its ring makes at full pace. */
  speed: number;
  /** How many fibers it is spun from. */
  fibers: number;
}

export interface FieldData {
  lines: ParticleSet;
  stars: ParticleSet;
  /** The chart's baselines: a pen at rest, from its repo's first commit on. They stand for no lines. */
  pens: ParticleSet;
  /** The lines of the repo whose thread becomes a model. */
  model: ParticleSet;
  modelThread: number;
  threads: Thread[];
  /** The first and the last second of the archive's time. */
  span: [number, number];
}

export type ToWorker =
  | {
      type: 'prepare';
      url: string;
      /** The repo that becomes a model. */
      repo: number;
      /** Lines lie on the chart (direction-chart.ts), not on rings. */
      chart: boolean;
      /** How many fibers a thread is spun from: the fewest, and as many as the largest has. */
      fibers: [number, number];
    }
  | { type: 'path'; id: number; plan: PathPlan }
  | { type: 'model'; id: number; url: string };

export type FromWorker =
  | { type: 'field'; field: FieldData }
  | { type: 'path'; id: number; path: Path }
  /** Places and colors for the model's lines, in their order. */
  | { type: 'model'; id: number; form: ArrayBuffer };

/** How many particles the line of a pen at rest is drawn with, from its first commit on. */
export const PENS = 1500;
