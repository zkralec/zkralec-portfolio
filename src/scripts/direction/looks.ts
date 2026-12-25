// How each direction at /lab/direction is lit and drawn: the numbers for the shaders that don't depend on
// where things are on the page.
import type { Stops } from '../../lib/direction-chart';
import type { DirectionName, Layout, Scene } from '../../lib/direction-scenes';
import type { Uniforms } from './field';
import type { Variant } from './shaders';

export interface Moment {
  scene: Scene;
  layout: Layout;
  scroll: number;
  /** Where on the page the canvas's top is. */
  top: number;
  clock: number;
  /** Where on the path the chart's light is, and where its stretches of time end. */
  light: number;
  stops?: Stops;
}
export interface DirectionLook {
  kind: Omit<Variant, 'threads'>;
  /** Headings with data-letters are part of the scene. */
  letters?: boolean;
  /** How long the lines of a thread are, at least and at most, in CSS pixels. */
  lines: [number, number];
  /** How many fibers a thread is spun from: the fewest, and as many as the largest has. */
  fibers: [number, number];
  /** How far threads close up within their ring, 1 not at all. */
  gather: number;
  /** How far light evens out threads with many lines and few: 0 not at all, 1 fully. */
  even: number;
  /** How bright the light that runs down the threads is, and the model's. */
  pulse: number;
  model: number;
  /** How long the strokes of the model are, in CSS pixels. */
  grain: number;
  frame(moment: Moment): {
    strokes: Uniforms;
    finish: Uniforms;
    allSharp?: boolean;
  };
}

/** Canvas above the screen, in CSS pixels: as in player.ts. */
const MARGIN = 96;
const mix = (a: number, b: number, share: number) => a + (b - a) * share;

export const looks: Record<DirectionName, DirectionLook> = {
  colossal: {
    kind: { letters: true },
    letters: true,
    lines: [7, 44],
    fibers: [1, 6],
    gather: 0.72,
    even: 0.45,
    pulse: 1,
    model: 0.05,
    grain: 14,
    frame: ({ layout: { width } }) => {
      const small = width < 700;
      return {
        strokes: {
          focus: [small ? 16 : 30, 1.25, 0.22, 0],
          stroke: [0.95, 2.6, small ? 0.02 : 0.03, 2.2],
        },
        finish: {
          tone: [1, 0.26, 0.75, 1],
          hush: 130,
          lamp: small ? [0.44, 0.8, 0.65, 0.52] : [0.8, 1.6, 0.75, 0.66],
          shadow: small ? [6, 0.85] : [16, 0.85],
        },
      };
    },
  },
  instrument: {
    kind: { chart: true },
    lines: [4, 4],
    fibers: [1, 1],
    gather: 1,
    even: 0.55,
    pulse: 0.8,
    model: 0.05,
    grain: 9,
    frame: ({ layout: { width, view }, light, stops }) => {
      // In proportion to the page's width, as the chart is.
      const small = width < 768;
      const paper = (small ? [17, 12, 64, 6] : [46, 20, 140, 9]).map(
        (length) => (length * width) / (small ? 390 : 1440),
      );
      return {
        strokes: {
          focus: [2.4, 1, 0.12, MARGIN + 0.5 * view],
          stroke: [0.8, 2.4, 0.02, 3],
          stops: stops ?? [0, 1, 2, 3],
          paper,
          reading: [light, small ? 10 : 16, 0.45 * width, 1.1 * width],
        },
        finish: {
          tone: [1, small ? 0.2 : 0.24, 0.7, 1],
          hush: 110,
        },
      };
    },
  },
  exposure: {
    kind: { water: true },
    lines: [7, 40],
    fibers: [2, 8],
    gather: 0.8,
    even: 0.45,
    pulse: 1,
    model: 0.009,
    grain: 14,
    frame: ({ scene, layout, top, clock }) => {
      const { width, view } = layout;
      const { center, line, lens, high, far, at } = scene.water!;
      const { down } = at(top + MARGIN);
      const looks = Math.min(1, down / 0.6);
      const sea = [
        center[1] +
          MARGIN +
          lens * Math.tan(Math.atan((line - center[1]) / lens) - down),
        clock,
        0,
      ];
      return {
        strokes: {
          // Everything is sharp up to the stars at first; looking down, only what is being read.
          focus: [
            mix(4, 18, looks),
            Math.max(1 / far, (lens * Math.sin(down)) / high),
            mix(9, 0.34, Math.min(1, looks * 2)),
            0,
          ],
          stroke: [0.95, 2.6, 0.02, 14],
          land: [high, far, line, center[1]],
          sea,
        },
        finish: {
          tone: [2.6, 0.17, 0.8, 1.5],
          hush: 120,
          sea,
          // The last light goes as the camera looks down.
          dusk: [0.84 * width, 0.62 * width, 0.055 * view, 0.1 * (1 - looks)],
        },
      };
    },
  },
};
