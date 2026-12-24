/**
 * How the hero's particles move, as plain numbers: when each one arrives, where it comes from, and
 * how fast its ring turns. No DOM, clock or Math.random, so a load-in plays the same way every
 * time. The canvas on /lab/hero-motion interpolates these arrays; so could any other renderer.
 *
 * Everything moves in polar coordinates around the disc's center and stays between its hole and
 * its rim. The hero's text sits outside that band, so no motion here can run into it. And everything
 * moves clockwise, the way the rings turn, or not at all: no load-in may start a particle ahead of
 * its place.
 */
import type { ArchiveForm, ParticleArrays } from './archive-form.ts';
import { random, type Row } from './archive.ts';
import { projector, type Crop } from './hero-views.ts';

/** The first is the one chosen for the hero; the others stay for comparison. */
export const loadIns = {
  timeline: {
    title: 'Timeline',
    description:
      'Commits set off in the order I made them, in whichever ring they belong to. Each star runs forward along its ring and lays its lines behind it.',
  },
  spiral: {
    title: 'Spiral',
    description:
      'Commits light up one at a time along a spiral, from the outer rings to the inner one, at a steady pace. When the last ring closes, the disc flashes and swells once.',
  },
  sort: {
    title: 'Sort',
    description:
      'Every line starts out mixed together, then they all sort themselves into one ring per repo.',
  },
} as const;
export type LoadInName = keyof typeof loadIns;

const TAU = Math.PI * 2;
const SLOTS = 2 ** 20;

/** One set of particles in polar coordinates, index-aligned with the form's arrays. */
export interface PolarArrays {
  count: number;
  /** Radius and angle (radians, clockwise from 12 o'clock) per particle. */
  rest: Float32Array;
  /** Radians per second its ring turns, clockwise. */
  speed: Float32Array;
  /** Index into the form's stars: the star itself, or the commit a line belongs to. */
  commit: Uint16Array;
}

export interface PolarForm {
  lines: PolarArrays;
  stars: PolarArrays;
  /** Index into the form's rings, per star. */
  ring: Uint8Array;
}

/** Seconds the innermost ring takes to go around once. */
export const INNER_TURN = 240;

/** Radians per second at a radius: like planets, rings nearer the center go around faster. */
export const turnSpeed = (radius: number, innermost: number) =>
  (TAU / INNER_TURN) * (innermost / radius) ** 1.5;

/** The form's rest pose in polar coordinates. `rows` are the ones the form was made from. */
export function polarForm(form: ArchiveForm, rows: Row[]): PolarForm {
  const ringOfRepo = new Map(form.rings.map((ring, i) => [ring.repo, i]));
  const ring = Uint8Array.from(rows, (row) => ringOfRepo.get(row[2])!);
  const middle = form.rings.map(({ inner, outer }) => (inner + outer) / 2);
  const speeds = middle.map((radius) => turnSpeed(radius, middle[0]));

  const polar = (set: ParticleArrays, commitOf: (i: number) => number) => {
    const out: PolarArrays = {
      count: set.count,
      rest: new Float32Array(set.count * 2),
      speed: new Float32Array(set.count),
      commit: new Uint16Array(set.count),
    };
    for (let i = 0; i < set.count; i++) {
      const x = set.positions[i * 3];
      const y = set.positions[i * 3 + 1];
      out.rest[i * 2] = Math.hypot(x, y);
      out.rest[i * 2 + 1] = (Math.atan2(x, y) + TAU) % TAU;
      out.commit[i] = commitOf(i);
      out.speed[i] = speeds[ring[out.commit[i]]];
    }
    return out;
  };

  // Lines are stored in commit order, so the commit only ever moves forward.
  let current = 0;
  const seedOf = (id: number) => Math.floor(id / SLOTS);
  return {
    stars: polar(form.stars, (i) => i),
    lines: polar(form.lines, (i) => {
      const seed = seedOf(form.lines.ids[i]);
      while (seedOf(form.stars.ids[current]) !== seed) current++;
      return current;
    }),
    ring,
  };
}

// ------------------------------------------------------------------------------------------ Pace

/** The pace starts at this share of its full speed and reaches it in so many seconds. */
const FIRST_SPEED = 0.3;
const SPEED_UP = 1.5;

