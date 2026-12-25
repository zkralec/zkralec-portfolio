/**
 * Which part of its way each thread of the ribbon is on, for every place the page can be scrolled to.
 * Plain numbers, no DOM and no clock.
 *
 * A thread is a repo's ring. Scrolling pays it out at the ring's right side, where a ring that turns
 * clockwise moves straight down, like thread off a spool: what is still on the ring keeps its circle
 * and its spacing, and only slides along. Off the ring it runs down the route, and at Contact it
 * winds onto the closing Eye the same way in reverse. Scrolling down only ever moves a thread
 * forward, so nothing swims backwards unless the visitor scrolls back up.
 *
 * Where a thread has a poster slot to fill, its track has a loop: the thread winds onto it, closes,
 * keeps turning, and later unwinds and catches up.
 */
import type { End, Loop, Route } from './ribbon-route.ts';

const TAU = 2 * Math.PI;
const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));
const mix = (a: number, b: number, share: number) => a + (b - a) * share;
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
  route: Pick<Route, 'points' | 'count' | 'step' | 'exit' | 'entry' | 'loops'>;
  /** Where the threads are if each has a way of its own: see River in ribbon-river.ts. */
  streams?: Float32Array;
  /** The Eye's radius and where its picture ends, in CSS pixels. */
  eye: { radius: number; bottom: number };
  closing: { radius: number; hole: number };
  /** The Eye's hole and rim, in disc radii. */
  band: [number, number];
  /** The height of the screen, and the farthest the page scrolls. */
  view: number;
  most: number;
  /** The middle radius of each thread's ring in the Eye, in disc radii. */
  middles: number[];
}

export interface ThreadPose {
  /** Where the part that is on its way starts and ends along the track, in CSS pixels. */
  tail: number;
  head: number;
  /** The share of the thread that has left the Eye, and the share that has reached the closing Eye. */
  out: number;
  wound: number;
  /**
   * How closely particles sit where they leave the Eye, next to the rest of the way: 1 is evenly
   * spread, less is closer. Negative is the same at the closing Eye.
   */
  lean: number;
  /** How far the thread has spread out evenly instead, 0 to 1. */
  even: number;
  /** 1 while the thread is a closed ring in a poster slot. */
  closed: number;
}

/** The last ring is empty once this share of the hero has scrolled by. */
const EMPTY_BY = 0.72;
/** How much of that the outermost ring is ahead of the innermost. */
const LEAD = 0.2;
/** How far past the screen's edges a thread reaches at least, in screens. */
const REACH = { ahead: 1.35, behind: 0.35 };
/** The closing Eye winds up over the last of the page: this many screens of scrolling. */
const WIND = 0.74;
/** Pixels of scroll between two entries of a table. */
const GRID = 8;

