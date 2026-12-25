/**
 * The ribbon's way through a scene at /lab/direction, and how its threads lie on it. Plain numbers, no
 * DOM and no clock, so the worker can work it out and a test can check it.
 *
 * On /lab/ribbon the ribbon opened into whatever room it measured, step by step, and changed from a
 * braid to open threads within a few dozen pixels of that. Both made threads turn sharp corners. Here
 * nothing is measured on the way: a scene names a few stations, each with a width, a braid and a turn,
 * and everything in between is one long smooth curve. sharpestBend() is the check.
 *
 * Scene coordinates are CSS pixels: x to the right, y down, z toward the viewer.
 */

export type Vec = [number, number, number];

/** A place the ribbon passes. */
export interface Station {
  at: Vec;
  /** Half its width there. */
  half: number;
  /** 0 where threads run side by side, 1 where they are braided. */
  braid?: number;
  /** How far the open sheet is turned about its own middle, in radians. */
  turned?: number;
  /** What the strength of its light is multiplied by. */
  gain?: number;
}

/** An Eye in the scene: its center, radius, and the two axes of its plane. */
export interface EyePlace {
  at: Vec;
  radius: number;
  /** Toward the side where threads leave, and the way they are moving there. */
  right: Vec;
  down: Vec;
}

/** Still water, for a page that is a picture of it: see shore() in direction-scenes.ts. */
export interface Water {
  /** How far the page is from one entry to the next. */
  grid: number;
  /** The tangent of how far down the camera looks at a place on the page, and how far along it is then. */
  down: Float64Array;
  along: Float64Array;
}

export interface PathPlan {
  /** Where threads leave the Eye: the middle of them, the way it moves there, and half their width. */
  start: { at: Vec; heading: Vec; facing: Vec; half: number };
  /** Rings that let go each at its own place take this long to come together in the ribbon. */
  leaves?: number;
  water?: Water;
  stations: Station[];
  /** Out of the open sheet, toward whoever looks at it. */
  facing: Vec;
  /** The length that waves along the ribbon are measured in: 1 on a desktop, less on a phone. */
  unit: number;
  /** Half the width that sets how long a plait is. */
  usual: number;
  /** Threads run side by side as if ruled: no sway, no turn, no braid. */
  ruled?: boolean;
}

/** The start for an Eye whose rings all let go at its right. */
export const fromEye = (
  { at, right, down, radius }: EyePlace,
  [inner, outer]: [number, number],
): PathPlan['start'] => ({
  at: at.map((v, k) => v + (right[k] * radius * (inner + outer)) / 2) as Vec,
  heading: down,
  facing: cross(right, down),
  half: ((outer - inner) / 2) * radius,
});

export interface Path {
  count: number;
  /** Length along the curve between two samples. */
  step: number;
  /** x y z per sample. */
  points: Float32Array;
  /** The way from the middle to the outermost thread, one long: x y z per sample. */
  sides: Float32Array;
  half: Float32Array;
  braid: Float32Array;
  turned: Float32Array;
  gain: Float32Array;
  /** 0 where threads lie as in the Eye, 1 where they are a ribbon. */
  ease: Float32Array;
  /** Where on the page each sample is. */
  page: Float32Array;
  unit: number;
  usual: number;
  ruled: boolean;
  leaves: number;
  /** The water at SAMPLES places down the page, `every` pixels apart. */
  water?: { every: number; down: Float32Array; along: Float32Array };
}

/** What fits in one row of a texture on every device. */
export const SAMPLES = 2048;

const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));
export const mix = (a: number, b: number, share: number) => a + (b - a) * share;
export const smooth = (value: number) => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};
export const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const unit = (v: Vec): Vec => {
  const length = Math.hypot(...v) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
};

/**
 * Second derivatives of the cubic spline through values v at the parameters t, which starts with the
 * given slope and ends straight.
 */
function bends(t: number[], v: number[], slope: number) {
  const n = t.length;
  const upper = new Float64Array(n);
  const right = new Float64Array(n);
  const first = t[1] - t[0];
  upper[0] = 0.5;
  right[0] = (3 / first) * ((v[1] - v[0]) / first - slope);
  for (let i = 1; i < n - 1; i++) {
    const [a, b] = [t[i] - t[i - 1], t[i + 1] - t[i]];
    const pivot = 2 * (a + b) - a * upper[i - 1];
    upper[i] = b / pivot;
    right[i] =
      (6 * ((v[i + 1] - v[i]) / b - (v[i] - v[i - 1]) / a) - a * right[i - 1]) /
      pivot;
  }
  const m = new Float64Array(n);
  for (let i = n - 2; i >= 0; i--) m[i] = right[i] - upper[i] * m[i + 1];
  return m;
}

