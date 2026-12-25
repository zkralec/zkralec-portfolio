/**
 * Where the ribbon at /lab/ribbon swims: one long curve down the page, built from the measured
 * positions of its text and poster slots. Plain numbers, no DOM and no clock, so the worker can work
 * it out and a test can check it. All distances are CSS pixels, measured from the page's top left.
 *
 * The curve is made in three steps. A few waypoints say which side of the text to pass and how far
 * to lean out; a smooth spline goes through them; then the curve is relaxed like a bent strip of
 * steel while every line of text and every ring pushes it away. Its width is whatever room is left.
 *
 * It starts at the right side of the Eye and ends at the right side of the closing Eye at Contact,
 * where rings that turn clockwise move straight down. There the ribbon is as wide as the rings are,
 * so each thread leaves its own ring, and enters its own, without a bend.
 */

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A poster slot, and what the repo behind it has to fill a ring with, if there is a repo. */
export interface Slot extends Box {
  id: string;
  thread?: SlotThread;
}

export interface SlotThread {
  ring: number;
  lines: number;
  commits: number;
  /** Per commit, in order: where its star is around the ring, 0 to 1, and its size in disc radii. */
  stars: { turn: number; size: number }[];
}

export interface PageLayout {
  width: number;
  height: number;
  /** The height of the screen. */
  view: number;
  /** The Eye: its center and radius, and where its picture ends. */
  eye: { x: number; y: number; radius: number; bottom: number };
  /** The Eye's hole and rim, in disc radii. */
  band: [number, number];
  /** The Eye at Contact: its center, its radius, and its hole in disc radii. */
  closing: { x: number; y: number; radius: number; hole: number };
  /** Every line of text, every chip and every button. */
  text: Box[];
  slots: Slot[];
  /** Threads that would like a small loop of their own somewhere along the way. */
  small?: SlotThread[];
  /** Tops of the sections after the hero, in order. */
  sections: { id: string; y: number; bottom: number }[];
}

/** A ring in a poster slot, hanging off the ribbon by one point. */
export interface Loop {
  slot: string;
  /** Index of the thread that curls up here. */
  ring: number;
  x: number;
  y: number;
  /** The middle of the ring's band, and the band's width. */
  radius: number;
  band: number;
  /** How far along the route it hangs, and how far its center is from there. */
  at: number;
  distance: number;
  /** Diameters: of a line, and what a star's is multiplied by. */
  line: number;
  star: number;
  /** What the strength of its lines is multiplied by. */
  bright: number;
  /**
   * Per commit, how far its star moves so that none covers another: along the ring in CSS pixels, and
   * its place across the band, from -1 to 1.
   */
  spread: number[];
}

/** One end of the route, inside an Eye. */
export interface End {
  /** How long it is, in CSS pixels along the route. */
  length: number;
  /** How far under or over the Eye's center the innermost and the outermost thread pass. */
  inner: number;
  outer: number;
}

export interface Route {
  /** Length along the curve between two samples. */
  step: number;
  count: number;
  /** x and y per sample. */
  points: Float32Array;
  /** Per sample, the way from the middle of the ribbon to its left edge, as x and y. */
  sides: Float32Array;
  /** Half the ribbon's width per sample, and what it usually is. */
  half: Float32Array;
  usual: number;
  /** Per sample: 0 where threads lie as they do in an Eye, 1 where they are a ribbon. */
  ease: Float32Array;
  /**
   * How far the ribbon could open to its left and to its right without touching text or a ring, two
   * numbers per sample. Where there's no room it is narrower than usual instead.
   */
  fan: Float32Array;
  /** Per sample: 1 in the middle of the widest places, where the ribbon can come close to the viewer. */
  near: Float32Array;
  /** Per sample: 0 near either Eye, where threads keep the order of their rings, 1 between them. */
  free: Float32Array;
  exit: End;
  entry: End;
  loops: Loop[];
  /** Small loops for the threads in `small`, as many as fit in the open spaces. */
  asides: Loop[];
  /** The least space the ribbon's edge leaves to any text. */
  clearance: number;
}

const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));
const mix = (a: number, b: number, share: number) => a + (b - a) * share;

