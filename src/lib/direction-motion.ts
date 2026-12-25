/**
 * Which part of its way each thread of /lab/direction is on, for every place the page can be scrolled
 * to. Plain numbers, no DOM and no clock.
 *
 * A thread is a repo's ring in the Eye. Scrolling pays it out where the ring moves down the page, like
 * thread off a spool: what is still on the ring keeps its circle and only slides along. Off the ring it
 * runs down the path. Scrolling down only ever moves a thread forward, so nothing swims backwards
 * unless the visitor scrolls back up.
 */
import type { Path } from './direction-path.ts';

const TAU = 2 * Math.PI;
const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));
const smooth = (value: number) => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};
/** From 0 to 1 at one speed, after a soft start. */
const ramp = (value: number) => {
  const soft = 0.2;
  const t = clamp(value, 0, 1);
  return (t < soft ? (t * t) / (2 * soft) : t - soft / 2) / (1 - soft / 2);
};

export interface MotionInput {
  path: Pick<Path, 'page' | 'count' | 'step'>;
  /** The Eye is empty once this much has scrolled by, in CSS pixels. */
  empties: number;
  /** The share of each thread that is on its way before anyone scrolls. None, if this is left out. */
  rest?: number[];
  /** The height of the screen, and the farthest the page scrolls. */
  view: number;
  most: number;
  /** The middle radius of each thread's ring, in CSS pixels, innermost first. */
  radii: number[];
}

export interface ThreadPose {
  /** Where the part that is on its way starts and ends along the path, in CSS pixels. */
  tail: number;
  head: number;
  /** The share of the thread that has left the Eye. */
  out: number;
  /**
   * How closely particles sit where they leave the Eye, next to the rest of the way: 1 is evenly
   * spread, less is closer.
   */
  lean: number;
  /** How far the thread has spread out evenly instead, 0 to 1. */
  even: number;
}

/** How much of the way to an empty Eye the outermost ring is ahead of the innermost. */
const LEAD = 0.24;
/** How far past the screen's edges a thread reaches at least, in screens. */
const REACH = { ahead: 0.55, behind: 0.3 };
/** Pixels of scroll between two entries of a table. */
const GRID = 8;

/** The first and the last bit of the path the threads have to cover, evened out into steady speeds. */
function cover({ path, view, most }: MotionInput) {
  const { count, step, page } = path;
  const reach = 0.5 * view;
  const steps = Math.ceil((most + 2 * reach) / GRID) + 1;
  const first = new Float64Array(steps);
  const last = new Float64Array(steps).fill((count - 1) * step);
  // Entry k is for a scroll of k * GRID - reach. Each value becomes the mean of what the scrolls up to
  // half a screen away need, so it's never less than what the nearest of them does.
  let i = 0;
  for (let k = 0; k < steps; k++) {
    const scroll = k * GRID - reach;
    while (i < count - 1 && page[i] < scroll - (REACH.behind + 0.5) * view) i++;
    first[k] = i * step;
  }
  i = count - 1;
  for (let k = steps - 1; k >= 0; k--) {
    const scroll = k * GRID - reach;
    while (i > 0 && page[i] > scroll + (REACH.ahead + 1.5) * view) i--;
    last[k] = i * step;
  }
  const half = Math.round(reach / 2 / GRID);
  const even = (values: Float64Array) => {
    let from = values;
    for (let time = 0; time < 2; time++) {
      const sums = new Float64Array(from.length + 1);
      for (let k = 0; k < from.length; k++) sums[k + 1] = sums[k] + from[k];
      from = from.map((_, k) => {
        const [a, b] = [Math.max(0, k - half), Math.min(steps, k + half + 1)];
        return (sums[b] - sums[a]) / (b - a);
      });
    }
    return (scroll: number) => {
      const at = clamp((scroll + reach) / GRID, 0, steps - 1.001);
      const k = Math.floor(at);
      return from[k] + (from[k + 1] - from[k]) * (at - k);
    };
  };
  return { first: even(first), last: even(last) };
}

export function threadMotion(input: MotionInput) {
  const { path, empties, rest, view, radii } = input;
  const { first, last } = cover(input);
  const end = (path.count - 1) * path.step;
  const lead = LEAD * empties;
  return (thread: number, scroll: number): ThreadPose => {
    const place = radii.length > 1 ? thread / (radii.length - 1) : 1;
    const starts = lead * (1 - place);
    const before = rest?.[thread] ?? 0;
    const out =
      before + (1 - before) * ramp((scroll - starts) / (empties - lead));
    // The front is ahead of the screen as soon as the thread is under way.
    const paid = TAU * radii[thread] * out;
    const front = last(scroll);
    const head = Math.min(
      end,
      paid + smooth(out / 0.3) * Math.max(0, front - paid),
    );
    const tail = out < 1 ? 0 : first(scroll);
    return {
      tail,
      head,
      out,
      lean: Math.min(1, paid / Math.max(1, head - tail)),
      even: smooth((scroll - starts - empties + lead) / (0.5 * view)),
    };
  };
}
export type ThreadMotion = ReturnType<typeof threadMotion>;

/** How far along its free part the particle at a share of it has come, 0 to 1. As in the shader. */
export function spacing(share: number, lean: number, even: number) {
  const y = clamp(share, 0, 1);
  const near = y * (lean + (1 - lean) * y);
  return near + (y - near) * even;
}

// ----------------------------------------------------------------------------------- The chart

/** A stretch of the chart that runs at one speed: from a date to a date, over so much of its length. */
export interface Scale {
  /** Shares of the archive's time, and of the chart's length, at the end of each stretch. */
  time: number[];
  length: number[];
}

/** Where on the chart a date is, both as shares. */
export const onChart = ({ time, length }: Scale, at: number) =>
  between(time, length, at);
function between(from: number[], to: number[], at: number) {
  let i = 1;
  while (i < from.length - 1 && at > from[i]) i++;
  const share = clamp(
    (at - from[i - 1]) / Math.max(1e-9, from[i] - from[i - 1]),
    0,
    1,
  );
  return to[i - 1] + (to[i] - to[i - 1]) * share;
}