/** The first and the last bit of the route a thread has to cover, evened out into steady speeds. */
function body(
  { route, view, most }: MotionInput,
  /** How far down the page the route is at a sample. */
  y: (sample: number) => number,
) {
  const { count, step } = route;
  const reach = 0.5 * view;
  const steps = Math.ceil((most + 2 * reach) / GRID) + 1;
  const first = new Float64Array(steps);
  const last = new Float64Array(steps).fill((count - 1) * step);
  // Entry k is for a scroll of k * GRID - reach. Each value is the mean of what the scrolls up to
  // half a screen away need, so it's never less than what the nearest of them does.
  let i = 0;
  for (let k = 0; k < steps; k++) {
    const scroll = k * GRID - reach;
    while (i < count - 1 && y(i) < scroll - (REACH.behind + 0.5) * view) i++;
    first[k] = i * step;
  }
  i = count - 1;
  for (let k = steps - 1; k >= 0; k--) {
    const scroll = k * GRID - reach;
    while (i > 0 && y(i) > scroll + (REACH.ahead + 0.5) * view) i--;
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

/**
 * The route's length that a full turn of a ring takes, if particles keep their spacing where they
 * change over. Threads at the edge of the ribbon cover more ground there than its middle does.
 */
const turnOf = (radius: number, across: number, { inner, outer }: End) => {
  const middle = (inner + outer) / 2;
  return (TAU * radius * middle) / (middle + (across * (outer - inner)) / 2);
};

export function ribbonMotion(input: MotionInput) {
  const { route, streams, eye, closing, band, view, most, middles } = input;
  const { points, count } = route;
  const ribbon = body(input, (i) => points[i * 2 + 1]);
  const bodies = middles.map((_, k) =>
    streams ? body(input, (i) => streams[(k * count + i) * 4 + 1]) : ribbon,
  );
  const end = (route.count - 1) * route.step;
  const loops = new Map<number, Loop>(
    route.loops.map((loop) => [loop.ring, loop]),
  );
  const emptyBy = EMPTY_BY * eye.bottom;
  const lead = LEAD * emptyBy;
  // Closed just before the page ends, so the last few pixels of scroll show it whole.
  const windBy = most - Math.min(24, 0.03 * view);
  const windFrom = Math.max(emptyBy + 0.5 * view, windBy - WIND * view);
  const lag = LEAD * (windBy - windFrom);
  const threads = middles.map((middle) => {
    const place = clamp((middle - band[0]) / (band[1] - band[0]), 0, 1);
    const across = 2 * place - 1;
    return {
      /** 0 for the innermost ring, 1 for the outermost. */
      place,
      turn: turnOf(middle * eye.radius, across, route.exit),
      closingTurn: turnOf(
        mix(closing.hole, 1, place) * closing.radius,
        across,
        route.entry,
      ),
    };
  });

  /** Without its loop, if it has one. */
  const free = (thread: number, scroll: number) => {
    const { place, turn, closingTurn } = threads[thread];
    const { first, last } = bodies[thread];
    const starts = lead * (1 - place);
    const out = ramp((scroll - starts) / (emptyBy - lead));
    const windStarts = windFrom + lag * place;
    const wound = ramp((scroll - windStarts) / (windBy - windFrom - lag));

    // The front is ahead of the screen as soon as the thread is under way.
    const paid = turn * out;
    const front = last(scroll);
    let head = Math.min(
      end,
      paid + smooth(out / 0.22) * Math.max(0, front - paid),
    );
    head = mix(head, end, smooth((scroll - windFrom) / (0.5 * view) + 1));
    let tail = out < 1 ? 0 : first(scroll);
    let even = smooth((scroll - starts - emptyBy + lead) / (0.5 * view));
    let lean = Math.min(1, paid / Math.max(1, head - tail));

    const gathering = smooth((scroll - windFrom) / (0.4 * view) + 1);
    if (gathering > 0) {
      even = 1 - gathering;
      const rest = mix(end - tail, closingTurn, wound);
      if (wound > 0) tail = end - (1 - wound) * rest;
      lean = -Math.min(
        1,
        (closingTurn * (1 - wound)) / Math.max(1, end - tail),
      );
    }
    return { tail, head, out, wound, lean, even };
  };

  return {
    loops,
    /** The route's length. */
    end,
    /** Per thread: how much of the route a full turn on its ring takes, in either Eye. */
    threads,

    pose(thread: number, scroll: number): ThreadPose {
      const base = free(thread, scroll);
      const loop = loops.get(thread);
      if (!loop) return { ...base, closed: 0 };

      const around = TAU * loop.radius;
      const outer = loop.radius + loop.band / 2;
      // It winds up as its card comes into view, and lets go once the ring has left the screen.
      const winds = loop.y - outer - 0.9 * view;
      const winding = smooth((scroll - winds) / (loop.y - 0.62 * view - winds));
      const letsGo = Math.min(0.7, 0.25 + (0.5 * around) / view) * view;
      const leaves = smooth((scroll - loop.y - outer) / letsGo);
      let head = Math.min(base.head, loop.at) + winding * around;
      let tail = mix(base.tail, loop.at, winding);
      let closed = smooth(20 * winding - 19);
      if (leaves > 0) {
        tail = mix(tail, Math.max(base.tail, loop.at) + around, leaves);
        head = mix(head, Math.max(base.head, loop.at) + around, leaves);
        closed *= 1 - smooth(20 * leaves);
      }
      return {
        ...base,
        tail,
        head,
        lean:
          base.lean < 0
            ? base.lean
            : Math.min(
                1,
                (threads[thread].turn * base.out) / Math.max(1, head - tail),
              ),
        even: base.lean < 0 ? base.even : Math.max(base.even, winding),
        closed,
      };
    },
  };
}
export type RibbonMotion = ReturnType<typeof ribbonMotion>;

/** How far along its free part the particle at a share of it has come, 0 to 1. As in the shader. */
export function spacing(share: number, lean: number, even: number) {
  const y = clamp(share, 0, 1);
  const from = (t: number) => t * (Math.abs(lean) + (1 - Math.abs(lean)) * t);
  return mix(lean < 0 ? 1 - from(1 - y) : from(y), y, even);
}