/** A steady number in 0 to 1 per index, so the curves are uneven the same way every time. */
const uneven = (index: number) => {
  const x = Math.sin(index * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};

type Point = [number, number];
type Side = 'left' | 'right';
/** A waypoint, and the side of the text it passes on. `free` where a gap lets it cross. */
type Waypoint = [x: number, y: number, side?: Side | 'free'];

// ----------------------------------------------------------------------------------------- Sizes

/** Sizes that grow from a phone to a desktop. */
export function sizesFor(width: number) {
  const share = clamp((width - 390) / (1440 - 390), 0, 1);
  return {
    share,
    /** The least space between the ribbon and any text. */
    clear: width < 768 ? 8 : 14,
    /** Half the ribbon's usual width. */
    half: mix(17, 42, share),
    /** Between the ribbon and a ring hanging from it. */
    gap: mix(7, 15, share),
    /** The usual distance from one bend to the next. */
    bend: mix(230, 330, share),
  };
}

/** The share of a ring's band that its lines should cover. Below it a ring looks unfinished. */
const COVER = 0.34;

/**
 * How to draw a repo's ring so that it fills its slot. A repo with few lines gets a slimmer band and
 * larger lines, one with few commits larger stars. Every line and every star is still a real one.
 */
export function ringLook(
  outer: number,
  { lines, commits }: Pick<SlotThread, 'lines' | 'commits'>,
) {
  const large = clamp(outer / 150, 0.6, 1.2);
  const band = clamp(
    (lines * 0.785) / (COVER * 2 * Math.PI * outer),
    30 * large,
    52 * large,
  );
  const radius = outer - band / 2;
  const area = 2 * Math.PI * radius * band;
  const line = clamp(
    Math.sqrt((COVER * area) / (lines * 0.785)),
    1,
    3.1 * Math.sqrt(large),
  );
  const star = clamp(4 / commits ** 0.36, 1, 2.6) * large;
  // What the lines still don't cover, their strength makes up for.
  const cover = (lines * 0.785 * line ** 2) / area;
  const bright = clamp(COVER / cover, 0.75, 1) * clamp(1.5 * line, 1.5, 2.6);
  return { radius, band, line, star, bright };
}

/** Moves the stars of a small ring apart until each stands by itself. */
export function spreadStars(
  stars: SlotThread['stars'],
  { radius, band, star }: { radius: number; band: number; star: number },
  disc: number,
): number[] {
  const around = 2 * Math.PI * radius;
  const at = stars.map(({ turn }, i) => ({
    along: turn * around,
    // Golden steps: a run of small commits doesn't line up.
    over: ((((i + 0.5) * 0.618034) % 1) - 0.5) * 0.62 * band,
  }));
  const size = stars.map((each) => Math.max(2.5, each.size * disc) * star);
  for (let round = 0; round < 60; round++)
    for (let i = 0; i < at.length; i++)
      for (let k = i + 1; k < at.length; k++) {
        let dx = at[k].along - at[i].along;
        dx -= Math.round(dx / around) * around;
        const dy = at[k].over - at[i].over;
        const apart = Math.hypot(dx, dy) || 1;
        const short = 0.62 * (size[i] + size[k]) + 2 - apart;
        if (short <= 0) continue;
        // Mostly along the ring: across it there's only the band.
        const push = (0.5 * short) / apart;
        at[i].along -= dx * push || -0.5;
        at[k].along += dx * push || 0.5;
        at[i].over = clamp(at[i].over - dy * push, -0.42 * band, 0.42 * band);
        at[k].over = clamp(at[k].over + dy * push, -0.42 * band, 0.42 * band);
      }
  return at.flatMap(({ along, over }, i) => [
    along - stars[i].turn * around,
    (2 * over) / band,
  ]);
}

// ------------------------------------------------------------------------------------- Waypoints

/** What the plan needs to know about the text around a height on the page. */
function surroundings(layout: PageLayout) {
  const { text, width } = layout;
  const near = (top: number, bottom: number) =>
    text.filter((box) => box.y < bottom && box.y + box.height > top);
  return {
    /** The free strip between the text and one side of the screen. */
    edge: (side: Side, top: number, bottom: number) =>
      side === 'left'
        ? Math.min(width, ...near(top, bottom).map((box) => box.x))
        : Math.max(0, ...near(top, bottom).map((box) => box.x + box.width)),
    /** Where the last text above a height ends, and where the first text below it starts. */
    above: (y: number) =>
      Math.max(
        0,
        ...text.filter((box) => box.y < y).map((box) => box.y + box.height),
      ),
    below: (y: number) =>
      Math.min(
        layout.height,
        ...text.filter((box) => box.y >= y).map((box) => box.y),
      ),
  };
}

/** How far the ribbon may lean in for every pixel it is past the end of a line. */
const LEAN = 0.62;

function plan(layout: PageLayout, tall: number) {
  const { width, eye, closing } = layout;
  const sizes = sizesFor(width);
  const { half, clear, gap, bend } = sizes;
  const around = surroundings(layout);
  const way: Waypoint[] = [];
  const loops: Omit<Loop, 'at' | 'distance'>[] = [];
  let count = 0;
  const next = () => uneven(++count);

  /** The middles of the gaps between sections that are tall enough to swim through. */
  const open = layout.sections
    .map(({ y }) => [around.above(y), around.below(y)])
    .filter(([top, bottom]) => bottom - top > CROSSES[0] * (half + clear))
    .map(([top, bottom]) => (top + bottom) / 2);

  /**
   * Down beside the text on one side, leaning in and out at uneven intervals. Where there is no room
   * the ribbon leaves the screen until there is.
   */
  const lane = (side: Side, from: number, to: number) => {
    const inward = side === 'left' ? 1 : -1;
    const screen = side === 'left' ? 0 : width;
    let y = from + bend * (0.3 + 0.2 * next());
    let leansIn = next() > 0.5;
    const gaps = open.filter((middle) => middle > from && middle < to);
    while (y < to - 0.25 * bend) {
      // Between two sections there is room to swing in, so a bend always falls there.
      if (gaps.length && gaps[0] - y < 0.6 * bend) y = gaps.shift()!;
      const reach = 0.24 * bend;
      const room = Math.abs(around.edge(side, y - reach, y + reach) - screen);
      // As far in as the text allows, but never past a fifth of the page.
      const most = Math.min(room - clear - half, 0.16 * width);
      const least = -0.45 * half;
      const hidden = -(half + 14);
      if (room > 5 * half + clear) leansIn = true;
      const x =
        most + half < 22
          ? hidden
          : leansIn
            ? most - 0.25 * next() * Math.max(0, most - least)
            : mix(least, most, 0.3 * next());
      way.push([screen + inward * x, y, side]);
      leansIn = !leansIn;
      y += bend * (0.55 + 0.4 * next());
    }
  };

  /** Across the page through a gap in the text, in one loose wave. */
  const cross = (toRight: boolean, top: number, bottom: number) => {
    const middle = (top + bottom) / 2;
    const swing = Math.max(0, (bottom - top) / 2 - clear - half) * 0.9;
    const at = (share: number) => (toRight ? share : 1 - share) * width;
    way.push([at(0.2), middle + swing * (0.4 + 0.4 * next()), 'free']);
    way.push([at(0.48 + 0.08 * next()), middle - swing * (0.7 + 0.3 * next())]);
    way.push([at(0.8), middle + swing * (0.3 + 0.5 * next()), 'free']);
  };

  // Out of the Eye: under the headline, as low as the caption allows, and down past the introduction.
  const links = around.above(eye.bottom - 1);
  const caption = around.below(eye.bottom - 1);
  const shelf = Math.max(
    (links + caption) / 2,
    caption - clear - half * WIDEST - 4,
  );
  way.push(
    [eye.x, shelf],
    [eye.x - 0.07 * width, shelf],
    [0.22 * width, shelf],
    [0.075 * width, shelf + 1.9 * half],
  );

  // Rows of poster slots, crossed one way and then the other.
  const rows: Slot[][] = [];
  for (const slot of [...layout.slots].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.at(-1);
    if (row && slot.y < row[0].y + row[0].height / 2) row.push(slot);
    else rows.push([slot]);
  }
  let from = shelf + 3.2 * half;
  let side: Side = 'left';
  for (const row of rows) {
    const toRight: boolean = side === 'left';
    const ahead = toRight ? 1 : -1;
    const [{ y: top, height }] = row;
    lane(side, from, top - 0.05 * height);
    const ordered = toRight ? row : [...row].reverse();
    const outer = (0.93 * height - 2 * half - gap) / 2;
    // Going right a ring hangs below the ribbon, going left it sits above: always clockwise.
    const crest = toRight
      ? top + 0.03 * height + half
      : top + 0.97 * height - half;
    ordered.forEach((slot, i) => {
      const middle = slot.x + slot.width / 2;
      if (i > 0) {
        // Between two slots it dips toward the rings.
        const between = (ordered[i - 1].x + slot.x + slot.width) / 2;
        way.push([
          between + ahead * 0.02 * width * (next() - 0.5),
          crest + ahead * outer * (0.72 + 0.2 * next()),
        ]);
      }
      if (!slot.thread) {
        // Nothing hangs here, so the ribbon takes the slot for itself.
        way.push(
          [middle - ahead * 0.16 * slot.width, slot.y + 0.4 * slot.height],
          [middle + ahead * 0.22 * slot.width, slot.y + 0.52 * slot.height],
        );
        if (i === ordered.length - 1)
          way.push([
            middle + ahead * (0.5 * slot.width + 0.5 * half),
            slot.y + 0.88 * slot.height,
          ]);
        return;
      }
      const size = outer * (i ? 0.93 : 1);
      const x = middle + ahead * 0.03 * slot.width;
      const y = crest + ahead * (half + gap + size);
      const look = ringLook(size, slot.thread);
      loops.push({
        slot: slot.id,
        ring: slot.thread.ring,
        x,
        y,
        ...look,
        spread: spreadStars(slot.thread.stars, look, layout.eye.radius),
      });
      if (!i)
        way.push([
          x - ahead * (size + 0.5 * half + 0.02 * width),
          crest + ahead * 0.62 * size,
        ]);
      way.push([x - ahead * 0.1 * size, crest]);
      if (i === ordered.length - 1)
        way.push([x + ahead * (size + 1.2 * half), crest + ahead * 0.7 * size]);
    });
    side = toRight ? 'right' : 'left';
    from = top + height * (toRight ? 0.8 : 0.92);
  }

  // Through the gap above Other work, then down its right side.
  const section = (id: string) =>
    layout.sections.find((each) => each.id === id);
  const other = section('other-work');
  const experience = section('experience');
  const contact = section('contact');
  /** The gap in the text around a height, or none if it's too low to swim through. */
  const gapAt = (y: number) => [around.above(y), around.below(y)] as const;
  if (other) {
    const [top, bottom] = gapAt(other.y);
    lane(side, from, top - 0.2 * bend);
    if (side === 'left') cross(true, top, bottom);
    from = bottom;
    side = 'right';
  }

  // Into the closing Eye from its left: over its hole and down into the right side of its rings.
  const over = closing.hole * closing.radius + half * WIDEST;
  const top = closing.y - over;
  if (experience && contact && closing.x > 0.55 * width) {
    // Two columns: back across the page, then down the gap between them, swinging out to the left
    // where the left one is empty.
    const [above, below] = gapAt(experience.y);
    lane('right', from, above - 0.1 * bend);
    const column = Math.min(
      ...layout.text
        .filter((box) => box.y > experience.y && box.y < contact.y)
        .filter((box) => box.x > 0.34 * width)
        .map((box) => box.x),
    );
    const last = around.above(contact.y);
    /** Where the left column's text ends around a height. */
    const edge = (y: number, reach: number) =>
      Math.max(
        0,
        ...layout.text
          .filter((box) => box.y < y + reach && box.y + box.height > y - reach)
          .map((box) => box.x + box.width)
          .filter((end) => end < column),
      );
    const swing = Math.max(0, (below - above) / 2 - clear - half) * 0.8;
    const middle = (above + below) / 2;
    const most = column - clear - half;
    way.push(
      [0.9 * width, middle - swing * 0.9, 'free'],
      [0.74 * width, middle + swing * 0.5, 'free'],
      [column + 0.06 * width, middle - swing * 0.3, 'free'],
    );
    let toLeft = false;
    let x = column;
    for (let y = below + 0.25 * bend; y < last - 0.1 * bend;) {
      const tall = bend * (0.75 + 0.5 * next());
      const near = edge(y, 0.12 * bend);
      // It leans out as far as the text around the whole bend allows, and never faster than it falls.
      const least = Math.max(
        Math.min(most, edge(y, 0.55 * bend) + clear + half),
        x - 0.95 * tall,
        most - 0.32 * width,
      );
      x =
        near > most - half
          ? (near + column) / 2
          : toLeft
            ? mix(least, most, 0.3 * next())
            : mix(least, most, 0.72 + 0.28 * next());
      way.push([x, y]);
      toLeft = !toLeft;
      y += tall;
    }
    way.push(
      [column - 0.2 * half, mix(last, top, 0.35)],
      [mix(column, closing.x, 0.42), top + 0.12 * half],
    );
  } else {
    // One column: down one side of the text and then the other, changing sides between sections.
    const stops = layout.sections
      .filter(({ y }) => y > from && y <= (contact?.y ?? layout.height))
      .map(({ y }) => gapAt(y));
    for (const [above, below] of stops) {
      lane(side, from, above - 0.2 * bend);
      if (below - above > tall * (half + clear)) {
        cross(side === 'left', above, below);
        side = side === 'left' ? 'right' : 'left';
      }
      from = below;
    }
    const before = around.above(closing.y - 0.9 * closing.radius);
    lane(side, from, before - 0.3 * bend);
    if (side === 'right')
      way.push(
        [width + half + 14, before - 0.3 * bend, 'free'],
        [0.7 * width, before + clear + half],
        [0.2 * width, before + clear + half],
      );
    way.push([closing.x - 0.8 * closing.radius, top - 0.4 * half]);
  }
  way.push([closing.x - 0.07 * width, top], [closing.x, top]);

  /**
   * Moves a point beside the text to where the ribbon has room, whatever the curve did there. Past
   * the end of a line it may lean in, the further away the more, so it never turns a corner.
   */
  const beside = ([x, y]: Point, side: Side): Point => {
    let edge = side === 'left' ? Infinity : -Infinity;
    for (const box of layout.text) {
      const past = Math.max(box.y - y, y - box.y - box.height) - clear;
      if (past > 2 * bend) continue;
      const lean = LEAN * Math.max(0, past) - clear - half;
      edge =
        side === 'left'
          ? Math.min(edge, box.x + lean)
          : Math.max(edge, box.x + box.width - lean);
    }
    return [side === 'left' ? Math.min(x, edge) : Math.max(x, edge), y];
  };
  return { way, loops, sizes, shelf, top, beside };
}

// ------------------------------------------------------------------------------ In and out of an Eye

/** The ribbon is at most this much wider than usual. */
const WIDEST = 1.07;

/** How square the way out of an Eye is: 2 would be an ellipse. More keeps clear of the text inside. */
const SQUARE = 2.6;

/**
 * A quarter turn around an Eye's center, from its right side (1, 0) to straight below it (0, 1), as
 * shares of its two half axes. Every thread takes the same one with axes of its own, longer ones
 * the farther out its ring is, so no two of them ever meet.
 */
const QUARTER: Point[] = Array.from({ length: 241 }, (_, i) => {
  const angle = (i / 240) * (Math.PI / 2);
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const r = (c ** SQUARE + s ** SQUARE) ** (-1 / SQUARE);
  return i === 240 ? [0, 1] : [c * r, s * r];
});

/** A quarter with these half axes, by the distance along it. */
function quarter(across: number, down: number) {
  const lengths = [0];
  for (let i = 1; i < QUARTER.length; i++)
    lengths.push(
      lengths[i - 1] +
        Math.hypot(
          (QUARTER[i][0] - QUARTER[i - 1][0]) * across,
          (QUARTER[i][1] - QUARTER[i - 1][1]) * down,
        ),
    );
  const length = lengths.at(-1)!;
  return {
    length,
    /** The shares of both axes at a distance from the Eye's right side. */
    at(distance: number): Point {
      const d = clamp(distance, 0, length);
      let i = 1;
      while (i < lengths.length - 1 && lengths[i] < d) i++;
      const t = (d - lengths[i - 1]) / (lengths[i] - lengths[i - 1] || 1);
      const [a, b] = [QUARTER[i - 1], QUARTER[i]];
      return [mix(a[0], b[0], t), mix(a[1], b[1], t)];
    },
  };
}

// ----------------------------------------------------------------------------------------- Curve

/** Second derivatives of the natural cubic spline through values v at the parameters t. */
function bends(t: number[], v: number[]) {
  const n = t.length;
  const m = new Float64Array(n);
  const upper = new Float64Array(n);
  const right = new Float64Array(n);
  for (let i = 1; i < n - 1; i++) {
    const [a, b] = [t[i] - t[i - 1], t[i + 1] - t[i]];
    const pivot = 2 * (a + b) - a * upper[i - 1];
    upper[i] = b / pivot;
    right[i] =
      (6 * ((v[i + 1] - v[i]) / b - (v[i] - v[i - 1]) / a) - a * right[i - 1]) /
      pivot;
  }
  for (let i = n - 2; i > 0; i--) m[i] = right[i] - upper[i] * m[i + 1];
  return m;
}

/** A curve with no kinks through every waypoint, as points about `step` apart. */
function spline(
  way: Waypoint[],
  step: number,
  beside: (point: Point, side: Side) => Point,
): Point[] {
  // Between chord length and its square root: loose bends, no loops where waypoints sit close together.
  const t = [0];
  for (let i = 1; i < way.length; i++)
    t.push(
      t[i - 1] +
        Math.hypot(way[i][0] - way[i - 1][0], way[i][1] - way[i - 1][1]) ** 0.8,
    );
  const axes = ([0, 1] as const).map((k) => way.map((point) => point[k]));
  const second = axes.map((v) => bends(t, v));
  const out: Point[] = [];
  for (let i = 1; i < way.length; i++) {
    const h = t[i] - t[i - 1];
    const pieces = Math.max(2, Math.ceil(h ** 1.25 / (step * 0.5)));
    for (let k = i === 1 ? 0 : 1; k <= pieces; k++) {
      const b = k / pieces;
      const a = 1 - b;
      const point = axes.map(
        (v, axis) =>
          a * v[i - 1] +
          b * v[i] +
          ((a ** 3 - a) * second[axis][i - 1] +
            (b ** 3 - b) * second[axis][i]) *
            ((h * h) / 6),
      ) as Point;
      const sides = [way[i - 1][2], way[i][2]];
      const side = sides[1] ?? sides[0];
      out.push(
        side && side !== 'free' && !sides.includes('free')
          ? beside(point, side)
          : point,
      );
    }
  }
  return even(out, step);
}

/** The same curve as points exactly `step` apart. */
function even(points: Point[], step: number): Point[] {
  const out: Point[] = [points[0]];
  let left = step;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let at = left;
    for (; at <= length; at += step)
      out.push([mix(a[0], b[0], at / length), mix(a[1], b[1], at / length)]);
    left = at - length;
  }
  return out;
}

