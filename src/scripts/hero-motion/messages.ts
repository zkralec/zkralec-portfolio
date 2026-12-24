// What the page and its worker say to each other.
import type { FormStyle, PaintStyle } from '../../lib/archive-form';
import type { Row } from '../../lib/archive';
import type { LoadIn, LoadInName, Stage } from '../../lib/hero-motion';

/** /lab/hero-motion/archive.json: the commits without their messages, and the tokens in use. */
export interface ArchiveFile {
  rows: Row[];
  form: FormStyle;
  paint: PaintStyle;
}

/** What the renderer uploads once: everything about a set of particles that never changes. */
export interface FieldSet {
  count: number;
  rest: Float32Array;
  speed: Float32Array;
  sizes: Float32Array;
  /** r g b and a spare byte, which keeps each color on a 4-byte boundary. */
  colors: Uint8Array;
}

export interface FieldData {
  lines: FieldSet;
  stars: FieldSet;
  paint: PaintStyle;
  /** The disc's hole and rim, in disc radii. */
  band: [number, number];
}

export type ToWorker =
  | { type: 'prepare'; url: string }
  | { type: 'load-in'; id: number; name: LoadInName; stage: Stage };

export type FromWorker =
  | { type: 'field'; field: FieldData }
  | { type: 'load-in'; id: number; load: LoadIn };