/**
 * When a load-in gets to a point in its work, in seconds. It speeds up briefly, then keeps one
 * steady pace: whatever gets `work` done in `length` seconds, but never less than `least` a second,
 * so a view with little in it finishes sooner instead of crawling.
 */
export function pace(work: number, length: number, least: number) {
  const headStart = ((1 - FIRST_SPEED) * SPEED_UP) / 2;
  const speed = Math.max(least, work / (length - headStart));
  const atFullSpeed = speed * (SPEED_UP - headStart);
  // While speeding up, work done is speed * (FIRST_SPEED * t + gain * t ** 2).
  const gain = (1 - FIRST_SPEED) / (2 * SPEED_UP);
  return (done: number) =>
    done >= atFullSpeed
      ? done / speed + headStart
      : (Math.sqrt(FIRST_SPEED ** 2 + (4 * gain * done) / speed) -
          FIRST_SPEED) /
        (2 * gain);
}

// -------------------------------------------------------------------------------------- Load-ins

/** The part of the disc a visitor can see, in CSS pixels. */
export interface Stage {
  crop: Crop;
  /** The disc's center on the stage, and its radius. */
  x: number;
  y: number;
  radius: number;
  width: number;
  height: number;
}

export interface LoadIn {
  lines: Arrivals;
  stars: Arrivals;
  /** Whether particles wait at their starting points in plain sight, or appear as they set off. */
  waitsInView: boolean;
  /** Seconds until everything is at rest. */
  length: number;
  /** Seconds until the disc pulses once, to say it's complete. Only the spiral does. */
  finale?: number;
}

export interface Arrivals {
  /** Where each particle starts: its radius, and its angle relative to its rest angle, never ahead. */
  from: Float32Array;
  /** Seconds into the load-in at which it sets off. */
  start: Float32Array;
  /** Seconds it takes from there to its rest position: one number if they all take as long. */
  travel: Float32Array | number;
  /**
   * How it slows down into its place: the share of its way that is left is the share of its time
   * that is left, to this power.
   */
  slowing: number;
}

/** Stars glide, so the longest runs keep an even speed. Lines are quick to leave and slow to settle. */
const SLOWING = { lines: 4, stars: 2 };

/** How long the spiral may take to close its last ring, and the timeline to land its last star. */
const SPIRAL_LENGTH = 8.5;
const TIMELINE_LENGTH = 7;
/** The least of the disc's radius one lap of the spiral covers: thin rings share a lap. */
const LAP_WIDTH = 0.055;
/** A lap of visible ring is as much work as this many commits, which keeps the sweep steady. */
const LAP_WORK = 320;
/** How long the closing pulse takes to die away. */
export const FINALE_LENGTH = 1.1;
/** How finely the spiral checks which parts of a ring are on screen. */
const BINS = 256;

export function loadIn(
  name: LoadInName,
  form: ArchiveForm,
  polar: PolarForm,
  stage: Stage,
): LoadIn {
  const project = projector(stage.crop);
  const visible = (radius: number, angle: number) => {
    const at = project(radius * Math.sin(angle), radius * Math.cos(angle));
    const x = stage.x + at.x * stage.radius;
    const y = stage.y + at.y * stage.radius;
    return x >= 0 && y >= 0 && x <= stage.width && y <= stage.height;
  };
  const make = { spiral, timeline, sort }[name];
  return make(form, polar, visible);
}

type Make = (
  form: ArchiveForm,
  polar: PolarForm,
  visible: (radius: number, angle: number) => boolean,
) => LoadIn;

const arrivals = <Travel extends Arrivals['travel']>(
  count: number,
  travel: Travel,
  slowing: number,
) => ({
  from: new Float32Array(count * 2),
  start: new Float32Array(count),
  travel,
  slowing,
});

/** A particle's own random numbers, apart from the ones its rest position uses. */
const noise = (id: number, stream: number) =>
  random(Math.floor(id / SLOTS) ^ 0x5bd1e995, id % SLOTS, stream);