const blur = (values: Float32Array, reach: number, times = 3) => {
  let from = values;
  for (let time = 0; time < times && reach > 0; time++) {
    const sums = new Float64Array(from.length + 1);
    for (let i = 0; i < from.length; i++) sums[i + 1] = sums[i] + from[i];
    from = from.map((_, i) => {
      // The same reach to both sides, so a straight slope stays where it is up to the ends.
      const r = Math.min(reach, i, from.length - 1 - i);
      return (sums[i + r + 1] - sums[i - r]) / (2 * r + 1);
    });
  }
  return from;
};

/**
 * The least value within `reach` steps to either side, and at the start only as far back as there is
 * something: threads leave the Eye as wide apart as its rings are.
 */
const least = (values: Float32Array, reach: number) => {
  const out = new Float32Array(values.length);
  for (let i = 0; i < values.length; i++) {
    const r = Math.min(reach, i);
    let low = Infinity;
    for (let k = i - r; k <= Math.min(values.length - 1, i + r); k++)
      low = Math.min(low, values[k]);
    out[i] = low;
  }
  return out;
};

/** How far along the ribbon width, braid and turn blend from one station to the next, in units. */
const BLEND = 210;
/** How far from the Eye threads take to lie as a ribbon, in units. */
const SETTLES = 620;
/** The ribbon is never wider than this share of the radius it bends at: threads inside need room. */
const ROOM = 0.6;

export function buildPath(plan: PathPlan): Path {
  const { start, stations, facing, usual } = plan;
  const stops = [start.at, ...stations.map(({ at }) => at)];

  // A cubic spline by the distance between stations. It starts the way the rings are moving there.
  const t = [0];
  for (let i = 1; i < stops.length; i++)
    t.push(
      t[i - 1] +
        Math.max(1, Math.hypot(...stops[i].map((v, k) => v - stops[i - 1][k]))),
    );
  const axes = [0, 1, 2].map((k) => stops.map((at) => at[k]));
  const second = axes.map((v, k) => bends(t, v, start.heading[k]));
  const fine: Vec[] = [];
  /** Where each station is on the fine curve. */
  const marks = [0];
  for (let i = 1; i < stops.length; i++) {
    const h = t[i] - t[i - 1];
    const pieces = Math.max(8, Math.ceil(h / 4));
    for (let piece = i === 1 ? 0 : 1; piece <= pieces; piece++) {
      const b = piece / pieces;
      const a = 1 - b;
      fine.push(
        axes.map(
          (v, k) =>
            a * v[i - 1] +
            b * v[i] +
            ((a ** 3 - a) * second[k][i - 1] + (b ** 3 - b) * second[k][i]) *
              ((h * h) / 6),
        ) as Vec,
      );
    }
    marks.push(fine.length - 1);
  }
  const lengths = new Float64Array(fine.length);
  for (let i = 1; i < fine.length; i++)
    lengths[i] =
      lengths[i - 1] + Math.hypot(...fine[i].map((v, k) => v - fine[i - 1][k]));
  const total = lengths.at(-1)!;
  const step = total / (SAMPLES - 1);

  const points = new Float32Array(SAMPLES * 3);
  let k = 1;
  for (let i = 0; i < SAMPLES; i++) {
    const s = Math.min(total, i * step);
    while (k < fine.length - 1 && lengths[k] < s) k++;
    const share = (s - lengths[k - 1]) / (lengths[k] - lengths[k - 1] || 1);
    points.set(
      fine[k].map((v, axis) => mix(fine[k - 1][axis], v, share)),
      i * 3,
    );
  }

  /** A value per station as one per sample: straight from one to the next, then blended. */
  const reach = Math.round((BLEND * plan.unit) / step);
  const profile = (first: number, value: (station: Station) => number) => {
    const values = [first, ...stations.map(value)];
    const out = new Float32Array(SAMPLES);
    let at = 1;
    for (let i = 0; i < SAMPLES; i++) {
      const s = i * step;
      while (at < values.length - 1 && lengths[marks[at]] < s) at++;
      const [from, to] = [lengths[marks[at - 1]], lengths[marks[at]]];
      out[i] = mix(
        values[at - 1],
        values[at],
        clamp((s - from) / (to - from || 1), 0, 1),
      );
    }
    return out;
  };

  const settles = (SETTLES * plan.unit) / step;
  const ease = Float32Array.from({ length: SAMPLES }, (_, i) =>
    smooth(i / settles),
  );

  // Square to the ribbon: the Eye's own radius where it starts, then across the sheet.
  const sides = new Float32Array(SAMPLES * 3);
  const bent = new Float32Array(SAMPLES);
  const at = (i: number) => points.subarray(i * 3, i * 3 + 3) as unknown as Vec;
  const heading = (i: number): Vec => {
    if (i === 0) return start.heading;
    const [a, b] = [at(i - 1), at(Math.min(SAMPLES - 1, i + 1))];
    return unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
  };
  for (let i = 0; i < SAMPLES; i++) {
    const out = unit(
      start.facing.map((v, axis) => mix(v, facing[axis], ease[i])) as Vec,
    );
    sides.set(unit(cross(heading(i), out)), i * 3);
    const far = Math.max(2, Math.round((14 * plan.unit) / step));
    const [before, after] = [
      heading(Math.max(0, i - far)),
      heading(Math.min(SAMPLES - 1, i + far)),
    ];
    const turn = Math.acos(
      clamp(
        before[0] * after[0] + before[1] * after[1] + before[2] * after[2],
        -1,
        1,
      ),
    );
    bent[i] = turn / (2 * far * step);
  }

  const wanted = profile(start.half, ({ half }) => half);
  // Narrower where it bends hard: threads on the inside of a turn need room for it. Blurring a value
  // that is the least within the blur's own reach never brings it back above what it was.
  // Where threads leave the Eye they still lie as its rings do, so there it comes in little by little.
  const room = bent.map(
    (b, i) => ROOM / Math.max(b * Math.min(1, i / (2 * reach)), 1e-6),
  );
  const near = Math.round(reach / 2);
  const half = blur(
    least(
      wanted.map((value, i) => Math.min(value, room[i])),
      2 * near,
    ),
    near,
    2,
  );

  return {
    count: SAMPLES,
    step,
    points,
    sides,
    half,
    braid: blur(
      profile(0, ({ braid = 0 }) => braid),
      reach,
    ),
    turned: blur(
      profile(0, ({ turned = 0 }) => turned),
      reach,
    ),
    gain: blur(
      profile(1, ({ gain = 1 }) => gain),
      reach,
    ),
    ease,
    page: Float32Array.from({ length: SAMPLES }, (_, i) => points[i * 3 + 1]),
    unit: plan.unit,
    usual,
    ruled: plan.ruled ?? false,
    leaves: plan.leaves ?? 0,
    water: plan.water && resampled(plan.water),
  };
}

