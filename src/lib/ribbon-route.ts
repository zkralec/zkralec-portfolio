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
  /** The Eye: its center and radius, and where its picture ends. */
  eye: { x: number; y: number; radius: number; bottom: number };
  /** The Eye's hole and rim, in disc radii. */
  band: [number, number];
  /** The Eye at Contact: its center, its radius, and its hole in disc radii. */
  closing: { x: number; y: number; radius: number; hole: number };
  /** Every line of text, every chip and every button. */
  text: Box[];
  slots: Slot[];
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
  /** Half the ribbon's width per sample. */
  half: Float32Array;
  /** Per sample: 0 where threads lie as they do in an Eye, 1 where they are a ribbon. */
  ease: Float32Array;
  exit: End;
  entry: End;
  loops: Loop[];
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

function plan(layout: PageLayout) {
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
    .filter(([top, bottom]) => bottom - top > 2.4 * (half + clear))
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
      if (below - above > 2.4 * (half + clear)) {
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
function obstacles(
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

export function ribbonRoute(layout: PageLayout): Route {
  const { eye, closing, band } = layout;
  const { way, loops, sizes, shelf, top, beside } = plan(layout);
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
  const reach = 4;
  for (let i = 0; i < SAMPLES; i++) {
    const [x, y] = xy.subarray(i * 2, i * 2 + 2);
    room[i] = blocks.text(x, y, 400).distance - clear;
    const [a, b] = [Math.max(0, i - reach), Math.min(SAMPLES - 1, i + reach)];
    const first = Math.atan2(xy[i * 2 + 1] - xy[a * 2 + 1], x - xy[a * 2]);
    const second = Math.atan2(xy[b * 2 + 1] - y, xy[b * 2] - x);
    let turn = Math.abs(second - first);
    if (turn > Math.PI) turn = 2 * Math.PI - turn;
    const bent = i === a || i === b ? 0 : turn / (reach * sampled);
    wide[i] = Math.max(
      1.5,
      Math.min(room[i], wanted(i * sampled), 0.8 / Math.max(1e-6, bent)),
    );
  }
  const spread = Math.max(2, Math.round((0.16 * sizes.bend) / sampled));
  const narrow = wide.map((_, i) =>
    Math.min(...wide.subarray(Math.max(0, i - spread), i + spread + 1)),
  );
  const smooth = blur(narrow, Math.max(1, spread >> 1), 2);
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
    let least = Infinity;
    for (let i = 0; i < SAMPLES; i++) {
      const d = Math.hypot(xy[i * 2] - x, xy[i * 2 + 1] - y);
      if (d < least) [least, found] = [d, i];
    }
    return { at: found * sampled, distance: least };
  };
  return {
    step: sampled,
    count: SAMPLES,
    points: xy,
    sides,
    half: smooth,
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
    loops: loops.map((loop) => ({ ...loop, ...nearest(loop.x, loop.y) })),
    clearance,
  };
}
