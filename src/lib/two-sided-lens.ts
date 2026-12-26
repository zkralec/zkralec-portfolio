/**
 * Where everything on a slab at /lab/two-sided lands on the screen. The page and its 3D scene both ask
 * here, so the HTML on a face and the solid under it line up at rest and through the whole turn.
 *
 * Lengths are design units: 1/1328 of the slab's width on a wide screen, 1/358 on a tall one. The
 * screen is the plane z = 0; x runs right and y up from the middle of the slab at rest.
 */

export interface Eye {
  x: number;
  y: number;
  /** From the screen. */
  distance: number;
}

export interface Design {
  width: number;
  height: number;
  thickness: number;
  /** Beside the slab and below it, so its edges show while its face is flat to the reader. */
  eye: Eye;
  /** Where the eye goes while the slab turns: nearly in front of it. */
  turningEye: Eye;
  /** How far the slab backs off in the middle of a turn, so its near edge stays at the screen. */
  retreat: number;
  /** How much farther the wall backs off, so the far edge clears it. */
  clearance: number;
  /** From the slab to the wall it hangs on. */
  gap: number;
  /** From one slab to the next one down the wall. */
  between: number;
  /** The text on the back lies on cards this high over the plate. */
  reading: number;
}

export type Side = 'front' | 'back';
export type Matrix = number[];

export const wide: Design = {
  width: 1328,
  height: 774,
  thickness: 54,
  eye: { x: 1250, y: -1100, distance: 2200 },
  turningEye: { x: 200, y: -120, distance: 1600 },
  retreat: 640,
  clearance: 760,
  gap: 26,
  between: 60,
  reading: 9,
};

/** The one lamp, over the reader's shoulder. Light makes the same shadows on every size of slab. */
export const lampAt = { x: 320, y: 1750, z: 2750 };
/** How wide the soft edge of a shadow is, as a share of the way from what throws it. */
export const SOFT = 0.17;

/** A phone's slab is as wide as this and as tall as its screen. */
export const tall = (height: number): Design => ({
  width: 358,
  height,
  thickness: 26,
  eye: { x: 560, y: -900, distance: 1500 },
  turningEye: { x: 60, y: -60, distance: 900 },
  retreat: 172,
  clearance: 210,
  gap: 26,
  between: 60,
  reading: 9,
});

/**
 * The tab that turns a slab over. It is a piece of the red layer inside the board that sticks out below
 * its edge, near the front's right corner. Design units; `left` is from the middle of the front, and
 * `pulled` is how far it goes in while another slab is in the middle of the screen.
 */
export function tabOf({ width, height, thickness }: Design) {
  const wide = width > height;
  const size = wide ? { width: 176, height: 44 } : { width: 118, height: 38 };
  return {
    ...size,
    left: width / 2 - size.width - (wide ? 56 : 18),
    thickness: thickness * 0.4,
    pulled: height * 0.02 + 48,
  };
}

export const clamp = (value: number, low = 0, high = 1) =>
  Math.min(high, Math.max(low, value));
export const mix = (from: number, to: number, share: number) =>
  from + (to - from) * share;
export const smooth = (low: number, high: number, value: number) => {
  const share = clamp((value - low) / (high - low));
  return share * share * (3 - 2 * share);
};

/** Column-major, the way WebGL and CSS write them. */
export function multiply(a: Matrix, b: Matrix): Matrix {
  const out = new Array<number>(16);
  for (let column = 0; column < 4; column++)
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + row] * b[column * 4 + k];
      out[column * 4 + row] = sum;
    }
  return out;
}
const translation = (x: number, y: number, z: number): Matrix => [
  ...[1, 0, 0, 0],
  ...[0, 1, 0, 0],
  ...[0, 0, 1, 0],
  ...[x, y, z, 1],
];
const aboutX = (angle: number): Matrix => {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return [...[1, 0, 0, 0], ...[0, c, s, 0], ...[0, -s, c, 0], ...[0, 0, 0, 1]];
};
const aboutY = (angle: number): Matrix => {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return [...[c, 0, -s, 0], ...[0, 1, 0, 0], ...[s, 0, c, 0], ...[0, 0, 0, 1]];
};

export interface Pose {
  /** From the slab's own frame (z out of its front) to the world. */
  slab: Matrix;
  eye: Eye;
  /** How far behind the screen the wall is. */
  wall: number;
}

export interface Turn {
  /** 0 is the front, 1 is the back. */
  turned: number;
  /** The edge that comes toward the reader: 1 for the front's right edge, -1 for its left one. */
  lead?: number;
  /** How far the slab's top leans back, in radians. */
  lean?: number;
}

/** The eye, for one turn of the page: slabs that hang behind the others share it. */
export function eyeAt(design: Design, turned: number): Eye {
  const share = Math.sin(Math.PI * clamp(turned)) ** 1.5;
  const { eye, turningEye } = design;
  return {
    x: mix(eye.x, turningEye.x, share),
    y: mix(eye.y, turningEye.y, share),
    distance: mix(eye.distance, turningEye.distance, share),
  };
}

export function wallAt(design: Design, turned: number): number {
  const away = Math.sin(Math.PI * clamp(turned));
  return -(
    design.thickness +
    design.gap +
    design.reading * smooth(0.25, 0.75, turned) +
    (design.retreat + design.clearance) * away
  );
}