/** Everything the ribbon has to stay clear of, looked up by height. */
export function obstacles(
  text: Box[],
  rings: { x: number; y: number; outer: number; gap: number }[],
) {
  const ROW = 80;
  const rows = new Map<number, Box[]>();
  for (const box of text)
    for (
      let row = Math.floor(box.y / ROW);
      row <= Math.floor((box.y + box.height) / ROW);
      row++
    )
      rows.set(row, [...(rows.get(row) ?? []), box]);
  /** The nearest text within `reach`: how far away it is, and which way leads out. */
  const text_ = (x: number, y: number, reach: number) => {
    let found = { distance: reach, x: 0, y: 0 };
    for (
      let row = Math.floor((y - reach) / ROW);
      row <= Math.floor((y + reach) / ROW);
      row++
    )
      for (const box of rows.get(row) ?? []) {
        const dx = x - clamp(x, box.x, box.x + box.width);
        const dy = y - clamp(y, box.y, box.y + box.height);
        let distance = Math.hypot(dx, dy);
        if (distance >= found.distance) continue;
        if (distance > 0) {
          found = { distance, x: dx / distance, y: dy / distance };
          continue;
        }
        // Inside: out by the nearest side.
        const sides = [
          [x - box.x, -1, 0],
          [box.x + box.width - x, 1, 0],
          [y - box.y, 0, -1],
          [box.y + box.height - y, 0, 1],
        ].sort((a, b) => a[0] - b[0]);
        distance = -sides[0][0];
        if (distance < found.distance)
          found = { distance, x: sides[0][1], y: sides[0][2] };
      }
    return found;
  };
  return { text: text_, rings };
}

