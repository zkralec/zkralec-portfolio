/**
 * The three art directions at /lab/direction, as scenes: where the Eye and Artata's model are, which
 * way the ribbon goes, what the camera sees and how much light there is. Plain numbers from the page as
 * it was measured: no DOM and no clock, so a test can check the ribbon's bends at any width.
 *
 * Scene coordinates are the page's own, in CSS pixels, with z toward the viewer. Long exposure lays the
 * page out in a place first, the sky standing at the end of still water: see lift().
 */
import {
  fromEye,
  type EyePlace,
  type PathPlan,
  type Station,
  type Vec,
} from './direction-path.ts';

export const directionNames = ['colossal', 'instrument', 'exposure'] as const;
export type DirectionName = (typeof directionNames)[number];
export const modelNames = ['lily', 'galaxy'] as const;
export type ModelName = (typeof modelNames)[number];

export const directions: Record<
  DirectionName,
  { title: string; path: string; idea: string }
> = {
  colossal: {
    title: 'Colossal',
    path: '/lab/direction/',
    idea: 'Type as a building, lit only by the threads that pass it.',
  },
  instrument: {
    title: 'Instrument',
    path: '/lab/direction/instrument/',
    idea: 'A chart recorder, reading three years of commits.',
  },
  exposure: {
    title: 'Long exposure',
    path: '/lab/direction/long-exposure/',
    idea: 'Three years of commits as one night over still water.',
  },
};

/** How fast everything moves, as shares of a day at full pace. */
export interface Speed {
  title: string;
  /** Pixels a second that light runs down a thread, the way between two lights, and how many are lit. */
  run: number;
  apart: number;
  lit: number;
  /** What the rings' turn and the shimmer are multiplied by. */
  turn: number;
  shimmer: number;
}
export const speedNames = ['calm', 'calmer', 'still'] as const;
export type SpeedName = (typeof speedNames)[number];
export const speeds: Record<SpeedName, Speed> = {
  calm: {
    title: 'Calm',
    run: 120,
    apart: 2600,
    lit: 0.5,
    turn: 0.6,
    shimmer: 0.6,
  },
  calmer: {
    title: 'Calmer',
    run: 70,
    apart: 3600,
    lit: 0.42,
    turn: 0.34,
    shimmer: 0.36,
  },
  still: {
    title: 'Barely moving',
    run: 26,
    apart: 4800,
    lit: 0.34,
    turn: 0.12,
    shimmer: 0.14,
  },
};
/** Scrolling adds at most this share of the pace at rest. */
export const SCROLL_BOOST = 0.25;

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The page as it was measured, in CSS pixels. Places are the elements with data-place. */
export interface Layout {
  width: number;
  /** The height of the screen, and of the page. */
  view: number;
  height: number;
  places: Record<string, Box>;
}

export interface Camera {
  /** Columns of a rotation, scene to camera. */
  turn: number[];
  at: Vec;
  /** The distance at which one scene pixel is one on the screen. */
  lens: number;
  /** Where on the screen it looks, from its top left. */
  center: [number, number];
}

export interface ModelPlace {
  at: Vec;
  /** The model's radius. */
  size: number;
  /** How it is tilted, about x, y and z, in radians. */
  tilt: Vec;
  /** Turns a second it makes about its own axis at full pace. */
  spin: number;
}

export type Eye = EyePlace & { band: [number, number] };
export interface Scene {
  /** Without one, threads are ruled at even distances. */
  eye?: Eye;
  plan: PathPlan;
  /** The Eye is empty once this much has scrolled by. */
  empties: number;
  /**
   * For a ring of a radius: the angle below its right at which its thread lets go, how far along the
   * ribbon that is, and the share of the thread that is on its way before anyone scrolls. At its right
   * and none of it if there's no answer.
   */
  leaving?(radius: number): { exit: number; ahead: number; rest: number };
  /** From the page to the place it is a picture of, and the water there. */
  lift?(at: Vec): Vec;
  water?: Shore;
  models: Record<ModelName, ModelPlace>;
  camera(scroll: number): Camera;
  /** How far the model has formed at a scroll, 0 to 1. */
  formed(scroll: number): number;
}