/** A slab whose middle hangs `y` over the middle of the screen's place for it. */
export function slabAt(
  design: Design,
  y: number,
  { turned, lead = 1, lean = 0 }: Turn,
): Matrix {
  const away = Math.sin(Math.PI * clamp(turned));
  const z =
    -design.thickness / 2 -
    design.reading * smooth(0.25, 0.75, turned) -
    design.retreat * away;
  return multiply(
    translation(0, y, z),
    multiply(aboutX(lean), aboutY(-lead * Math.PI * turned)),
  );
}

/** A flat piece of HTML on a slab, where the page laid it out: px from the slab's top left corner. */
export interface Sheet {
  side: Side;
  left: number;
  top: number;
  /** Over the surface of its side, in design units. */
  height: number;
  /**
   * From where the page laid it out to where it goes, in design units, right and down, and how far it is
   * turned about its top left corner, in radians, the way CSS turns things.
   */
  moved?: { x: number; y: number; turn?: number };
}

/**
 * The CSS matrix3d for a sheet, with the origin in its top left corner. `unit` is px per design unit
 * and `drop` how many px below its place at rest the slab is laid out.
 */
export function sheetMatrix(
  design: Design,
  slab: Matrix,
  eye: Eye,
  unit: number,
  drop: number,
  { side, left, top, height, moved }: Sheet,
): Matrix {
  const { width, height: tallness, thickness } = design;
  const flip = side === 'back' ? -1 : 1;
  const x = left / unit - width / 2 + (moved?.x ?? 0);
  const y = tallness / 2 - top / unit - (moved?.y ?? 0);
  const [c, s] = [Math.cos(moved?.turn ?? 0), Math.sin(moved?.turn ?? 0)];
  const place: Matrix = [
    ...[(flip * c) / unit, -s / unit, 0, 0],
    ...[(-flip * s) / unit, -c / unit, 0, 0],
    ...[0, 0, flip / unit, 0],
    ...[flip * x, y, flip * (thickness / 2 + height), 1],
  ];
  const world = multiply(slab, place);
  // The eye sees (x, y, z) at x' = (x - ex z / d) / (1 - z / d), then the page measures from the sheet.
  const originX = (width * unit) / 2 - left;
  const originY = (tallness * unit) / 2 - top - drop;
  const out = new Array<number>(16);
  for (let column = 0; column < 4; column++) {
    const [wx, wy, wz, ww] = world.slice(column * 4, column * 4 + 4);
    const w = ww - wz / eye.distance;
    out[column * 4] = unit * (wx - (eye.x * wz) / eye.distance) + originX * w;
    out[column * 4 + 1] =
      -unit * (wy - (eye.y * wz) / eye.distance) + originY * w;
    out[column * 4 + 2] = unit * wz;
    out[column * 4 + 3] = w;
  }
  return out;
}

/** Does it leave a sheet where the page laid it out? The z column moves nothing on a flat sheet. */
export const isFlat = (matrix: Matrix) =>
  [1, 0, null, 0, 0, 1, null, 0, null, null, null, null, 0, 0, null, 1].every(
    (value, index) =>
      value === null ||
      Math.abs(matrix[index] - value) < (index > 11 ? 0.02 : 1e-6),
  );

/** A sheet that is flat to the reader gets a plain 2D matrix, which keeps its text sharp. */
export function cssMatrix(matrix: Matrix): string {
  if (isFlat(matrix)) return 'none';
  const [a, b, , tiltX, c, d, , tiltY, , , , , x, y, , w] = matrix;
  return Math.abs(tiltX) + Math.abs(tiltY) < 1e-9
    ? `matrix(${[a, b, c, d, x, y].map((value) => +(value / w).toFixed(5)).join()})`
    : `matrix3d(${matrix.map((value) => +value.toFixed(7)).join()})`;
}

/** The eye as a side has it: right and up from the side's middle, and out from its surface. */
export function eyeOn(slab: Matrix, eye: Eye, side: Side, thickness: number) {
  const away = [eye.x - slab[12], eye.y - slab[13], eye.distance - slab[14]];
  const [x, y, z] = [0, 4, 8].map(
    (column) =>
      slab[column] * away[0] +
      slab[column + 1] * away[1] +
      slab[column + 2] * away[2],
  );
  const flip = side === 'back' ? -1 : 1;
  return { x: flip * x, y, distance: flip * z - thickness / 2 };
}

/** Where the eye sees a point at one height over a side, on a plane at another height. */
export const seenOn = (
  point: number,
  eye: number,
  distance: number,
  height: number,
  plane: number,
) => eye + ((point - eye) * (distance - plane)) / (distance - height);

/** Can the eye see this side? It changes sides a little after the slab is edge-on. */
export const sees = (slab: Matrix, eye: Eye, side: Side, thickness: number) =>
  eyeOn(slab, eye, side, thickness).distance > 0;

/** How far right of the screen's middle a point of the slab's middle ply is seen, in design units. */
function seenAt(design: Design, point: number, turned: number, lead: number) {
  const slab = slabAt(design, 0, { turned, lead });
  const eye = eyeAt(design, turned);
  const [x, z] = [slab[0] * point + slab[12], slab[2] * point + slab[14]];
  return (x - (eye.x * z) / eye.distance) / (1 - z / eye.distance);
}

/**
 * How far a slab has turned when the point a hand has hold of is under that hand. Both are design units
 * right of the middle, the point as it is on the front.
 */
export function turnedTo(
  design: Design,
  point: number,
  hand: number,
  lead: number,
): number {
  const way = Math.sign(point);
  let [front, back] = [0, 1];
  for (let i = 0; i < 24; i++) {
    const middle = (front + back) / 2;
    if ((seenAt(design, point, middle, lead) - hand) * way > 0) front = middle;
    else back = middle;
  }
  return (front + back) / 2;
}