/** The water's tables with as many entries as the path has, for a row of the same texture. */
function resampled({ grid, down, along }: Water) {
  const every = ((down.length - 1) * grid) / (SAMPLES - 1);
  const read = (list: Float64Array) =>
    Float32Array.from({ length: SAMPLES }, (_, i) => {
      const at = Math.min(list.length - 1.001, (i * every) / grid);
      const k = Math.floor(at);
      return mix(list[k], list[k + 1], at - k);
    });
  return { every, down: read(down), along: read(along) };
}

// --------------------------------------------------------------------------- How threads lie on it

/**
 * Numbers in 0 to 1 that spread threads out evenly, and always the same ones. They come out the same in the
 * shader, which counts in fewer digits.
 */
const spread = (thread: number, by: number) => (thread * by) % 1;
const TAU = 2 * Math.PI;
/** How long a plait of the braid is, in half widths of the ribbon. */
export const PLAIT = 15;

/** What the ribbon is like at a place, for how its threads lie there. */
interface Lie {
  half: number;
  braid: number;
  turned: number;
  ease: number;
  unit: number;
  usual: number;
  /** Seconds the ribbon has been swaying. Its waves only ever run forward. */
  clock?: number;
}

/**
 * Where a thread is across the ribbon and out of it, in half widths. `across` is its place in the Eye's
 * band, from -1 at the hole to 1 at the rim. The shader (src/scripts/direction/shaders.ts) has the same
 * lines, and e2e/lab-direction.spec.ts compares the two.
 */
export function weave(
  s: number,
  thread: number,
  across: number,
  { half, braid, turned, ease, unit, usual, clock = 0 }: Lie,
): [number, number] {
  const u = s / unit;
  // Open: a sheet that turns a little about its middle, each thread straying from its place.
  const a =
    across +
    ease *
      (0.05 * Math.sin(u / 205 + thread * 2.4) +
        0.03 * Math.sin(u / 97 + thread * 4.1) +
        0.03 * Math.sin(u / 330 - 0.21 * clock + thread * 1.3));
  const tilt = turned + 0.1 * ease * Math.sin(u / 520 - 0.13 * clock);
  const x = a * Math.cos(tilt);
  const z = a * Math.sin(tilt) + 0.16 * ease * Math.sin(u / 270 + across * 2.6);
  if (braid <= 0) return [x, z];
  // Braided: three strands that chase each other along a flat eight, each a rope of its own threads. It
  // is never thicker than a ribbon of the usual width would be: where it opens, the plaits don't open
  // with it, or they'd turn into steps.
  const tight = braid * Math.min(1, usual / half);
  const turn = s / (usual * PLAIT);
  const strand = TAU * (turn + (thread % 3) / 3);
  const twist = TAU * (turn + spread(thread, 0.618034));
  const rope = 0.31 * (0.4 + 0.6 * Math.sqrt(spread(thread + 1, 0.754878)));
  return [
    x * (1 - braid) +
      (0.66 * Math.sin(strand) + rope * Math.cos(twist)) * tight,
    z * (1 - braid) +
      (0.5 * Math.sin(2 * strand) + rope * Math.sin(twist)) * tight,
  ];
}