/** How many times the curve is bent and pushed, and how often the text is looked up meanwhile. */
const ROUNDS = 100;
const LOOK = 4;

/**
 * Bends the curve smooth while text and rings push it away. `wanted` is half its width there. The
 * points before `first` and after `last` stay where they are.
 */
function relax(
  curve: Point[],
  wanted: (i: number) => number,
  clear: number,
  blocks: ReturnType<typeof obstacles>,
  first: number,
  last: number,
): Point[] {
  const n = curve.length;
  const guide = Float64Array.from(curve.flat());
  const at = guide.slice();
  const moved = new Float64Array(n * 2);
  const need = Float64Array.from(curve, (_, i) => clear + wanted(i) + 2);
  // The straight edge of whatever is nearest: which way leads out, and how far along it is enough.
  const wall = new Float64Array(n * 3);
  for (let round = 0; round < ROUNDS; round++) {
    const loose = 0.012 * (1 - round / ROUNDS);
    for (let k = first * 2; k <= last * 2 + 1; k++)
      moved[k] =
        (4 * (at[k - 2] + at[k + 2]) - at[k - 4] - at[k + 4] - 6 * at[k]) / 14 +
        (guide[k] - at[k]) * loose;
    for (let k = first * 2; k <= last * 2 + 1; k++) at[k] += moved[k];
    if (round % LOOK === 0)
      for (let i = first; i <= last; i++) {
        const [x, y] = [at[i * 2], at[i * 2 + 1]];
        const reach = need[i] + 24;
        const near = blocks.text(x, y, reach);
        const open = near.distance >= reach;
        wall[i * 3] = near.x;
        wall[i * 3 + 1] = near.y;
        wall[i * 3 + 2] = open
          ? -Infinity
          : near.x * x + near.y * y + need[i] - near.distance;
      }
    for (let i = first; i <= last; i++) {
      const [x, y] = [at[i * 2], at[i * 2 + 1]];
      const short = wall[i * 3 + 2] - (wall[i * 3] * x + wall[i * 3 + 1] * y);
      if (short > 0) {
        at[i * 2] += wall[i * 3] * short * 0.5;
        at[i * 2 + 1] += wall[i * 3 + 1] * short * 0.5;
      }
      for (const ring of blocks.rings) {
        const [dx, dy] = [x - ring.x, y - ring.y];
        const least = ring.outer + ring.gap + need[i] - clear;
        if (Math.abs(dy) >= least || Math.abs(dx) >= least) continue;
        const d = Math.hypot(dx, dy) || 1;
        if (d < least) {
          at[i * 2] += (dx / d) * (least - d) * 0.5;
          at[i * 2 + 1] += (dy / d) * (least - d) * 0.5;
        }
      }
    }
  }
  return curve.map((_, i) => [at[i * 2], at[i * 2 + 1]]);
}