export const smoothstep = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, share: number) => a + (b - a) * share;
/** 1 on a laptop, less on a phone, more on a large screen: what lengths along the ribbon scale with. */
const unitOf = (width: number) =>
  width > 1440
    ? Math.min(2, width / 1440)
    : mix(0.62, 1, Math.max(0, (width - 390) / 1050));
const FLAT = [1, 0, 0, 0, 1, 0, 0, 0, 1];
/**
 * How far to a side the ribbon goes on its way down from one place to the next, if it is to go to x: no
 * farther than it can without a hard turn, on a screen that is wide and low.
 */
const swing = (
  [fromX, fromY]: readonly number[],
  [x, y]: readonly [number, number],
  most: number,
) =>
  fromX + Math.min(1, (most * (y - fromY)) / Math.abs(x - fromX)) * (x - fromX);

/** The columns of a rotation about x, then y, then z. */
export function turnBy([x, y, z]: Vec): number[] {
  const [cx, sx, cy, sy, cz, sz] = [x, y, z].flatMap((a) => [
    Math.cos(a),
    Math.sin(a),
  ]);
  return [
    cy * cz,
    cy * sz,
    -sy,
    sx * sy * cz - cx * sz,
    sx * sy * sz + cx * cz,
    sx * cy,
    cx * sy * cz + sx * sz,
    cx * sy * sz - sx * cz,
    cx * cy,
  ];
}

/** A camera that moves with the page: whatever is at z = 0 stays where it is on the page. */
const withThePage =
  ({ width, view }: Layout, lens: number) =>
  (scroll: number): Camera => ({
    turn: FLAT,
    at: [width / 2, scroll + view / 2, lens],
    lens,
    center: [width / 2, view / 2],
  });

/** Forms as its heart comes up the screen, and lets go once it is out of sight. */
const formedAround = (y: number, view: number) => (scroll: number) => {
  const at = (y - scroll) / view;
  return smoothstep(1.12, 0.62, at) * smoothstep(-1.3, -0.8, at);
};

// ------------------------------------------------------------------------------------- Colossal

