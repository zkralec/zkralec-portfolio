/** Turns a layout's page pixels into places in the scene, the same ones for the picture and for the crew. */
import { Vector3 } from 'three';
import { TAILS, type Layout } from './layouts';
import { ShiftLens } from './lens';

/** One letter of the headline: its foot's left corner, and the size of an em. */
export interface Placed {
  char: string;
  line: number;
  /** In its row's own coordinates, */
  at: Vector3;
  em: number;
  /** and in the scene. */
  foot: Vector3;
  size: number;
}
/** What a line of the headline stands on. `slot` holds the part of a letter that hangs below its line. */
export interface Quay {
  y: number;
  z: number;
  em: number;
  front: number;
  slot?: { back: number; near: [number, number]; far: [number, number] };
  /**
   * The row's own coordinates: where they start in the scene, and how much larger things are there. In them
   * every row is the same: its letters stand at y = 0 and z = 0 and are as large as those of the lowest.
   */
  origin: Vector3;
  grow: number;
  /** The slot's sides at the quay's edge, in the row's own coordinates. */
  gap?: [number, number];
  /** What stands behind its letters is this far back, in the row's own coordinates. */
  behind: number;
  /** The crew can get there. */
  open: boolean;
}
export interface Site {
  layout: Layout;
  lens: ShiftLens;
  em: number;
  quays: Quay[];
  letters: Placed[];
  /** The full stop's place: where the finished room goes. */
  stop: Vector3;
  /** The lock's walls: the right side of the left one, the left side of the right one, and their backs. */
  left: number;
  right: number;
  back: number;
  /** Where the gate's halves begin, meet and end. */
  gate: [number, number, number];
  /** The barge's place on the water while it waits. */
  berth: Vector3;
}

export const WIDE = 40;
/** The pier on the right is this deep. */
export const PIER = 1.1;
/** The deck of the barge, over the water, in the barge's own units. */
export const DECK = 0.138;

export function survey(layout: Layout, frame = layout.plate): Site {
  const { baselines, size, unit, water, gate, edge, apart, terraces } = layout; // prettier-ignore
  const lens = new ShiftLens({ ...layout, floor: Math.max(...baselines), frame }); // prettier-ignore
  const em = size / unit;
  const quays = baselines.map((baseline, line): Quay => {
    const z = (line - baselines.length + 1) * apart * em;
    const y = lens.point(0, baseline, z).y;
    const lowest = line === baselines.length - 1;
    const open = lowest || !!terraces;
    // A quay above eye level ends right at its letters, or its edge would hide their feet.
    const above = y > lens.camera.position.y;
    const own = size / lens.scale(z);
    const grow = own / em;
    const front = z + (open ? edge * grow : (above ? 0.02 : 0.145) * em);
    const origin = new Vector3(lens.camera.position.x * (1 - grow), y, z);
    const row = { y, z, em: own, front, origin, grow, open, behind: -Infinity };
    const tail = layout.letters.find(([char, at]) => at === line && char in TAILS); // prettier-ignore
    if (!tail) return row;
    // The slot's sides follow the lines of sight, so on the page it drops straight down.
    const back = z - 0.27 * em;
    const at = (depth: number) =>
      TAILS[tail[0]]!.map((x) => lens.point(tail[2] + x * size, 0, depth).x) as [number, number]; // prettier-ignore
    const near = at(front);
    const gap = near.map((x) => (x - origin.x) / grow) as [number, number];
    return { ...row, slot: { back, near, far: at(back) }, gap };
  });
  // The wall of one terrace stands behind the letters of the next.
  quays.forEach((quay, k) => {
    const upper = quays[k - 1];
    if (upper?.open) quay.behind = (upper.front - quay.z) / quay.grow;
  });
  const letters = layout.letters.map(([char, line, x]): Placed => {
    const { z, em: size, origin, grow } = quays[line]!;
    const foot = lens.point(x, baselines[line]!, z);
    const at = foot.clone().sub(origin).divideScalar(grow);
    return { char, line, em, at, foot, size };
  });
  const last = letters.find(({ char }) => char === '.');
  const stop = last
    ? last.foot.clone().add(new Vector3(0.1216 * last.size, 0, -0.12 * em))
    : new Vector3();
  const across = (px: number) => lens.point(px, 0, gate.z).x;
  return {
    layout,
    lens,
    em,
    quays,
    letters: letters.filter((letter) => letter !== last),
    stop,
    left: across(gate.from) - 0.04,
    right: across(gate.to) + 0.04,
    back: gate.z + 0.2,
    gate: [across(gate.from), across(gate.meet), across(gate.to)],
    berth: lens.ground(...layout.barge.at, water + DECK * layout.scale).setY(water), // prettier-ignore
  };
}