const blur = (values: Float32Array, reach: number, times: number) => {
  let from = values;
  for (let time = 0; time < times; time++) {
    const out = new Float32Array(from.length);
    for (let i = 0; i < from.length; i++) {
      let sum = 0;
      for (let k = -reach; k <= reach; k++)
        sum += from[clamp(i + k, 0, from.length - 1)];
      out[i] = sum / (2 * reach + 1);
    }
    from = out;
  }
  return from;
};

/** Samples in a finished route: what fits in one row of a texture on every device. */
const SAMPLES = 2048;

/** The smallest of the values around each one, up to `reach` away. */
const least = (values: Float32Array, reach: number) =>
  values.map((_, i) =>
    Math.min(...values.subarray(Math.max(0, i - reach), i + reach + 1)),
  );

/**
 * The largest values that stay at or below the given ones and change by no more than `slope` from one
 * to the next.
 */
const gentle = (values: Float32Array, slope: number) => {
  const out = values.slice();
  for (let i = 1; i < out.length; i++)
    out[i] = Math.min(out[i], out[i - 1] + slope);
  for (let i = out.length - 2; i >= 0; i--)
    out[i] = Math.min(out[i], out[i + 1] + slope);
  return out;
};

/** What the styles need to know about the space around a finished curve. */
interface Track {
  layout: PageLayout;
  sizes: ReturnType<typeof sizesFor>;
  blocks: ReturnType<typeof obstacles>;
  points: Float32Array;
  sides: Float32Array;
  half: Float32Array;
  bent: Float32Array;
  step: number;
  /** The first and the last sample that belong to the ribbon, not to an Eye. */
  first: number;
  last: number;
}

