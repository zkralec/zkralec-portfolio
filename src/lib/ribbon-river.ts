/**
 * The river at /lab/ribbon: the ribbon comes apart under the headline, and every thread finds its own
 * way down the page, around the text like water around stones, until they meet again at Contact.
 *
 * It is worked out as slow water. The page is a grid that lets water through everywhere but at the
 * text and the rings. It enters at the right side of the Eye, leaves at the right side of the closing
 * one, and each thread keeps a fixed share of it on its left. So threads never cross, never touch a
 * stone and never run uphill. Only a thread with a ring in a slot leaves its place for it, and swims
 * back behind the others afterwards. Plain numbers, no DOM and no clock.
 */
import {
  hangFrom,
  obstacles,
  sizesFor,
  type Box,
  type Loop,
  type PageLayout,
  type Route,
} from './ribbon-route.ts';

/** What differs from the route: where the threads are, and what hangs there. */
export interface River extends Pick<
  Route,
  'exit' | 'entry' | 'loops' | 'asides' | 'clearance'
> {
  /**
   * Per thread, innermost ring first, and per sample of the route: its place, and the way from there
   * to its left edge.
   */
  threads: Float32Array;
}

type Point = [number, number];
const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));
const mix = (a: number, b: number, share: number) => a + (b - a) * share;
const smooth = (value: number) => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};

const blur = (values: Float64Array, reach: number, times: number) => {
  let from = values;
  for (let time = 0; time < times; time++) {
    const n = from.length;
    const sums = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) sums[i + 1] = sums[i] + from[i];
    from = from.map((_, i) => {
      // Narrower near the ends, so they stay where they are.
      const r = Math.min(reach, i, n - 1 - i);
      return (sums[i + r + 1] - sums[i - r]) / (2 * r + 1);
    });
  }
  return from;
};

/** The value at a place in a list, between its neighbors where the place is. */
const at = (values: ArrayLike<number>, place: number) => {
  const p = clamp(place, 0, values.length - 1.0001);
  const i = Math.floor(p);
  return mix(values[i], values[i + 1], p - i);
};
/** The place of a value in a list that never goes down. */
const placeOf = (values: ArrayLike<number>, value: number) => {
  let [low, high] = [0, values.length - 1];
  if (value <= values[low]) return low;
  if (value >= values[high]) return high;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (values[middle] <= value) low = middle;
    else high = middle;
  }
  return low + (value - values[low]) / (values[high] - values[low] || 1);
};

/** The page as a grid: per cell 1 where water runs, next to nothing where a stone is. */
interface Bed {
  open: Float32Array;
  across: number;
  down: number;
  cell: number;
  /** The page's coordinates at the grid's corner. */
  left: number;
  top: number;
  /** Per row, the gaps between stones that lead on in both directions, in cells: from and up to. */
  gaps: Point[][];
}
const STONE = 1e-5;

