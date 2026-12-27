/** Turns a layout's page pixels into places in the scene, the same ones for the picture and for the crew. */
import { Vector3 } from 'three';
import { TAILS, type Layout } from './layouts';
import { ShiftLens } from './lens';

/** One letter of the headline: its foot's left corner in the scene, and the size of an em there. */
export interface Placed {
  char: string;
  line: number;
  at: Vector3;
  em: number;
  /** Its left edge and baseline on the page. */
  page: [number, number];
}
/** What a line of the headline stands on. `slot` holds the part of a letter that hangs below its line. */
export interface Quay {
  y: number;
  z: number;
  em: number;
  front: number;
  slot?: { back: number; near: [number, number]; far: [number, number] };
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
  const { baselines, size, unit, water, gate, edge } = layout;
  const lens = new ShiftLens({ ...layout, floor: Math.max(...baselines), frame }); // prettier-ignore
  const em = size / unit;
  const quays = baselines.map((baseline, line): Quay => {
    const z = (line - baselines.length + 1) * 0.9 * em;
    const y = lens.point(0, baseline, z).y;
    const lowest = line === baselines.length - 1;
    // A quay above eye level ends right at its letters, or its edge would hide their feet.
    const above = y > lens.camera.position.y;
    const front = z + (lowest ? edge : (above ? 0.02 : 0.145) * em);
    const own = size / lens.scale(z);
    const tail = layout.letters.find(([char, at]) => at === line && char in TAILS); // prettier-ignore
    if (!tail) return { y, z, em: own, front };
    // The slot's sides follow the lines of sight, so on the page it drops straight down.
    const back = z - 0.27 * em;
    const at = (depth: number) =>
      TAILS[tail[0]]!.map((x) => lens.point(tail[2] + x * size, 0, depth).x) as [number, number]; // prettier-ignore
    return { y, z, em: own, front, slot: { back, near: at(front), far: at(back) } }; // prettier-ignore
  });
  const letters = layout.letters.map(([char, line, x]): Placed => {
    const { z, em } = quays[line]!;
    return { char, line, em, at: lens.point(x, baselines[line]!, z), page: [x, baselines[line]!] }; // prettier-ignore
  });
  const last = letters.find(({ char }) => char === '.');
  const stop = last
    ? last.at.clone().add(new Vector3(0.1216 * last.em, 0, -0.12 * em))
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