/**
 * A ring in the Eye, the angle below its right at which its thread lets go, and how far along the ribbon
 * that is from where the ribbon starts.
 */
export interface Ring {
  eye: EyePlace;
  radius: number;
  exit: number;
  ahead: number;
}

/**
 * Where a thread is in the scene, at a distance along the path. Where rings let go at their own places,
 * it keeps to its circle at first and comes over to the ribbon little by little.
 */
export function placeThread(
  path: Path,
  thread: number,
  across: number,
  s: number,
  ring?: Ring,
): Vec {
  const { count, step, points, sides } = path;
  const along = s + (ring?.ahead ?? 0);
  const k = clamp(along / step, 0, count - 1.001);
  const i = Math.floor(k);
  const f = k - i;
  const read = (list: Float32Array) => mix(list[i], list[i + 1], f);
  const vec = (list: Float32Array): Vec => [
    mix(list[i * 3], list[i * 3 + 3], f),
    mix(list[i * 3 + 1], list[i * 3 + 4], f),
    mix(list[i * 3 + 2], list[i * 3 + 5], f),
  ];
  const side = unit(vec(sides));
  const heading: Vec = [
    points[i * 3 + 3] - points[i * 3],
    points[i * 3 + 4] - points[i * 3 + 1],
    points[i * 3 + 5] - points[i * 3 + 2],
  ];
  const out = unit(cross(side, heading));
  // Before its first sample the ribbon is straight.
  const early = Math.min(0, along);
  const straight = unit(heading);
  const at = vec(points).map((v, axis) => v + early * straight[axis]);
  const half = read(path.half);
  const [x, z] = path.ruled
    ? [across, 0]
    : weave(along, thread, across, {
        half,
        braid: read(path.braid),
        turned: read(path.turned),
        ease: read(path.ease),
        unit: path.unit,
        usual: path.usual,
      });
  const on = at.map(
    (v, axis) => v + half * (side[axis] * x + out[axis] * z),
  ) as Vec;
  if (!ring || s >= path.leaves) return on;
  const angle = ring.exit + s / ring.radius;
  const over = smooth(s / path.leaves);
  return on.map((v, axis) =>
    mix(
      ring.eye.at[axis] +
        ring.radius *
          (Math.cos(angle) * ring.eye.right[axis] +
            Math.sin(angle) * ring.eye.down[axis]),
      v,
      over,
    ),
  ) as Vec;
}

export interface Bend {
  /** The radius of the circle that fits the bend, in CSS pixels on the screen. Small is sharp. */
  radius: number;
  thread: number;
  /** How far along the path it is, and where on the page. */
  s: number;
  page: number;
}

/** A place in the scene on the screen, for whoever looks at a spot `s` along the path. */
export type Seen = (at: Vec, s: number) => [number, number];

/**
 * The sharpest bend of any thread between two distances along the path, as it is seen. `places` are the
 * threads' places across the band, -1 to 1. A bend is measured over 12 units to either side, about what
 * the eye takes for one corner.
 */
export function sharpestBend(
  path: Path,
  places: number[],
  seen: Seen = ([x, y]) => [x, y],
  from = 0,
  to = (path.count - 1) * path.step,
  rings: Ring[] = [],
): Bend {
  const reach = 12 * path.unit;
  let sharpest: Bend = { radius: Infinity, thread: -1, s: 0, page: 0 };
  places.forEach((across, thread) => {
    for (let s = from + reach; s < to - reach; s += reach / 3) {
      const [a, b, c] = [s - reach, s, s + reach].map((at) =>
        seen(placeThread(path, thread, across, at, rings[thread]), s),
      );
      const [ux, uy, vx, vy] = [
        b[0] - a[0],
        b[1] - a[1],
        c[0] - b[0],
        c[1] - b[1],
      ];
      const turn = Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy));
      const length = (Math.hypot(ux, uy) + Math.hypot(vx, vy)) / 2;
      const radius = length / Math.max(1e-9, turn);
      if (radius < sharpest.radius)
        sharpest = {
          radius,
          thread,
          s,
          page: path.page[Math.round(s / path.step)],
        };
    }
  });
  return sharpest;
}