function bedOf(
  layout: PageLayout,
  stones: { x: number; y: number; radius: number }[],
  /** From where to where across the page the threads leave the Eye, and reach the closing one. */
  inlet: Point,
  outlet: Point,
): Bed {
  const { width, text, eye, closing, band } = layout;
  const { clear, share } = sizesFor(width);
  const cell = mix(6, 10, share);
  // Some of it runs past the edges of the screen, which is all the room there is beside text on a phone.
  const beyond = mix(44, 80, share);
  const [left, top] = [-beyond, eye.y];
  const wall = width + beyond;
  const right = Math.max(wall, inlet[1] + 2 * cell, outlet[1] + 2 * cell);
  const across = Math.ceil((right - left) / cell);
  const down = Math.ceil((closing.y - top) / cell) + 1;
  const open = new Float32Array(across * down).fill(1);
  const fill = (x0: number, y0: number, x1: number, y1: number) => {
    const [a, b] = [
      Math.floor((x0 - left) / cell),
      Math.ceil((x1 - left) / cell),
    ];
    const [c, d] = [y0, y1].map((y) => Math.round((y - top) / cell));
    for (let j = Math.max(0, c); j < Math.min(down, d); j++)
      for (let i = Math.max(0, a); i < Math.min(across, b); i++)
        open[j * across + i] = STONE;
  };
  const disc = (x: number, y: number, radius: number) => {
    for (let j = 0; j < down; j++) {
      const dy = top + (j + 0.5) * cell - y;
      if (Math.abs(dy) >= radius) continue;
      const half = Math.sqrt(radius ** 2 - dy ** 2);
      fill(x - half, top + j * cell, x + half, top + (j + 1) * cell);
    }
  };
  const pad = clear + mix(4, 9, share);
  for (const { x, y, width: w, height } of text)
    fill(x - pad, y - pad, x + w + pad, y + height + pad);
  for (const { x, y, radius } of stones) disc(x, y, radius);
  // Lines of a paragraph are one stone, not many with gaps between them.
  const bridge = Math.round(46 / cell);
  for (let i = 0; i < across; i++) {
    let last = -Infinity;
    for (let j = 0; j < down; j++) {
      if (open[j * across + i] === 1) continue;
      if (j - last > 1 && j - last <= bridge)
        for (let k = last + 1; k < j; k++) open[k * across + i] = STONE;
      last = j;
    }
  }
  // Nothing runs through the holes of the two Eyes, and beside them only as wide as they are.
  disc(eye.x, eye.y, 0.9 * band[0] * eye.radius);
  disc(closing.x, closing.y, 0.9 * closing.hole * closing.radius);
  for (let j = 0; j < down; j++) {
    const y = top + (j + 0.5) * cell;
    const near = Math.max(
      1 - smooth((y - eye.y) / (0.9 * eye.radius)),
      1 - smooth((closing.y - y) / (1.4 * closing.radius)),
    );
    fill(mix(wall, right, near), y - cell / 2, right + cell, y + cell / 2);
  }
  for (const [j, [from, to]] of [
    [0, inlet],
    [down - 1, outlet],
  ] as const) {
    const y = top + j * cell;
    fill(left, y, from - cell / 2, y + cell);
    fill(to + cell / 2, y, right + cell, y + cell);
  }

  // Which gaps have a way in from above and a way out below.
  const gaps = Array.from({ length: down }, (_, j) => {
    const found: Point[] = [];
    for (let i = 0; i < across; i++) {
      if (open[j * across + i] !== 1) continue;
      const from = i;
      while (i < across && open[j * across + i] === 1) i++;
      if (i - from > 1) found.push([from, i]);
    }
    return found;
  });
  const meets = ([a, b]: Point, others: Point[]) =>
    others.some(([c, d]) => Math.min(b, d) - Math.max(a, c) > 1);
  for (let j = 1; j < down; j++)
    gaps[j] = gaps[j].filter((gap) => meets(gap, gaps[j - 1]));
  for (let j = down - 2; j >= 0; j--)
    gaps[j] = gaps[j].filter((gap) => meets(gap, gaps[j + 1]));
  for (let j = 0; j < down; j++)
    for (let i = 0; i < across; i++)
      if (!gaps[j].some(([a, b]) => i >= a && i < b))
        open[j * across + i] = STONE;
  return { open, across, down, cell, left, top, gaps };
}