const finish = (
  lines: Arrivals,
  stars: Arrivals,
  waitsInView = false,
): LoadIn => {
  let length = 0;
  for (const { start, travel } of [lines, stars])
    for (let i = 0; i < start.length; i++)
      length = Math.max(
        length,
        start[i] + (typeof travel === 'number' ? travel : travel[i]),
      );
  return { lines, stars, waitsInView, length };
};

/**
 * The spiral's laps, outermost first, as indexes into the form's rings. Thin neighbors share a lap,
 * so every lap covers a similar slice of the disc. The innermost ring always closes on its own.
 */
export function spiralLaps(rings: ArchiveForm['rings']): number[][] {
  const laps: number[][] = [];
  let width = Infinity;
  for (let ring = rings.length - 1; ring > 0; ring--) {
    if (width >= LAP_WIDTH) {
      laps.push([]);
      width = 0;
    }
    laps.at(-1)!.push(ring);
    width += rings[ring].outer - rings[ring].inner;
  }
  // A sliver left over before the last ring joins the lap outside it.
  if (width < LAP_WIDTH / 2 && laps.length > 1)
    laps.at(-2)!.push(...laps.pop()!);
  return [...laps, [0]];
}

/**
 * One path winds clockwise from the outer rim to the hole, and everything lights up as the path
 * reaches it, one visible commit at a time. When the last ring closes, the disc pulses once.
 */
const spiral: Make = (form, polar, visible) => {
  const { rings } = form;
  const { stars, lines, ring } = polar;
  const laps = spiralLaps(rings);
  const lapOf = new Uint8Array(rings.length);
  laps.forEach((lap, i) => lap.forEach((each) => (lapOf[each] = i)));
  /** Position on the path, in laps from its start. */
  const pathOf = (commit: number, angle: number) =>
    lapOf[ring[commit]] + angle / TAU;

  // Visible path covered so far, at each bin's start.
  const covered = new Float64Array(laps.length * BINS + 1);
  for (let bin = 0; bin < laps.length * BINS; bin++) {
    const lap = laps[Math.floor(bin / BINS)];
    const middle = (rings[lap[0]].outer + rings[lap.at(-1)!].inner) / 2;
    const angle = (((bin % BINS) + 0.5) / BINS) * TAU;
    covered[bin + 1] = covered[bin] + (visible(middle, angle) ? 1 / BINS : 0);
  }
  const coveredAt = (path: number) => {
    const at = Math.min(path * BINS, covered.length - 1);
    const bin = Math.min(Math.floor(at), covered.length - 2);
    return covered[bin] + (covered[bin + 1] - covered[bin]) * (at - bin);
  };

  const stops: number[] = [];
  for (let i = 0; i < stars.count; i++)
    if (visible(stars.rest[i * 2], stars.rest[i * 2 + 1]))
      stops.push(pathOf(i, stars.rest[i * 2 + 1]));
  stops.sort((a, b) => a - b);
  /** Commits passed at a point on the path, counting partway from one to the next. */
  const passed = (path: number) => {
    let [low, high] = [0, stops.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (stops[middle] <= path) low = middle + 1;
      else high = middle;
    }
    const before = low ? stops[low - 1] : 0;
    const after = stops[low] ?? laps.length;
    return low + (after > before ? (path - before) / (after - before) : 0);
  };

  const work = (path: number) => passed(path) + LAP_WORK * coveredAt(path);
  const time = pace(work(laps.length), SPIRAL_LENGTH, 60);

  const out = {
    lines: arrivals(lines.count, 0.9, SLOWING.lines),
    stars: arrivals(stars.count, 0.9, SLOWING.stars),
  };
  for (let i = 0; i < stars.count; i++) {
    out.stars.from[i * 2] = stars.rest[i * 2];
    out.stars.start[i] = time(work(pathOf(i, stars.rest[i * 2 + 1])));
  }
  const rim = rings.at(-1)!.outer;
  for (let i = 0; i < lines.count; i++) {
    const [radius, angle] = lines.rest.subarray(i * 2, i * 2 + 2);
    const id = form.lines.ids[i];
    // A short fall inward and forward, the way the spiral itself runs.
    out.lines.from[i * 2] = Math.max(
      radius,
      Math.min(rim, radius + 0.05 * noise(id, 0)),
    );
    out.lines.from[i * 2 + 1] = -0.16 * noise(id, 1);
    out.lines.start[i] =
      time(work(pathOf(lines.commit[i], angle))) + 0.15 * noise(id, 2);
  }
  // The pulse starts as the last star lands: any later reads as lag.
  const finale = time(work(stops.at(-1) ?? laps.length));
  const load = finish(out.lines, out.stars);
  return {
    ...load,
    finale,
    length: Math.max(load.length, finale + FINALE_LENGTH),
  };
};