/** How far the ribbon can open to either side, and where it can come close. */
function spaces(track: Track) {
  const { layout, sizes, blocks, points, sides, half, bent, step } = track;
  const { first, last } = track;
  const { clear, gap, share } = sizes;
  const most = mix(150, 330, share);
  const STEP = 6;
  /** How sharp the sharpest bend nearby is: threads on its inside need room to turn. */
  const around = Math.round(60 / step);
  const sharp = (sign: number) =>
    least(
      bent.map((b) => (b * sign > 1e-5 ? 0.62 / (b * sign) : 1e4)),
      around,
    );
  const fan = new Float32Array(SAMPLES * 2);
  for (const [k, sign] of [
    [0, 1],
    [1, -1],
  ]) {
    const open = new Float32Array(SAMPLES);
    const inside = sharp(sign);
    for (let i = first; i <= last; i++) {
      const length = Math.hypot(sides[i * 2], sides[i * 2 + 1]) || 1;
      const nx = (sign * sides[i * 2]) / length;
      const ny = (sign * sides[i * 2 + 1]) / length;
      // On the inside of a bend threads would meet beyond its center.
      const end = Math.min(most, inside[i]);
      let w = 0;
      while (w + STEP <= end) {
        const x = points[i * 2] + nx * (w + STEP);
        const y = points[i * 2 + 1] + ny * (w + STEP);
        if (x < -90 || x > layout.width + 90) break;
        // Rings are still turning up there.
        if (y < layout.eye.bottom && w + STEP > half[i]) break;
        if (blocks.text(x, y, clear + 8).distance < clear + 3) break;
        if (
          blocks.rings.some(
            (ring) =>
              Math.hypot(x - ring.x, y - ring.y) < ring.outer + 0.5 * gap,
          )
        )
          break;
        w += STEP;
      }
      open[i] = w;
    }
    // It opens and closes over a long way, so no thread has to turn back on itself.
    const slope = 0.42 * step;
    const reach = Math.round((0.12 * sizes.bend) / step);
    const smooth = blur(gentle(open, slope), reach, 3);
    for (let i = 0; i < SAMPLES; i++) {
      const room = Math.min(open[i], smooth[i]);
      const tight = Math.min(0.62 * half[i], open[i]);
      const wide = clamp((room / sizes.half - 1.05) / 1.2, 0, 1);
      fan[i * 2 + k] = mix(tight, room, wide * wide * (3 - 2 * wide));
    }
  }

  // Close passes: the widest places, a screen apart.
  const near = new Float32Array(SAMPLES);
  const total = near.map((_, i) => fan[i * 2] + fan[i * 2 + 1]);
  const long = mix(300, 430, share);
  const taken: number[] = [];
  const order = Array.from(total.keys()).sort((a, b) => total[b] - total[a]);
  for (const i of order) {
    if (total[i] < mix(3.4, 4.4, share) * sizes.half) break;
    if (taken.some((k) => Math.abs(k - i) * step < 2.3 * long)) continue;
    taken.push(i);
    if (taken.length === 8) break;
  }
  for (const at of taken)
    for (let i = 0; i < SAMPLES; i++) {
      const d = Math.abs(i - at) * step;
      if (d < long)
        near[i] = Math.max(near[i], 0.5 + 0.5 * Math.cos((Math.PI * d) / long));
    }

  const free = near.map((_, i) => {
    const ramp = (from: number) => {
      const t = clamp((from * step) / mix(170, 330, share), 0, 1);
      return t * t * (3 - 2 * t);
    };
    return ramp(i - first) * ramp(last - i);
  });
  return { fan, near, free };
}

/**
 * Small loops hang above this. Farther down a thread would have to wind onto the closing Eye before it
 * has let go of its loop, which takes it the last two screens of the page: see ribbon-motion.ts.
 */
const lowest = ({ height, view }: PageLayout) => height - 2.15 * view;