/** Per row, how much water has run by from the left up to each cell's edge, as shares of all of it. */
function flow({ open, across, down }: Bed) {
  const count = across * down;
  const right = new Float32Array(count);
  const under = new Float32Array(count);
  const total = new Float32Array(count);
  const both = (a: number, b: number) => (2 * a * b) / (a + b);
  for (let j = 0; j < down; j++)
    for (let i = 0; i < across; i++) {
      const k = j * across + i;
      if (i < across - 1) right[k] = both(open[k], open[k + 1]);
      if (j < down - 1) under[k] = both(open[k], open[k + across]);
    }
  for (let k = 0; k < count; k++)
    total[k] =
      right[k] +
      (k % across ? right[k - 1] : 0) +
      under[k] +
      (k >= across ? under[k - across] : 0);

  // Pressure, found by going over the grid again and again.
  const pressure = new Float64Array(count);
  const room = new Float64Array(down);
  for (let j = 0; j < down - 1; j++)
    for (let i = 0; i < across; i++) room[j] += under[j * across + i];
  /** Shifts whole rows until the same amount runs through each: what takes sweeps the longest. */
  const settle = () => {
    let shift = 0;
    for (let j = 0; j < down - 1; j++) {
      let runs = 0;
      for (let k = j * across; k < (j + 1) * across; k++) {
        runs += under[k] * (pressure[k] + shift - pressure[k + across]);
        pressure[k] += shift;
      }
      shift = (runs - 1) / room[j];
    }
    for (let k = (down - 1) * across; k < count; k++) pressure[k] += shift;
  };
  settle();
  const SWEEPS = 200;
  /** The best step for a grid this wide: longer ones overshoot, shorter ones take more sweeps. */
  const best = 2 / (1 + Math.sin(Math.PI / across));
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    const over = sweep < 10 ? 1.2 : best;
    for (let color = 0; color < 2; color++)
      for (let j = 1; j < down - 1; j++)
        for (
          let k = j * across + ((j + color) & 1);
          k < (j + 1) * across;
          k += 2
        ) {
          const mean =
            right[k] * pressure[k + 1] +
            (k % across ? right[k - 1] * pressure[k - 1] : 0) +
            under[k] * pressure[k + across] +
            under[k - across] * pressure[k - across];
          pressure[k] += over * (mean / total[k] - pressure[k]);
        }
    if (sweep % 6 === 5) settle();
  }

  return Array.from({ length: down - 1 }, (_, j) => {
    const sums = new Float64Array(across + 1);
    for (let i = 0; i < across; i++) {
      const k = j * across + i;
      sums[i + 1] =
        sums[i] + Math.max(0, under[k] * (pressure[k] - pressure[k + across]));
    }
    return sums.map((sum) => sum / sums[across]);
  });
}

/**
 * Pulls a line straight, but never out of its gaps, and leaves its ends alone. The gaps are in the
 * line's own units, one per row.
 */
function straighten(line: Float64Array, gaps: Point[], rounds: number) {
  let from = line;
  for (let round = 0; round < rounds; round++) {
    from = blur(from, 2, 1);
    for (let j = 0; j < from.length; j++)
      from[j] = clamp(from[j], gaps[j][0], gaps[j][1]);
  }
  return from;
}

/** Per thread and row, how far across the page it is, in cells. */
function threadsIn(
  bed: Bed,
  shares: number[],
  starts: number[],
  ends: number[],
) {
  const { gaps, cell, down } = bed;
  const water = flow(bed);
  const rows = down;
  const inside: Point[][] = shares.map(() => []);
  const lines = shares.map((share, t) => {
    const line = new Float64Array(rows);
    let gap: Point = gaps[0][0];
    for (let j = 0; j < rows; j++) {
      const wish = placeOf(water[Math.min(j, rows - 2)], share);
      // On into the gap below that is nearest to where its water runs: once it goes by a stone on
      // one side it stays on that side.
      let near = Infinity;
      const above = gap;
      for (const next of gaps[j]) {
        const meet = Math.min(above[1], next[1]) - Math.max(above[0], next[0]);
        if (j && meet <= 1) continue;
        const away = Math.max(next[0] - wish, wish - next[1], 0);
        if (away < near) [near, gap] = [away, next];
      }
      inside[t].push(gap);
      line[j] = clamp(wish, ...gap);
    }
    return line;
  });

  // Threads that share a gap keep a little apart, also where they are pressed against a stone.
  const apart = mix(3.2, 5, clamp((cell - 6) / 4, 0, 1)) / cell;
  const own: Point[][] = shares.map(() => []);
  for (let j = 0; j < rows; j++)
    for (let t = 0; t < shares.length;) {
      const gap = inside[t][j];
      let to = t;
      while (to < shares.length && inside[to][j] === gap) to++;
      const many = to - t;
      const step = Math.min(apart, (gap[1] - gap[0]) / many);
      for (let k = t; k < to; k++)
        own[k].push([gap[0] + (k - t) * step, gap[1] - (to - 1 - k) * step]);
      t = to;
    }
  const settling = 170 / cell;
  return lines.map((line, t) => {
    const straight = straighten(line, own[t], 150);
    // It starts and ends right on its ring, going straight down.
    return straight.map((x, j) =>
      mix(
        ends[t],
        mix(starts[t], x, smooth(j / settling)),
        smooth((rows - 1 - j) / settling),
      ),
    );
  });
}

