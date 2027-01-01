/**
 * What Chessie looks like at full size: a neck with a head on it, humps that roll along behind, and all of it
 * at once when it leaps. Seen from the side, like the sea serpents on old maps, and filled with rows.
 *
 * Its own measures are in units. `size` says how many px one is.
 */
import type { Color, Renderer } from '../render';
import type { Place } from '../rest';
import {
  across,
  clamp,
  heights,
  lay,
  mix,
  without,
  type Outline,
  type Spans,
} from '../outline';

/** From where its neck joins, facing right. */
const HEAD =
  'M-4.6 2C-5-3-3.6-9.6 0-12L-.8-17.4C-.6-18.6 1.6-18.6 2-17.6L3.6-13.4C5-13.8 7.6-13.8 9-13.4L10-17.6C10.6-18.6 12.6-18.4 12.6-17.2L12.4-12C14.8-10.8 16.6-9.2 17.8-7.8C21.4-7.6 27-6.8 27.4-2.4C27.6 1.4 22.8 3 17 3C11 3 7.4 3.4 4.8 6Z';
const EYE = { x: 8.8, y: -6.2, r: 3 };
const NOSTRIL = { x: 23.6, y: -4.4, r: 0.9 };
/** The tip of its nose, where things balance. */
export const NOSE = { x: 27, y: -2.6 };
const FLUKE =
  'M0-1.6C-4-3-8-7.5-12.5-9C-11.5-5-10-2-9.4 0C-10 2-11.5 5-12.5 9C-8 7.5-4 3 0 1.6Z';
const FLIPPER = 'M3 0C1.5 4-4 10-10 12C-9 7-6.5 2-3.5-.5Z';
/** How long it is behind its head, and how thick at some points of that. */
export const LONG = 92;
const GIRTH: [at: number, r: number][] = [
  [0, 4.3],
  [10, 5],
  [30, 5.6],
  [55, 4.6],
  [76, 2.9],
  [LONG, 1.5],
];
export function girth(at: number) {
  for (let i = 1; i < GIRTH.length; i++) {
    const [a, from] = GIRTH[i - 1];
    const [b, to] = GIRTH[i];
    if (at <= b) return mix(from, to, clamp((at - a) / (b - a)));
  }
  return GIRTH[GIRTH.length - 1][1];
}

/** An SVG path as an outline, a point every so many units. */
function trace(path: string, every = 0.9): Outline {
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  line.setAttribute('d', path);
  const long = line.getTotalLength();
  const count = Math.round(long / every);
  return Array.from({ length: count }, (_, i) => {
    const { x, y } = line.getPointAtLength((i / count) * long);
    return { x, y };
  });
}

/** Something that has rows: which stretches of one are inside it, once it's grown by so many px. */
interface Shape {
  top: number;
  bottom: number;
  row: (y: number, grow: number) => Spans;
}

