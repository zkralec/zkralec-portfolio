/**
 * Which part of its way each thread of the ribbon is on, for every place the page can be scrolled to.
 * Plain numbers, no DOM and no clock.
 *
 * A thread is a repo's ring cut open. It lies on its track from a tail to a head, with its particles
 * spread evenly in between. Scrolling down only ever moves tails and heads forward, so nothing swims
 * backwards unless the visitor scrolls back up. Where a thread has a ring to fill, its track has a
 * loop: the thread winds onto it, closes, keeps turning, and later unwinds and catches up.
 */
import type { Loop, Route } from './ribbon-route.ts';

const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));
const mix = (a: number, b: number, share: number) => a + (b - a) * share;
const smooth = (value: number) => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};

export interface MotionInput {
  route: Route;
  /** The Eye's radius and where its picture ends, in CSS pixels. */
  eye: { radius: number; bottom: number };
  /** The height of the screen, and the farthest the page scrolls. */
  view: number;
  most: number;
  /** The middle radius of each thread's ring in the Eye, in disc radii. */
  middles: number[];
}

export interface ThreadPose {
  /** Where the thread starts and ends along its own track, in CSS pixels. */
  tail: number;
  head: number;
  /** 1 while the thread is a closed ring, 0 while it has two ends. */
  closed: number;
}

/** The ring is flat once this share of the hero has scrolled by. */
const FLAT_BY = 0.62;
/** Pixels of scroll between two entries of a table. */
const GRID = 8;

/** The first and the last bit of the route on screen, evened out into two steady speeds. */
function body({ route, view, most }: MotionInput) {
  const { points, count, step } = route;
  const reach = 0.5 * view;
  const steps = Math.ceil((most + 2 * reach) / GRID) + 1;
  const first = new Float64Array(steps);
  const last = new Float64Array(steps).fill((count - 1) * step);
  // Entry k is for a scroll of k * GRID - reach.
  let i = 0;
  for (let k = 0; k < steps; k++) {
    while (i < count - 1 && points[i * 2 + 1] < k * GRID - 2 * reach) i++;
    first[k] = i * step;
  }
  i = count - 1;
  for (let k = steps - 1; k >= 0; k--) {
    while (i > 0 && points[i * 2 + 1] > k * GRID + view) i--;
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
      return mix(from[k], from[k + 1], at - k);
    };
  };
  return { first: even(first), last: even(last) };
}

export function ribbonMotion(input: MotionInput) {
  const { route, eye, view, middles } = input;
  const { first, last } = body(input);
  const longest = Math.PI * Math.max(...middles) * eye.radius;
  /** Clear of the screen's edge, so no end shows once the ribbon is under way. */
  const spare = 0.16 * view;
  const loops = new Map<number, Loop>(
    route.loops.map((loop) => [loop.ring, loop]),
  );

  return {
    loops,
    /** How far the rings have straightened, 0 to 1. */
    unroll: (scroll: number) => smooth(scroll / (FLAT_BY * eye.bottom)),

    pose(thread: number, scroll: number): ThreadPose {
      // Cut open, a ring reaches as far to either side of its lowest point as it is long.
      const own = Math.PI * middles[thread] * eye.radius;
      const [ownTail, ownHead] = [route.lowest - own, route.lowest + own];
      const under = smooth((scroll - 0.3 * eye.bottom) / (0.95 * eye.bottom));
      const freeTail = first(scroll) - spare;
      const freeHead = Math.max(route.lowest + longest, last(scroll) + spare);
      let tail = mix(ownTail, Math.max(ownTail, freeTail), under);
      let head = mix(ownHead, freeHead, under);
      let closed = 1 - smooth(scroll / 40);

      const loop = loops.get(thread);
      if (loop) {
        const around = 2 * Math.PI * loop.radius;
        const outer = loop.radius + loop.band / 2;
        // It winds up as its card comes into view, and lets go once the ring has left the screen.
        const winds = loop.y - outer - 0.9 * view;
        const winding = smooth(
          (scroll - winds) / (loop.y - 0.56 * view - winds),
        );
        const leaves = smooth((scroll - loop.y - outer) / (0.7 * view));
        const early = Math.max(0, ownHead - loop.at);
        head = Math.max(
          Math.min(head, loop.at + early),
          loop.at + winding * around,
        );
        tail = mix(tail, loop.at, winding);
        closed = Math.max(closed, smooth(20 * winding - 19));
        if (leaves > 0) {
          tail = mix(tail, Math.max(freeTail, loop.at) + around, leaves);
          head = mix(head, Math.max(freeHead, loop.at) + around, leaves);
          closed *= 1 - smooth(20 * leaves);
        }
      }
      return { tail, head, closed };
    },
  };
}
export type RibbonMotion = ReturnType<typeof ribbonMotion>;