export function colossal(layout: Layout): Scene {
  const { width, view, places, height } = layout;
  const { wall, passage, word, about, model, mail } = places;
  // As in the page's styles. The rings only go by the wall, so that a still of it (stills.ts) fits.
  const narrow = width / view < 19 / 20;
  const tall = narrow || width < 768;
  const unit = unitOf(width);
  // How far things are in front of the page or behind it goes with the width, as the lens does.
  const deep = Math.max(1, width / 1440);

  // Rings around the whole headline: the near half passes in front of the letters, the far half
  // behind them. They lean to one side, are cut off by the left edge, and let go on the right.
  const roll = narrow ? -0.42 : -0.2;
  const lean = narrow ? 0.42 : 0.33;
  const radius = wall.width * (narrow ? 0.74 : 0.62);
  const eye: Eye = {
    at: [wall.x + wall.width * 0.42, wall.y + wall.height * 0.52, 0],
    radius,
    right: [Math.cos(roll), Math.sin(roll), 0],
    down: [
      -Math.sin(roll) * Math.sin(lean),
      Math.cos(roll) * Math.sin(lean),
      Math.cos(lean),
    ],
    band: [0.72, 1],
  };

  const usual = tall ? 14 : 34;
  const wide = tall ? 0.24 * width : 0.15 * width;
  const lane = tall ? width - 46 : mix(passage.x + passage.width, width, 0.52);
  const hero = places.hero.y + places.hero.height;
  const beside = (box: Box, share: number): Station => ({
    at: [lane, box.y + box.height * share, 0],
    half: usual,
    braid: 1,
  });
  // On a desktop the ribbon goes behind the word, around its left end and out on the right: never under
  // the text. On a phone it goes down behind the word's right end, to be beside the text again.
  const behind = places.chapter.y + 0.3 * view;
  const chapter: Station[] = tall
    ? [
        {
          at: [
            swing(
              [lane, passage.y + passage.height],
              [width * 0.52, behind],
              0.5,
            ),
            behind,
            -140,
          ],
          half: wide,
          turned: 0.5,
        },
        beside(about, 0.12),
        beside(about, 0.95),
      ]
    : [
        {
          at: [width * 0.74, places.chapter.y + 0.34 * view, -120 * deep],
          half: wide * 0.7,
          turned: 0.5,
        },
        {
          at: [width * 0.27, word.y + word.height * 0.3, -260 * deep],
          half: wide * 0.8,
          turned: 0.8,
          gain: 0.8,
        },
        {
          at: [width * 0.13, word.y + word.height * 0.95, -120 * deep],
          half: wide * 0.8,
          turned: 0.6,
          gain: 0.8,
        },
      ];
  const stations: Station[] = [
    // Toward the viewer first, over the edge of the screen, then in beside the text.
    {
      at: [width * 1.02, hero * 0.93, tall ? 110 : 240 * deep],
      half: wide,
      turned: 0.5,
    },
    beside(passage, 0.3),
    beside(passage, 0.95),
    ...chapter,
    ...after(layout, wide, tall ? 'right' : 'left'),
    // Across the address, behind it and in front of it.
    ...[
      { x: 0.62, y: mail.y - 0.1 * view, z: -150, turned: 0.6 },
      { x: 0.22, y: mail.y + mail.height * 0.7, z: 130, turned: 0.4 },
      { x: -0.3, y: height + 0.2 * view, z: 200, turned: 0 },
    ].map(({ x, y, z, turned }): Station => ({
      at: [width * (tall ? x : 1 - x), y, z * deep],
      half: wide * 0.8,
      turned,
    })),
  ];

  // The farthest petals or arms are behind the word, the nearest in front of it.
  const size = model.width / 2;
  const center: Vec = [
    model.x + model.width / 2,
    model.y + model.height / 2,
    size * 0.12,
  ];
  const models: Scene['models'] = {
    lily: {
      at: center,
      size,
      tilt: [0.72, -0.34, -0.2],
      spin: 1 / 900,
    },
    // Most of a galaxy is thin: it takes more of it than of the flower to go past the screen's edges.
    galaxy: {
      at: [center[0] + (tall ? 0 : 0.22 * size), center[1], center[2]],
      size: size * 1.4,
      tilt: [1.05, 0.12, -0.3],
      spin: 1 / 700,
    },
  };
  return {
    eye,
    plan: {
      start: fromEye(eye, eye.band),
      stations,
      facing: [0, 0, 1],
      unit,
      usual,
    },
    empties: places.hero.height * 0.82,
    models,
    camera: withThePage(layout, 1.5 * Math.max(700, width)),
    formed: formedAround(center[1], view),
  };
}

/**
 * The still chapters are pictures, so the ribbon passes them out of sight, beyond one side of the screen,
 * and comes back for Contact.
 */
function after(
  { width, view, places }: Layout,
  wide: number,
  side: 'left' | 'right',
  /** How far down the first of them it is gone, in screens. */
  gone = 0.2,
): Station[] {
  const { triage, foot } = places;
  const x = side === 'left' ? -3 * wide : width + 3 * wide;
  const away = (y: number): Station => ({
    at: [x, y, 0],
    half: 0.6 * wide,
    turned: 0.5,
  });
  return [
    away(triage.y + gone * view),
    away((triage.y + foot.y) / 2),
    away(foot.y - 0.5 * view),
  ];
}

// ----------------------------------------------------------------------------------- Instrument