/** Finds each small thread an open place to hang from the ribbon, spread out over the page. */
function hang(track: Track, loops: Loop[]): Loop[] {
  const { layout, sizes, blocks, points, sides, half, step } = track;
  const { clear, gap, share } = sizes;
  const small = [...(layout.small ?? [])].sort((a, b) => b.lines - a.lines);
  if (!small.length) return [];
  const largest = Math.log(small[0].lines);
  const outers = small.map(
    ({ lines }) => mix(18, 38, share) * mix(1, 1.35, Math.log(lines) / largest),
  );
  const room = Math.max(...outers);
  /** Where a loop would hang from a sample, if nothing is in its way there. */
  const berth = (i: number, outer: number) => {
    const out = half[i] + 0.7 * gap + outer;
    const x = points[i * 2] - (sides[i * 2] / half[i]) * out;
    const y = points[i * 2 + 1] - (sides[i * 2 + 1] / half[i]) * out;
    if (x < outer + 6 || x > layout.width - outer - 6) return;
    if (y < layout.eye.bottom + outer || y > lowest(layout) - outer) return;
    // A loop in a slot would look like that project's repo.
    if (
      layout.slots.some(
        (slot) =>
          x > slot.x - outer &&
          x < slot.x + slot.width + outer &&
          y > slot.y - outer &&
          y < slot.y + slot.height + outer,
      )
    )
      return;
    const reach = outer + clear + 4;
    if (blocks.text(x, y, reach).distance < reach) return;
    if (
      loops.some(
        (l) =>
          Math.hypot(x - l.x, y - l.y) < outer + l.radius + l.band / 2 + gap,
      )
    )
      return;
    // The ribbon's other bends keep their distance too.
    for (let k = track.first; k <= track.last; k += 4) {
      const least = outer + half[k] + 0.3 * gap;
      if (Math.abs(points[k * 2 + 1] - y) > least) continue;
      if (Math.hypot(points[k * 2] - x, points[k * 2 + 1] - y) < least) return;
    }
    return { x, y };
  };
  const spots: number[] = [];
  const from = track.first + Math.round(200 / step);
  for (let i = from; i < track.last - Math.round(500 / step); i += 2)
    if (berth(i, room)) spots.push(i);
  // As far apart as they go.
  let apart = (track.last - from) / small.length;
  let chosen: number[] = [];
  for (; apart > (2.6 * room) / step; apart *= 0.92) {
    chosen = [];
    for (const i of spots)
      if (!chosen.length || i - chosen.at(-1)! >= apart) chosen.push(i);
    if (chosen.length >= small.length) break;
  }
  // Steps of about half the list come by each of them once if the two have no common divisor.
  const divisor = (a: number, b: number): number => (b ? divisor(b, a % b) : a);
  let stride = Math.max(1, small.length >> 1);
  while (divisor(stride, small.length) > 1) stride--;
  return chosen.slice(0, small.length).map((i, k): Loop => {
    // Large and small ones take turns down the page.
    const which = (k * stride) % small.length;
    const thread = small[which];
    const outer = outers[which];
    const place = berth(i, outer) ?? berth(i, room)!;
    const look = ringLook(outer, thread);
    const band = Math.min(look.band, 0.42 * outer);
    const radius = outer - band / 2;
    const fit = { ...look, band, radius, star: Math.min(1, look.star) };
    return {
      slot: '',
      ring: thread.ring,
      ...place,
      ...fit,
      at: i * step,
      distance: Math.hypot(
        place.x - points[i * 2],
        place.y - points[i * 2 + 1],
      ),
      spread: spreadStars(thread.stars, fit, layout.eye.radius),
    };
  });
}

/**
 * The same small loops for threads that each go their own way: every one hangs from its own thread, to
 * the right of it, wherever there's room, about as far down the page as it would be on the ribbon.
 */
export function hangFrom(
  layout: PageLayout,
  loops: Loop[],
  asides: Loop[],
  way: {
    from: number;
    to: number;
    step: number;
    place: (ring: number, sample: number) => [number, number];
  },
): Loop[] {
  const { clear, gap } = sizesFor(layout.width);
  const blocks = obstacles(layout.text, []);
  const out: Loop[] = [];
  for (const loop of asides) {
    const outer = loop.radius + loop.band / 2;
    let best: { score: number; loop: Loop } | undefined;
    for (let n = way.from + 20; n < way.to - 20; n += 3) {
      const [x, y] = way.place(loop.ring, n);
      const [a, b] = [n - 4, n + 4].map((k) => way.place(loop.ring, k));
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const length = Math.hypot(dx, dy) || 1;
      const cx = x - (dy / length) * loop.radius;
      const cy = y + (dx / length) * loop.radius;
      const score = -Math.abs(cy - loop.y);
      if (best && score <= best.score) continue;
      if (cx < outer + 6 || cx > layout.width - outer - 6) continue;
      if (cy < layout.eye.bottom + outer || cy > lowest(layout) - outer)
        continue;
      if (blocks.text(cx, cy, outer + clear + 4).distance < outer + clear + 4)
        continue;
      if (
        layout.slots.some(
          (slot) =>
            cx > slot.x - outer &&
            cx < slot.x + slot.width + outer &&
            cy > slot.y - outer &&
            cy < slot.y + slot.height + outer,
        ) ||
        [...loops, ...out].some(
          (each) =>
            Math.hypot(cx - each.x, cy - each.y) <
            outer + each.radius + each.band / 2 + gap,
        )
      )
        continue;
      const at = n * way.step;
      best = {
        score,
        loop: { ...loop, x: cx, y: cy, at, distance: loop.radius },
      };
    }
    if (best) out.push(best.loop);
  }
  return out;
}

/**
 * How tall a gap between sections has to be before the ribbon crosses the page in it, next to its own
 * width. If a way ends up too near some text, one that crosses less often is tried.
 */
const CROSSES = [2.4, 4, 7, Infinity];

export function ribbonRoute(layout: PageLayout): Route {
  const { clear } = sizesFor(layout.width);
  let best: Route | undefined;
  for (const tall of CROSSES) {
    const route = routeWith(layout, tall);
    if (!best || route.clearance > best.clearance) best = route;
    if (best.clearance >= clear - 1) break;
  }
  return best!;
}

