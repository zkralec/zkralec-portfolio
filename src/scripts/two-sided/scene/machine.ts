import {
  Group,
  Mesh,
  type IUniform,
  type Material,
  type Texture,
  type Vector4,
} from 'three';
import type { Design, Eye } from '../../../lib/two-sided-lens';
import type { Caster, Side } from './light';
import type { Paint, Pile } from './shape';

/** The page's own colors, from src/styles/two-sided.css, as 0 to 255. */
export type Palette = Record<
  | 'cotton'
  | 'plaster'
  | 'signal'
  | 'mustard'
  | 'ochre'
  | 'clay'
  | 'pine'
  | 'mark'
  | 'ink'
  | 'wall'
  | 'edge',
  Paint
>;

export interface Making {
  design: Design;
  palette: Palette;
  grain: Texture;
  /** Uniforms of the slab's back. */
  shared: Side;
}

/** A hole in a slab's front: round, or a window with a width and a height. The headline's full stop is one. */
export interface Hole {
  x: number;
  y: number;
  radius: number;
  size?: [width: number, height: number];
}

/** Something behind a hole in the front or on it, in the front's own frame: x to the right as one reads it. */
export interface Shown {
  name: string;
  pile: Pile;
  /** Puts it where the machine has it. */
  move?(mesh: Mesh): void;
}

/**
 * Where a word on a part is: the middle of its place on the back, how high over the plate, and how far
 * it is turned, clockwise. `hidden` is how much of it other parts cover, from its top, right and bottom,
 * and `under` the corners of a part that lies over it at some angle, as the reader sees them on it.
 */
export interface Label {
  x: number;
  y: number;
  height: number;
  turn?: number;
  hidden?: [top: number, right: number, bottom: number];
  under?: [x: number, y: number][];
}

export interface Machine<State> {
  /** In the frame of the slab's back: x to the right as one reads it, z out of the plate. */
  group: Group;
  holes: Hole[];
  shown: Shown[];
  /** What lies on the front and throws a shadow on it. Its parts' casters count from 2. */
  over?: {
    casters: Caster[];
    glsl: string;
    uniforms: Record<string, IUniform>;
  };
  /** Where numbers are printed: around a wheel, upright when they are read. */
  faces?: {
    mesh: Mesh;
    ring: number;
    size: number;
    height: number;
    turned: number;
  };
  /** Parts that stick out past the slab's edge, so they show from the front too. */
  outside: Mesh[];
  set(state: State): void;
  /** `eye` is where the reader's eye is, as the back has it. */
  labels(eye: Eye): Record<string, Label>;
  material: Material;
}

export const linear = ([r, g, b]: Paint) =>
  `vec3(${[r, g, b].map((part) => ((part / 255) ** 2.2).toFixed(4)).join()})`;

export function meshOf(pile: Pile, material: Material, name: string) {
  const mesh = new Mesh(pile.build(), material);
  mesh.name = name;
  return mesh;
}

export const declare = (numbers: { list: Vector4[] }) =>
  `uniform vec4 N[${Math.max(1, numbers.list.length)}];`;