function merge(spans: Spans): Spans {
  const sorted = [...spans].sort((a, b) => a[0] - b[0]);
  const out: Spans = [];
  for (const [from, to] of sorted) {
    const last = out[out.length - 1];
    if (last && from <= last[1] + 0.5) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

/** A line with a thickness. Each part of it ends at its own waterline. */
interface Bead extends Place {
  r: number;
  water: number;
}
function tube(beads: Bead[]): Shape {
  let top = Infinity;
  let bottom = -Infinity;
  for (const { y, r, water } of beads) {
    top = Math.min(top, y - r);
    bottom = Math.max(bottom, Math.min(y + r, water));
  }
  return {
    top,
    bottom,
    row: (y, grow) =>
      merge(
        beads.flatMap((bead): Spans => {
          const r = bead.r + grow;
          const off = Math.abs(y - bead.y);
          if (off >= r || y > bead.water + grow * 0.4) return [];
          const half = Math.sqrt(r * r - off * off);
          return [[bead.x - half, bead.x + half]];
        }),
      ),
  };
}
function solid(outline: Outline, water: number): Shape {
  const [top, bottom] = heights(outline);
  return {
    top,
    bottom: Math.min(bottom, water),
    row(y, grow) {
      if (y > water + grow * 0.4) return [];
      if (!grow) return across(outline, y);
      return merge(
        [-0.9, -0.45, 0, 0.45, 0.9].flatMap((k) =>
          across(outline, y + k * grow).map(([a, b]): [number, number] => {
            const side = grow * Math.sqrt(1 - k * k * 0.9);
            return [a - side, b + side];
          }),
        ),
      );
    },
  };
}
/** The part of it that's out of the water where it swims: its neck and its head. */
export interface Neck {
  /** Where it comes out of the water, and how high that stands there. */
  at: Place;
  water: number;
  /** Which way it faces, -1 to 1. */
  faces: number;
  /** 0 below the water to 1 all out. */
  up: number;
  /** How high its head is above the water, and how far ahead of where it comes out. */
  high: number;
  lean: number;
  /** How far its head is turned: up below 0, down above. */
  nod: number;
  /** What it looks at, and how far its eye is open. */
  look: Place;
  open: number;
  /** 0 to 1. */
  mouth: number;
}
/**
 * A part of its body: where it is, how high above the water there its middle is, how far along, 0 to 1 how
 * much of its way out it has, and whether any of it shows.
 */
export interface Coil {
  at: Place;
  water: number;
  high: number;
  behind: number;
  out: number;
  shows: boolean;
}
export interface Tail {
  at: Place;
  water: number;
  high: number;
  side: number;
  sway: number;
}
/** In the air: its way from head to tail, and which way it's going. */
export interface Leap {
  beads: (Place & { water: number })[];
  look: Place;
  mouth: number;
}

export function createSerpent(renderer: Renderer) {
  const headAt = trace(HEAD);
  const flukeAt = trace(FLUKE);
  const flipperAt = trace(FLIPPER);
  const circle = (x: number, y: number, r: number): Outline =>
    Array.from({ length: 14 }, (_, i) => {
      const turn = (i / 14) * Math.PI * 2;
      return { x: x + Math.cos(turn) * r, y: y + Math.sin(turn) * r };
    });

  let color: Color = [1, 1, 1];
  let shine = 1;
  let size = 1;
  let pitch = 3;
  let lamp: Place = { x: 0, y: 0 };

  const ends = (shapes: Shape[]) => [
    Math.min(...shapes.map((shape) => shape.top)),
    Math.max(...shapes.map((shape) => shape.bottom)),
  ];
  /** Takes away what's behind some shapes, and a bit around them. */
  function hide(shapes: Shape[]) {
    const [top, bottom] = ends(shapes);
    const margin = 3.6;
    for (let y = top - margin; y < bottom + 2; y += 2)
      lay(
        renderer,
        merge(shapes.flatMap((shape) => shape.row(y, margin))),
        y,
        1.3,
        () => 1,
      );
    renderer.drawStrokes([1, 1, 1], 0, 1, true);
  }
  /** Their rows as one, but for the holes and what other shapes have there. */
  function fill(
    shapes: Shape[],
    phase: number,
    soft: number,
    holes: Outline[] = [],
    others: Shape[] = [],
  ) {
    const [top, bottom] = ends(shapes);
    const thick = pitch * 0.41;
    const first =
      phase + (Math.ceil((top - phase) / pitch - 0.5) + 0.5) * pitch;
    for (let y = first; y < bottom; y += pitch)
      lay(
        renderer,
        without(merge(shapes.flatMap((shape) => shape.row(y, 0))), [
          ...holes.flatMap((hole) => across(hole, y)),
          ...others.flatMap((shape) => shape.row(y, 0.01)),
        ]),
        y,
        thick,
        // The side towards the light is brighter.
        (x) => {
          const far = Math.hypot(lamp.x - x, lamp.y - y) / (40 * size);
          return shine * Math.min(1, soft * (0.92 + 0.3 * Math.exp(-far)));
        },
      );
    renderer.drawStrokes(color, 0, 0.32);
  }

  /** A head at a joint, turned, with its face. */
  function headOf(
    joint: Place,
    turn: number,
    faces: number,
    look: Place,
    open: number,
    mouth: number,
  ) {
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const wide = (faces < 0 ? -1 : 1) * Math.max(0.34, Math.abs(faces)) * size;
    const on = ({ x, y }: Place): Place => ({
      x: joint.x + (x * cos - y * sin) * wide,
      y: joint.y + (x * sin + y * cos) * size,
    });
    const place = (outline: Outline) => outline.map(on);
    const eye = on(EYE);
    const far = Math.max(1, Math.hypot(look.x - eye.x, look.y - eye.y));
    const r = EYE.r * size;
    const pupil = {
      x: eye.x + ((look.x - eye.x) / far) * r * 0.36 * Math.abs(wide / size),
      y: eye.y + ((look.y - eye.y) / far) * r * 0.36,
    };
    const lid = Math.max(0.24, open);
    // It always looks a bit pleased.
    const gape = mouth * 3.4;
    const holes = [
      place(
        circle(EYE.x, EYE.y, EYE.r).map(({ x, y }) => ({
          x,
          y: EYE.y + (y - EYE.y) * lid,
        })),
      ),
      place(circle(NOSTRIL.x, NOSTRIL.y, NOSTRIL.r)),
      place([
        { x: 29, y: -0.6 - gape * 0.5 },
        { x: 21, y: -0.1 - gape * 0.28 },
        { x: 15.4, y: -1.3 },
        { x: 15.2, y: -0.2 },
        { x: 21, y: 1.2 + gape * 0.3 },
        { x: 29, y: 0.7 + gape * 0.7 },
      ]),
    ];
    return { outline: place(headAt), holes, pupil, open, on };
  }
  type Head = ReturnType<typeof headOf>;
  function drawEye({ pupil, open }: Head, water: number) {
    if (open < 0.5 || pupil.y > water - 2) return;
    const r = 1.35 * size;
    renderer.stroke(pupil.x, pupil.y, pupil.x, pupil.y, r, r, shine, shine);
    renderer.drawStrokes(color, 0, 1);
  }

  const nose = (neck: Neck): Place => {
    const { joint } = jointOf(neck);
    return headOf(joint, neck.nod, neck.faces, joint, 1, 0).on(NOSE);
  };
  function jointOf({ at, faces, up, high, lean }: Neck) {
    const side = (faces < 0 ? -1 : 1) * Math.max(0.34, Math.abs(faces));
    // Far enough that not even its nose is left, if that points up.
    const sunk = (1 - up) * (high + 30) * size;
    return {
      side,
      sunk,
      joint: { x: at.x + lean * side * size, y: at.y - high * size + sunk },
    };
  }

  /** `body`: what comes right after it, where that's in front of it, so the two are one. */
  function drawNeck(neck: Neck, body: Coil[] = [], fluke = 0) {
    if (neck.up < 0.02) return;
    const { at, water, high } = neck;
    const { side, sunk, joint } = jointOf(neck);
    const from = { x: at.x - 0.5 * side * size, y: at.y + 6 * size + sunk };
    const bend = Math.min(12, high * 0.46);
    const a = {
      x: from.x - bend * side * size,
      y: at.y - high * 0.42 * size + sunk,
    };
    const b = {
      x: joint.x - bend * 0.62 * side * size,
      y: joint.y + high * 0.3 * size,
    };
    const beads: Bead[] = [];
    for (let i = 0; i <= 18; i++) {
      const u = i / 18;
      const v = 1 - u;
      const [p, q, r, s] = [v * v * v, 3 * v * v * u, 3 * v * u * u, u * u * u];
      beads.push({
        x: p * from.x + q * a.x + r * b.x + s * joint.x,
        y: p * from.y + q * a.y + r * b.y + s * joint.y,
        r: mix(7.4, 4.3, u ** 0.75) * size,
        water,
      });
    }
    const head = headOf(
      joint,
      neck.nod,
      neck.faces,
      neck.look,
      neck.open,
      neck.mouth,
    );
    const own = [tube(beads), solid(head.outline, water)];
    const rest = body.length ? shapesOf(body, fluke, 7) : [];
    hide([...own, ...rest]);
    fill(own, joint.y, 1, head.holes);
    // Each has its own rows: those of its head go up and down with that.
    if (rest.length) fill(rest, body[0].water, 0.97, [], own);
    drawEye(head, water);
  }

  /**
   * A part of its body. `fluke`: 0 to 1, how much its tail's end lies there as well. `thick`: how thick it is
   * at least where it comes out of the neck.
   */
  function shapesOf(coils: Coil[], fluke: number, thick = 0) {
    const beads = coils.map(({ at, water, high, behind }) => ({
      x: at.x,
      y: water - high * size,
      r: Math.max(thick - behind * 0.3, girth(behind)) * size,
      water,
    }));
    const shapes = [tube(beads)];
    if (fluke > 0.05) {
      const end = beads[beads.length - 1];
      const before = beads[Math.max(0, beads.length - 6)];
      const way = Math.atan2(before.y - end.y, before.x - end.x);
      const cos = Math.cos(way) * fluke * size;
      const sin = Math.sin(way) * fluke * size;
      const lying = flukeAt.map(({ x, y }) => ({
        x: end.x + x * cos - y * sin,
        y: end.y + x * sin + y * cos,
      }));
      shapes.push(solid(lying, Infinity));
    }
    return shapes;
  }
  /** A part of its body, from where it leaves the water to where it goes back in. */
  function drawLoop(coils: Coil[], fluke: number) {
    const shapes = shapesOf(coils, fluke);
    hide(shapes);
    fill(shapes, coils[coils.length >> 1].water, 0.97);
  }

  /** A curl out of the water, with a fluke at its end. */
  function drawTail({ at, water, high, side, sway }: Tail) {
    if (high < 0.05) return;
    const sunk = (1 - high) * 26;
    const place = (x: number, y: number) => ({
      x: at.x + x * side * size,
      y: water + (y + sunk) * size,
    });
    const stem: Bead[] = [];
    let x = 0;
    let y = 3;
    let turn = 0;
    for (let i = 0; i <= 12; i++) {
      const u = i / 12;
      stem.push({ ...place(x, y), r: mix(3.1, 1.5, u) * size, water });
      // Back at first, then up and over.
      turn = -Math.PI / 2 - 0.55 + u * (1.15 + sway * 0.3);
      x += Math.cos(turn) * 1.35;
      y += Math.sin(turn) * 1.35;
    }
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    // The fluke's own drawing points back, so it's turned around.
    const fluke = flukeAt.map((point) =>
      place(
        x - point.x * cos + point.y * sin,
        y - point.x * sin - point.y * cos,
      ),
    );
    const shapes = [solid(fluke, water), tube(stem)];
    hide(shapes);
    fill(shapes, water, 0.97);
  }

  function drawLeap({ beads, look, mouth }: Leap) {
    const body: Bead[] = beads.map((bead, i) => ({
      ...bead,
      r: girth((i / (beads.length - 1)) * LONG) * size,
    }));
    const [first] = beads;
    const next = beads[Math.min(3, beads.length - 1)];
    const angle = Math.atan2(first.y - next.y, first.x - next.x);
    const faces = Math.cos(angle) < 0 ? -1 : 1;
    // In its own terms it always looks right.
    const turn = faces < 0 ? Math.PI - angle : angle;
    const level = Math.atan2(Math.sin(turn), Math.cos(turn));
    const head = headOf(first, level * 0.9, faces, look, 1, mouth);
    const shapes = [tube(body), solid(head.outline, first.water)];
    const limb = (outline: Outline, i: number, flip: number) => {
      const at = beads[i];
      const before = beads[Math.max(0, i - 2)];
      const way = Math.atan2(before.y - at.y, before.x - at.x);
      const [cos, sin] = [Math.cos(way), Math.sin(way)];
      return solid(
        outline.map(({ x, y }) => ({
          x: at.x + (x * cos - y * flip * sin) * size,
          y: at.y + (x * sin + y * flip * cos) * size,
        })),
        at.water,
      );
    };
    const count = beads.length - 1;
    shapes.push(
      limb(flukeAt, count, 1),
      limb(flipperAt, Math.round(count * 0.26), faces),
    );
    const out = shapes.filter(({ top, bottom }) => bottom > top);
    if (!out.length) return;
    hide(out);
    fill(out, first.y, 1, head.holes);
    drawEye(head, first.water);
  }

  return {
    /** How it's drawn from now on. */
    dress(look: {
      color: Color;
      shine: number;
      size: number;
      pitch: number;
      lamp: Place;
    }) {
      ({ color, shine, size, pitch, lamp } = look);
    },
    nose,
    drawNeck,
    drawLoop,
    drawTail,
    drawLeap,
  };
}