function routeWith(layout: PageLayout, tall: number): Route {
  const { eye, closing, band } = layout;
  const { way, loops, sizes, shelf, top, beside } = plan(layout, tall);
  const { half, clear, gap, share } = sizes;
  const step = mix(6, 11, share);
  const points = spline(way, step, beside);

  // Both ends run from the middle of the rings to the middle of the ribbon.
  const out = quarter(((band[0] + band[1]) / 2) * eye.radius, shelf - eye.y);
  const into = quarter(
    ((closing.hole + 1) / 2) * closing.radius,
    closing.y - top,
  );
  const outMiddle = ((band[0] + band[1]) / 2) * eye.radius;
  const intoMiddle = ((closing.hole + 1) / 2) * closing.radius;
  const leaving = QUARTER.map(([x, y]): Point => [
    eye.x + x * outMiddle,
    eye.y + y * (shelf - eye.y),
  ]);
  const entering = QUARTER.map(([x, y]): Point => [
    closing.x + x * intoMiddle,
    closing.y - y * (closing.y - top),
  ]).reverse();
  const blocks = obstacles(
    layout.text,
    loops.map(({ x, y, radius, band }) => ({
      x,
      y,
      outer: radius + band / 2,
      gap,
    })),
  );

  // The width breathes a little along the way.
  const wanted = (s: number) => {
    return (
      half *
      (0.87 +
        0.13 * Math.sin(s / (sizes.bend * 0.71) + 1) +
        0.07 * Math.sin(s / (sizes.bend * 0.29)))
    );
  };
  // Coarse first, which is what makes the bends long; then fine, for the space beside the text.
  let curve = [...leaving, ...points, ...entering];
  for (const scale of [4, 2, 1]) {
    const each = step * scale;
    curve = even(curve, each);
    curve.push(entering.at(-1)!);
    curve = relax(
      curve,
      (i) => wanted(i * each),
      clear,
      blocks,
      Math.ceil(out.length / each) + 1,
      curve.length - Math.ceil(into.length / each) - 3,
    );
  }
  curve = even(curve, step);
  curve.push(entering.at(-1)!);
  const length = (curve.length - 1) * step;
  const sampled = length / (SAMPLES - 1);
  const xy = new Float32Array(SAMPLES * 2);
  for (let i = 0; i < SAMPLES; i++) {
    const at = Math.min(curve.length - 1.001, (i * sampled) / step);
    const k = Math.floor(at);
    xy[i * 2] = mix(curve[k][0], curve[k + 1][0], at - k);
    xy[i * 2 + 1] = mix(curve[k][1], curve[k + 1][1], at - k);
  }

  // As wide as wanted where there's room, and never wider than its bends allow.
  const room = new Float32Array(SAMPLES);
  const wide = new Float32Array(SAMPLES);
  /** How sharply it turns, to the left above 0 and to the right below. */
  const bent = new Float32Array(SAMPLES);
  const reach = 4;
  for (let i = 0; i < SAMPLES; i++) {
    const [x, y] = xy.subarray(i * 2, i * 2 + 2);
    room[i] = blocks.text(x, y, 400).distance - clear;
    const [a, b] = [Math.max(0, i - reach), Math.min(SAMPLES - 1, i + reach)];
    const first = Math.atan2(xy[i * 2 + 1] - xy[a * 2 + 1], x - xy[a * 2]);
    const second = Math.atan2(xy[b * 2 + 1] - y, xy[b * 2] - x);
    const turn = Math.atan2(Math.sin(second - first), Math.cos(second - first));
    bent[i] = i === a || i === b ? 0 : -turn / (reach * sampled);
    wide[i] = Math.max(
      1.5,
      Math.min(
        room[i],
        wanted(i * sampled),
        0.8 / Math.max(1e-6, Math.abs(bent[i])),
      ),
    );
  }
  const spread = Math.max(2, Math.round((0.16 * sizes.bend) / sampled));
  const smooth = blur(least(wide, spread), Math.max(1, spread >> 1), 2);
  for (let i = 0; i < SAMPLES; i++)
    smooth[i] = Math.max(1.5, Math.min(smooth[i], room[i]));

  // Square to the ribbon, except at its two ends, where it opens until it is as wide as the rings.
  const sides = new Float32Array(SAMPLES * 2);
  const ease = new Float32Array(SAMPLES).fill(1);
  const [first, last] = [
    Math.ceil(out.length / sampled),
    SAMPLES - 1 - Math.ceil(into.length / sampled),
  ];
  const [outHalf, intoHalf] = [smooth[first], smooth[last]];
  let clearance = Infinity;
  for (let i = 0; i < SAMPLES; i++) {
    const [a, b] = [Math.max(0, i - 1), Math.min(SAMPLES - 1, i + 1)];
    const dx = xy[b * 2] - xy[a * 2];
    const dy = xy[b * 2 + 1] - xy[a * 2 + 1];
    const length_ = Math.hypot(dx, dy) || 1;
    let side: Point = [(dy / length_) * smooth[i], (-dx / length_) * smooth[i]];
    if (i < first || i > last) {
      const leaves = i < first;
      const [x, y] = leaves
        ? out.at(i * sampled)
        : into.at((SAMPLES - 1 - i) * sampled);
      side = leaves
        ? [((band[1] - band[0]) / 2) * eye.radius * x, outHalf * y]
        : [((1 - closing.hole) / 2) * closing.radius * x, -intoHalf * y];
      const t = Math.atan2(y, x) / (Math.PI / 2);
      ease[i] = t * t * (3 - 2 * t);
      smooth[i] = Math.hypot(...side);
    }
    sides.set(side, i * 2);
    // Off screen it can't touch anything.
    for (const edge of [-1, 0, 1]) {
      const x = xy[i * 2] + edge * side[0];
      if (x < 0 || x > layout.width) continue;
      const y = xy[i * 2 + 1] + edge * side[1];
      const open = blocks.text(x, y, 400).distance;
      clearance = Math.min(clearance, edge ? open : open - 1.5);
    }
  }

  const nearest = (x: number, y: number) => {
    let found = 0;
    let closest = Infinity;
    for (let i = 0; i < SAMPLES; i++) {
      const d = Math.hypot(xy[i * 2] - x, xy[i * 2 + 1] - y);
      if (d < closest) [closest, found] = [d, i];
    }
    return { at: found * sampled, distance: closest };
  };
  const placed = loops.map((loop) => ({ ...loop, ...nearest(loop.x, loop.y) }));
  const track: Track = {
    layout,
    sizes,
    blocks,
    points: xy,
    sides,
    half: smooth,
    bent,
    step: sampled,
    first,
    last,
  };
  return {
    step: sampled,
    count: SAMPLES,
    ...spaces(track),
    asides: hang(track, placed),
    points: xy,
    sides,
    half: smooth,
    usual: half,
    ease,
    exit: {
      length: out.length,
      inner: shelf - eye.y - outHalf,
      outer: shelf - eye.y + outHalf,
    },
    entry: {
      length: into.length,
      inner: closing.y - top - intoHalf,
      outer: closing.y - top + intoHalf,
    },
    loops: placed,
    clearance,
  };
}
