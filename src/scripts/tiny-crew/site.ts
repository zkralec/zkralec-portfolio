/** Turns a layout's page pixels into places in the scene, the same ones for the picture and for the crew. */
import { Vector3 } from 'three';
import { TAILS, type Layout, type Lock } from './layouts';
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
  lock?: Basin;
  bays: Bay[];
  /** The right side of the building that tickets come out of. */
  house?: number;
  /** The floodlight on its mast behind the reader: where it is, what it is on, and how strong. */
  flood?: { at: Vector3; to: Vector3; power: number };
  /** The page's y that divides the picture into two parts whose light goes on and off on its own. */
  fold: number;
}
export interface Basin {
  /** The lock's walls: the right side of the left one, the left side of the right one, and their backs. */
  left: number;
  right: number;
  back: number;
  /** Where the gate's halves begin, meet and end. */
  gate: [number, number, number];
  /** The barge's place on the water while it waits. */
  berth: Vector3;
}
/** One team's part of the shed. */
export interface Bay {
  from: number;
  to: number;
  middle: number;
}

export const WIDE = 40;
/** The pier on the right is this deep. */
export const PIER = 1.1;
/** The deck of the barge, over the water, in the barge's own units. */
export const DECK = 0.138;
/** The shed, from the ground up: its doors, the roof over them, its windows, the wall for a name, its top. */
export const SHED = { door: 1.3, canopy: 1.42, sill: 1.52, head: 2.313, sign: 2.36, top: 3.02 }; // prettier-ignore
/** The track along the shed: how far it is from the doors, and half the way between its rails. */
export const TRACK = 1.55;
export const GAUGE = 0.18;
/** The opening where the track comes out of the building: from its back to its front, and its height. */
export const PORTAL = { back: 0.93, front: 2.17, top: 1.5, deep: 3 };

export function survey(layout: Layout, frame = layout.plate): Site {
  const { baselines, size, unit, water, edge, apart, terraces, lock, shed } = layout; // prettier-ignore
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
  const bays = [0, 1, 2].flatMap((k): Bay[] => {
    if (!shed) return [];
    const [from, to] = [k, k + 1].map((i) => lens.point(shed.from + (i * (shed.to - shed.from)) / 3, 0, 0).x) as [number, number]; // prettier-ignore
    return [{ from, to, middle: (from + to) / 2 }];
  });
  const at = lock && basin(lens, lock, water);
  return {
    layout,
    lens,
    em,
    quays,
    letters: letters.filter((letter) => letter !== last),
    stop,
    lock: at,
    bays,
    flood: lock && at ? floodlight(at.berth.clone().setY(water + DECK * lock.scale), 1, 60 * lock.scale) : bays[1] && floodlight(new Vector3(bays[1].middle, 0, 1), 1.75, 220), // prettier-ignore
    house: shed?.house && lens.point(shed.house, 0, edge).x,
    // Between the shed's windows and its doors, or between two lines of the headline.
    fold: shed ? baselines[0]! - SHED.sill * unit : baselines.length > 1 ? baselines[0]! + size * (terraces ? 0.195 : 0.12) : 0, // prettier-ignore
  };
}

/** From the upper right behind the reader, `far` times as far away as it is from the barge. */
export const MAST = new Vector3(2.7, 3.7, 3.3);
function floodlight(to: Vector3, far: number, power: number) {
  return { to, at: to.clone().addScaledVector(MAST, far), power };
}

function basin(
  lens: ShiftLens,
  { gate, barge, scale }: Lock,
  water: number,
): Basin {
  const across = (px: number) => lens.point(px, 0, gate.z).x;
  return {
    left: across(gate.from) - 0.04,
    right: across(gate.to) + 0.04,
    back: gate.z + 0.2,
    gate: [across(gate.from), across(gate.meet), across(gate.to)],
    berth: lens.ground(...barge.at, water + DECK * scale).setY(water),
  };
}