/**
 * A chart recorder: a line per repo, ruled across the first screen and down the page after one wide
 * turn. The page says where: data-place="staff" is the stretch across, "lane" the one down.
 */
export function instrument(layout: Layout): Scene {
  const { width, view, height, places } = layout;
  const { staff, lane, model } = places;
  const y = staff.y + staff.height / 2;
  const half = staff.height / 2;
  const turn = staff.x + staff.width;
  const down = lane.x + lane.width / 2;
  const radius = down - turn;
  const around = [0.17, 0.34, 0.5, 0.66, 0.83].map((share): Station => {
    const angle = (share * Math.PI) / 2;
    return {
      at: [
        turn + radius * Math.sin(angle),
        y + radius * (1 - Math.cos(angle)),
        0,
      ],
      half: mix(half, lane.width / 2, share),
    };
  });
  const along = (x: number): Station => ({ at: [x, y, 0], half });
  const on = (page: number): Station => ({
    at: [down, page, 0],
    half: lane.width / 2,
  });
  const from = y + radius;
  const until = height + 0.7 * view;
  const center: Vec = [
    model.x + model.width / 2,
    model.y + model.height / 2,
    0,
  ];
  const size = model.width / 2;
  return {
    plan: {
      start: {
        at: [-0.08 * width, y, 0],
        heading: [1, 0, 0],
        facing: [0, 0, 1],
        half,
      },
      stations: [
        along(turn * 0.35),
        along(turn * 0.75),
        along(turn),
        ...around,
        on(from),
        on(from + radius * 0.4),
        ...[0.25, 0.5, 0.75, 1].map((share) => on(mix(from, until, share))),
      ],
      facing: [0, 0, 1],
      unit: unitOf(width),
      usual: half,
      ruled: true,
    },
    empties: 1,
    models: {
      lily: {
        at: center,
        size,
        tilt: [0.5, 0.3, 0.12],
        spin: 1 / 1100,
      },
      galaxy: {
        at: [center[0] + 0.1 * size, center[1], 0],
        size: size * 1.45,
        tilt: [1.02, 0.1, 0.3],
        spin: 1 / 800,
      },
    },
    camera: withThePage(layout, 1.5 * Math.max(700, width)),
    formed: formedAround(center[1], view),
  };
}

// -------------------------------------------------------------------------------- Long exposure

/** Where the camera stands over the water, and where it looks. */
export interface Shore {
  /** The height of the camera, and how far things are when they are as large as life. */
  high: number;
  lens: number;
  /** Where on the screen it looks: first the horizon, later the water at the middle of what is read. */
  center: [number, number];
  /** The page where the far end of the water is, and how many times farther than life size that is. */
  line: number;
  far: number;
  /** For a scroll: how far down it looks, in radians, and how far along the water it has come. */
  at(scroll: number): { down: number; along: number };
}
/** How far down the camera looks once the horizon is gone. */
const DOWN = 0.82;
const GRID = 8;

/**
 * The page is one tall photograph. First the camera only tilts, so the sky moves up with the headline;
 * then it glides backward over the water, just as fast as the page scrolls. So what lies on the water
 * keeps to the text beside it.
 */
export function shore({ width, view, height }: Layout): Shore {
  const lens = 1.2 * view;
  const high = 0.42 * view;
  const far = 6;
  const steps = Math.ceil((height + 2 * view) / GRID) + 2;
  const down = new Float64Array(steps);
  const along = new Float64Array(steps);
  for (let k = 1; k < steps; k++) {
    // A tilt by an angle moves the picture by the angle times the lens.
    const tilts = 1 - smoothstep(0.35, 1, down[k - 1] / DOWN);
    down[k] = Math.min(
      DOWN,
      down[k - 1] + (GRID * Math.max(tilts, 1e-3)) / lens,
    );
    const sin = Math.sin(Math.max(0.12, down[k]));
    along[k] = along[k - 1] + (GRID * (1 - tilts) * high) / (lens * sin * sin);
  }
  const read = (list: Float64Array, scroll: number) => {
    const at = Math.min(steps - 1.001, Math.max(0, scroll / GRID));
    const k = Math.floor(at);
    return mix(list[k], list[k + 1], at - k);
  };
  const center: Shore['center'] = [width / 2, 0.55 * view];
  return {
    high,
    lens,
    center,
    far,
    line: center[1] + high / far,
    at: (scroll) => ({ down: read(down, scroll), along: read(along, scroll) }),
  };
}