/**
 * The way of a thread that has a ring to fill: its own line, but for a detour to the ring's right side.
 * Of all ways down through the gaps it takes the one that leaves its line the latest, comes back the
 * soonest and crosses the page where there is the most room to do so.
 */
function detour(
  bed: Bed,
  line: Float64Array,
  { x, y, reach }: { x: number; y: number; reach: number },
) {
  const { open, across, down, cell, gaps } = bed;
  const row = clamp(Math.round((y - bed.top) / cell - 0.5), 1, down - 2);
  const column = clamp(Math.floor((x - bed.left) / cell), 0, across - 1);
  const straight = Math.round(reach / cell);
  const from = clamp(row - Math.round(1500 / cell), 0, row);
  const to = clamp(row + Math.round(2100 / cell), row, down - 1);
  const free = (i: number, j: number) =>
    Math.abs(j - row) <= straight ? i === column : open[j * across + i] === 1;
  /** How many open cells there are above and below, up to eight. */
  const ROOM = 9;
  const room = (i: number, j: number) => {
    let d = 0;
    while (
      d < ROOM &&
      j - d > 0 &&
      j + d < down - 1 &&
      open[(j - d) * across + i] === 1 &&
      open[(j + d) * across + i] === 1
    )
      d++;
    return d / ROOM;
  };
  const steps = to - from + 1;
  const cost = new Float64Array(across * steps).fill(Infinity);
  /** Where the best way into a cell comes from: 0 above, -1 left, 1 right. */
  const came = new Int8Array(across * steps);
  cost[clamp(Math.round(line[from]), 0, across - 1)] = 0;
  for (let n = 0; n < steps; n++) {
    const j = from + n;
    for (let i = 0; i < across; i++) {
      if (!free(i, j)) continue;
      const k = n * across + i;
      if (n)
        cost[k] =
          cost[k - across] + 0.012 * Math.min(60, Math.abs(i - line[j]));
    }
    if (Math.abs(j - row) <= straight) continue;
    const tight = Float64Array.from(
      { length: across },
      (_, i) => 1 + 5 * (1 - room(i, j)) ** 2,
    );
    for (let i = 1; i < across; i++) {
      const [k, by] = [n * across + i, cost[n * across + i - 1] + tight[i]];
      if (free(i, j) && by < cost[k]) [cost[k], came[k]] = [by, -1];
    }
    for (let i = across - 2; i >= 0; i--) {
      const [k, by] = [n * across + i, cost[n * across + i + 1] + tight[i]];
      if (free(i, j) && by < cost[k]) [cost[k], came[k]] = [by, 1];
    }
  }
  const out = line.slice();
  let i = clamp(Math.round(line[to]), 0, across - 1);
  if (cost[(steps - 1) * across + i] === Infinity) return line;
  for (let n = steps - 1; n >= 0; n--) {
    const own = line[from + n];
    out[from + n] = Math.abs(i + 0.5 - own) <= 1 ? own : i + 0.5;
    while (came[n * across + i]) i += came[n * across + i];
  }
  const own = Array.from(out, (value, j): Point => {
    const gap = gaps[j].find(([a, b]) => value >= a && value < b);
    // Behind other rings it may pass, and beside its own it goes straight.
    if (Math.abs(j - row) <= straight) return [value, value];
    if (j < from || j > to || !gap) return [value, value];
    return gap;
  });
  return straighten(out, own, 150);
}