/** Seconds a star takes along its commit's stretch of ring: the shortest stretch, and a full lap. */
const RUN = [0.6, 1.6];
/** The least a star moves, and the most a line is carried along after its star let go, in radians. */
const LEAST_RUN = 0.03;
const CARRY = 0.02;
/** Seconds a line takes to come to rest in the star's wake. */
const LINE_SETTLE = 0.5;
/** A star's clearing presses some of its lines past it, by less than this many radians. */
const PRESSED = 0.05;

/**
 * Commits in the order they were made, one visible one at a time. A star closes its commit's
 * stretch of ring, so it starts where that stretch does and runs clockwise to its place, letting go
 * of each line as it passes the line's own place. The lines then fan out across the ring.
 */
const timeline: Make = (_form, polar, visible) => {
  const { stars, lines } = polar;
  let seen = 0;
  const turn = Array.from({ length: stars.count }, (_, i) =>
    visible(stars.rest[i * 2], stars.rest[i * 2 + 1]) ? seen++ : seen,
  );
  const time = pace(seen, TIMELINE_LENGTH, 12);

  /** How far behind its star a line rests. The few pressed past their star are below zero. */
  const behind = (line: number) => {
    const back =
      (stars.rest[lines.commit[line] * 2 + 1] -
        lines.rest[line * 2 + 1] +
        TAU) %
      TAU;
    return back > TAU - PRESSED ? back - TAU : back;
  };
  const run = new Float32Array(stars.count).fill(LEAST_RUN);
  for (let i = 0; i < lines.count; i++) {
    const star = lines.commit[i];
    run[star] = Math.max(run[star], behind(i));
  }

  const out = {
    lines: arrivals(lines.count, LINE_SETTLE, SLOWING.lines),
    stars: arrivals(stars.count, new Float32Array(stars.count), SLOWING.stars),
  };
  for (let i = 0; i < stars.count; i++) {
    out.stars.from[i * 2] = stars.rest[i * 2];
    out.stars.from[i * 2 + 1] = -run[i];
    out.stars.start[i] = time(turn[i]);
    // By the root of its length: a long run takes longer, and is still the faster one.
    out.stars.travel[i] = RUN[0] + (RUN[1] - RUN[0]) * Math.sqrt(run[i] / TAU);
  }
  for (let i = 0; i < lines.count; i++) {
    const star = lines.commit[i];
    const back = behind(i);
    out.lines.from[i * 2] = stars.rest[star * 2];
    out.lines.from[i * 2 + 1] = Math.min(-Math.min(CARRY, run[star] / 2), back);
    // When the star passes the line's place, by the way stars slow down.
    const left =
      Math.min(1, Math.max(0, back / run[star])) ** (1 / SLOWING.stars);
    out.lines.start[i] =
      out.stars.start[star] + out.stars.travel[star] * (1 - left);
  }
  return finish(out.lines, out.stars);
};

/** Everything at once, from an even mix of all rings to its own. */
const sort: Make = (form) => {
  const inner = form.rings[0].inner;
  const outer = form.rings.at(-1)!.outer;
  const mix = (set: ParticleArrays) => {
    const out = arrivals(set.count, 2.8, SLOWING.lines);
    for (let i = 0; i < set.count; i++) {
      const id = set.ids[i];
      // Even by area, so the mix has no denser middle.
      out.from[i * 2] = Math.sqrt(
        inner ** 2 + (outer ** 2 - inner ** 2) * noise(id, 0),
      );
      out.from[i * 2 + 1] = -(0.9 + 1.4 * noise(id, 1));
      out.start[i] = 0.4 + 0.9 * noise(id, 2);
    }
    return out;
  };
  return finish(mix(form.lines), mix(form.stars), true);
};