export function exposure(layout: Layout): Scene {
  const { width, view, height, places } = layout;
  const { passage, chapter, about, sky, mail } = places;
  // As in the page's styles. The Eye only goes by the shape of the screen, so that a still of it fits.
  const narrow = width < view;
  const tall = narrow || width < 768;
  const unit = unitOf(width);
  const water = shore(layout);
  const { high, lens, center, line, far } = water;

  // The water's tables, by the place on the page that is at the camera's center when it is read.
  const grid = 4;
  const entries = Math.ceil((height + view) / grid) + 1;
  const table = (value: (scroll: number) => number) =>
    Float64Array.from({ length: entries }, (_, k) =>
      value(Math.max(0, k * grid - center[1])),
    );
  const down = table((scroll) => Math.tan(water.at(scroll).down));
  const along = table((scroll) => water.at(scroll).along);
  const lift = ([x, y, z]: Vec): Vec => {
    if (y <= line)
      return [(x - center[0]) * far, (y - center[1]) * far - high, -lens * far];
    const k = Math.min(entries - 1.001, y / grid);
    const i = Math.floor(k);
    const slope = mix(down[i], down[i + 1], k - i);
    const large = (high * Math.hypot(1, 1 / slope)) / lens;
    return [
      (x - center[0]) * large,
      -Math.max(0, z) * large,
      mix(along[i], along[i + 1], k - i) - high / slope,
    ];
  };

  const radius = narrow
    ? (width / view < 5 / 8 ? 1.08 : 0.82) * width
    : Math.max(0.6 * width, 0.92 * view);
  const eye: Eye = {
    at: [sky.x + sky.width / 2, sky.y + sky.height / 2, 0],
    radius,
    right: [1, 0, 0],
    down: [0, 1, 0],
    band: [narrow ? 0.46 : 0.37, 1],
  };
  // Every ring lets go where it sets.
  const drop = line - eye.at[1];
  const reaches = (r: number) => Math.sqrt(Math.max(0, r * r - drop * drop));
  const sets = (r: number) => Math.asin(Math.min(0.97, Math.max(0, drop / r)));
  const middle = ((eye.band[0] + eye.band[1]) / 2) * radius;
  const heading: Vec = [-Math.sin(sets(middle)), Math.cos(sets(middle)), 0];
  const leaving = (r: number) => ({
    exit: sets(r),
    ahead: (reaches(r) - reaches(middle)) * heading[0],
    rest: (0.9 * (Math.PI - 2 * sets(r))) / (2 * Math.PI),
  });

  const usual = tall ? 13 : 24;
  const wide = tall ? 52 : 118;
  /** Over the water, not in it: half the sheet's turn is above it. */
  const over = (half: number) => 0.45 * half;
  const float = (
    x: number,
    y: number,
    half: number,
    more: Partial<Station> = {},
  ): Station => ({ at: [x, y, over(half)], half, turned: 0.3, ...more });
  const lane = tall ? 0.895 * width : 0.23 * width;
  const beside = (box: Box, share: number) =>
    float(lane, box.y + box.height * share, usual, { braid: 1, turned: 0 });
  const start: Vec = [eye.at[0] + reaches(middle), line, 0];
  const near = 0.96 * view;
  const under = chapter.y + (tall ? 0.3 * view : 0.06 * chapter.height);
  const stations: Station[] = [
    float(
      swing(
        start,
        [width * (tall ? 0.56 : 0.6), near],
        tall ? 0.75 * Math.min(1, view / width) : 1.1,
      ),
      near,
      wide * 1.1,
    ),
    beside(passage, 0.25),
    beside(passage, 0.8),
    // Under the flower. On a phone it is beside the text again after that.
    ...(tall
      ? [
          float(
            swing(
              [lane, passage.y + passage.height],
              [width * 0.6, under],
              0.5,
            ),
            under,
            wide * 0.8,
          ),
          beside(about, 0.15),
          beside(about, 0.7),
        ]
      : [
          float(width * 0.52, under, wide * 0.8),
          float(width * 0.76, chapter.y + 0.6 * chapter.height, wide),
        ]),
    // Far away on the water nothing is quite out of sight, so it goes out as well.
    ...after(layout, wide, 'right', tall ? 0.2 : 0).map((station) => ({
      ...station,
      at: [station.at[0], station.at[1], over(station.half)] as Vec,
      gain: 0,
    })),
    // And across the water under the address.
    float(width * 0.6, mail.y + mail.height + 0.1 * view, wide),
    float(-0.2 * width, height + 0.5 * view, wide),
  ];

  const { model } = places;
  const heart = model.y + model.height / 2;
  const place = lift([model.x + model.width / 2, heart, 0]);
  const large = (high * Math.hypot(1, 1 / Math.tan(DOWN))) / lens;
  const size = (model.width / 2) * large;
  const models: Scene['models'] = {
    lily: {
      at: [place[0], -0.1 * size, place[2]],
      size,
      // Open to the sky, and leaning toward the viewer a little.
      tilt: [Math.PI / 2 - 0.34, 0, 0.2],
      spin: 1 / 1100,
    },
    galaxy: {
      at: [place[0] + (tall ? 0 : 0.14 * size), -6, place[2]],
      size: size * 1.65,
      tilt: [Math.PI / 2 - 0.06, 0, 0],
      spin: 1 / 800,
    },
  };
  return {
    eye,
    plan: {
      start: {
        at: start,
        heading,
        facing: [0, 0, 1],
        half:
          ((reaches(radius) - reaches(eye.band[0] * radius)) / 2) * heading[1],
      },
      leaves: 560 * unit,
      water: { grid, down, along },
      stations,
      facing: [0, 0, 1],
      unit,
      // On the water plaits look shorter than they are.
      usual: 1.5 * usual,
    },
    empties: view * 0.95,
    leaving,
    lift,
    water,
    models,
    camera: (scroll) => {
      const now = water.at(scroll);
      const [c, s] = [Math.cos(now.down), Math.sin(now.down)];
      return {
        turn: [1, 0, 0, 0, c, -s, 0, s, c],
        at: [0, -high, now.along],
        lens,
        center,
      };
    },
    formed: formedAround(heart, view),
  };
}

/** What the renderer needs per thread: middle radius and half width in pixels, and its place in the band. */
export function ringsOf(
  { radius, band }: Eye,
  threads: { inner: number; outer: number }[],
  share = 0.78,
): [middle: number, half: number, across: number, breadth: number][] {
  const [inner, outer] = [threads[0].inner, threads.at(-1)!.outer];
  const place = (r: number) =>
    mix(band[0], band[1], (r - inner) / (outer - inner));
  return threads.map((thread) => {
    const [a, b] = [place(thread.inner), place(thread.outer)];
    const middle = (a + b) / 2;
    const across = ((middle - band[0]) / (band[1] - band[0])) * 2 - 1;
    return [
      middle * radius,
      ((b - a) / 2) * radius * share,
      across,
      ((b - a) / (band[1] - band[0])) * share,
    ];
  });
}

export const scenes: Record<DirectionName, (layout: Layout) => Scene> = {
  colossal,
  instrument,
  exposure,
};