export function ribbonRiver(
  layout: PageLayout,
  route: Pick<
    Route,
    | 'points'
    | 'sides'
    | 'count'
    | 'step'
    | 'exit'
    | 'entry'
    | 'loops'
    | 'asides'
  >,
  /** Per thread, innermost first: the middle and the width of its ring, in disc radii. */
  rings: { middle: number; width: number }[],
): River {
  const { band, closing, eye } = layout;
  const { points, sides, count, step } = route;
  const { gap, clear, share } = sizesFor(layout.width);

  /** Where each ring passes the right side of an Eye, which is where its thread leaves or joins it. */
  const onEye = rings.map(({ middle }) => eye.x + middle * eye.radius);
  const onClosing = rings.map(({ middle }) => {
    const place = (middle - band[0]) / (band[1] - band[0]);
    return closing.x + mix(closing.hole, 1, place) * closing.radius;
  });
  const least = Math.sqrt(Math.min(...rings.map(({ width }) => width)));
  const widths = rings.map(({ width }) => Math.sqrt(width) + least);
  const all = widths.reduce((sum, width) => sum + width);
  let before = 0;
  const shares = widths.map((width) => {
    before += width;
    return (before - width / 2) / all;
  });

  const bed = bedOf(
    layout,
    route.loops.map(({ x, y, radius, band: wide }) => ({
      x,
      y,
      radius: radius + wide / 2 + gap,
    })),
    [onEye[0], onEye.at(-1)!],
    [onClosing[0], onClosing.at(-1)!],
  );
  const { cell, left, top, down } = bed;
  const inCells = (x: number) => (x - left) / cell;
  const lines: Float64Array[] = threadsIn(
    bed,
    shares,
    onEye.map(inCells),
    onClosing.map(inCells),
  );
  for (const { ring, x, y, radius, band: wide } of route.loops)
    lines[ring] = detour(bed, lines[ring], {
      x: x + radius + wide / 2 + gap + cell,
      y,
      reach: 0.3 * radius,
    });

  // How far down the page it has come where the ribbon would be at a sample: never up, never jumping.
  const heights = new Float64Array(count);
  let deepest = eye.y;
  for (let k = 0; k < count; k++)
    heights[k] = deepest = Math.max(deepest, points[k * 2 + 1]);
  const even = blur(heights, Math.round(mix(260, 420, share) / step), 2);
  const deep = (even.at(-1)! - even[0]) / ((down - 1) * cell);

  const blocks = obstacles(layout.text, []);
  const threads = new Float32Array(rings.length * count * 4);
  const loose = Math.round(mix(120, 200, share) / step);
  /** A thread covers at most this much of its way while the ribbon covers one of its own. */
  const FASTEST = 3;
  rings.forEach((ring, k) => {
    const line = lines[k].map((x) => left + x * cell);
    /** Half its width. */
    const usual = Math.min(
      0.6 * clear,
      mix(1.8, 4.2, share) * (0.4 + (0.6 * widths[k] * rings.length) / all),
    );
    // The thread's length down to each row, and how much of it belongs to each sample. A long way
    // across the page starts earlier and ends later, so the thread needn't rush.
    const lengths = new Float64Array(down);
    for (let j = 1; j < down; j++)
      lengths[j] = lengths[j - 1] + Math.hypot(line[j] - line[j - 1], cell);
    const late = even.map((y) => at(lengths, (y - even[0]) / deep / cell));
    const early = late.slice();
    const most = FASTEST * step;
    for (let n = 1; n < count; n++)
      late[n] = Math.min(late[n], late[n - 1] + most);
    for (let n = count - 2; n >= 0; n--)
      early[n] = Math.max(early[n], early[n + 1] - most);
    const paced = blur(
      late.map((value, n) => mix(value, early[n], smooth(n / (count - 1)))),
      loose,
      2,
    );
    const rows = paced.map((length) => placeOf(lengths, length));
    // Corners become bends: the stones are a little larger than the text for this.
    const round = Math.round(mix(9, 20, share) / step);
    const xs = blur(
      rows.map((row) => at(line, row)),
      round,
      2,
    );
    const ys = blur(
      rows.map((row) => top + row * cell * deep),
      round,
      2,
    );

    // Half its own width, and that of its ring at either end.
    const inRing = (from: number) =>
      (Math.hypot(sides[from], sides[from + 1]) * ring.width) /
      (band[1] - band[0]);
    const [first, last] = [inRing(0), inRing(count * 2 - 2)];
    const change = 260 / step;
    const halfAt = (n: number) =>
      mix(
        n < count / 2 ? first : last,
        usual,
        smooth(n / change) * smooth((count - 1 - n) / change),
      );

    // Whatever the bends did, it keeps its distance from the text.
    for (let time = 0; time < 4; time++) {
      let moved = false;
      for (let n = 1; n < count - 1; n++) {
        const wide = halfAt(n) + clear + 1;
        const near = blocks.text(xs[n], ys[n], wide);
        if (near.distance >= wide) continue;
        xs[n] += near.x * (wide - near.distance);
        ys[n] += near.y * (wide - near.distance);
        moved = true;
      }
      if (!moved || time === 3) break;
      for (const axis of [xs, ys]) axis.set(blur(axis, 2, 1));
    }
    for (let n = 0; n < count; n++) {
      const [p, q] = [Math.max(0, n - 2), Math.min(count - 1, n + 2)];
      const [dx, dy] = [xs[q] - xs[p], ys[q] - ys[p]];
      const wide = halfAt(n) / (Math.hypot(dx, dy) || 1);
      threads.set([xs[n], ys[n], dy * wide, -dx * wide], (k * count + n) * 4);
    }
  });

  // Rings hang from their own threads here.
  const threadAt = (ring: number, n: number): Point => [
    threads[(ring * count + n) * 4],
    threads[(ring * count + n) * 4 + 1],
  ];
  const loops = route.loops.map((loop): Loop => {
    let [found, distance] = [0, Infinity];
    for (let n = 0; n < count; n++) {
      const [x, y] = threadAt(loop.ring, n);
      const d = Math.hypot(x - loop.x, y - loop.y);
      if (d < distance) [found, distance] = [n, d];
    }
    return { ...loop, at: found * step, distance };
  });
  const inside = (y: number) => even.findIndex((each) => each >= y);
  // Every thread covers as much of its way as the ribbon's middle would.
  const middle = { inner: 1, outer: 1 };
  return {
    exit: { ...route.exit, ...middle },
    entry: { ...route.entry, ...middle },
    threads,
    loops,
    asides: hangFrom(layout, loops, route.asides, {
      from: inside(eye.bottom),
      to: inside(closing.y - closing.radius),
      step,
      place: threadAt,
    }),
    clearance: riverClearance(layout, threads),
  };
}

/** The least space any thread's edge leaves to any text on the screen. */
function riverClearance({ text, width }: PageLayout, threads: Float32Array) {
  let least = Infinity;
  const boxes: Box[] = [...text].sort((a, b) => a.y - b.y);
  for (let n = 0; n < threads.length / 4; n += 2) {
    const [x, y, dx, dy] = threads.subarray(n * 4, n * 4 + 4);
    if (x < 0 || x > width) continue;
    const wide = Math.hypot(dx, dy);
    for (const box of boxes) {
      if (box.y > y + 60) break;
      if (box.y + box.height < y - 60) continue;
      const d = Math.hypot(
        x - clamp(x, box.x, box.x + box.width),
        y - clamp(y, box.y, box.y + box.height),
      );
      least = Math.min(least, d - wide);
    }
  }
  return least;
}
