/** The set's surfaces, as few as there are: the picture is drawn on them, so that depth and shadows are real. */
import { BufferGeometry, Float32BufferAttribute } from 'three';
import {
  PIER,
  PORTAL,
  SHED,
  WIDE,
  type Basin,
  type Bay,
  type Site,
} from '../site';

type Point = [number, number, number];

class Faces {
  private position: number[] = [];
  private normal: number[] = [];
  private index: number[] = [];

  /** Four corners, counter-clockwise as seen from outside. */
  quad(a: Point, b: Point, c: Point, d: Point): this {
    const at = this.position.length / 3;
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const [vx, vy, vz] = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const length = Math.hypot(...n);
    for (const p of [a, b, c, d]) {
      this.position.push(...p);
      this.normal.push(...n.map((x) => x / length));
    }
    this.index.push(at, at + 1, at + 2, at, at + 2, at + 3);
    return this;
  }

  /** A level surface over a footprint: left and right edges at its back and its front. */
  floor(
    y: number,
    back: [number, number, number],
    front: [number, number, number],
  ): this {
    const [zb, lb, rb] = back;
    const [zf, lf, rf] = front;
    return this.quad([lf, y, zf], [rf, y, zf], [rb, y, zb], [lb, y, zb]);
  }

  /** An upright surface that faces the reader. */
  front(
    z: number,
    left: number,
    right: number,
    low: number,
    high: number,
  ): this {
    return this.quad([left, low, z], [right, low, z], [right, high, z], [left, high, z]); // prettier-ignore
  }

  /** An upright surface that faces right. */
  side(
    x: number,
    back: number,
    front: number,
    low: number,
    high: number,
  ): this {
    return this.quad([x, low, front], [x, low, back], [x, high, back], [x, high, front]); // prettier-ignore
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.position, 3)); // prettier-ignore
    geometry.setAttribute('normal', new Float32BufferAttribute(this.normal, 3));
    geometry.setIndex(this.index);
    return geometry;
  }
}

/** Every wall goes as far below the water as it is high: that part hides what the water cannot mirror. */
export function harbour(site: Site): BufferGeometry {
  const { quays, lock, bays, house, layout } = site;
  const { water, bank } = layout;
  const faces = new Faces();
  const behind = -14;
  for (const { y, front, slot } of quays) {
    const bottom = 2 * water - y;
    if (!slot) {
      faces.floor(y, [behind, -WIDE, WIDE], [front, -WIDE, WIDE]);
      faces.front(front, -WIDE, WIDE, bottom, y);
      continue;
    }
    const { back: z, near, far } = slot;
    const deep = bottom - 1; // The reader looks further down into it
    faces
      .floor(y, [behind, -WIDE, WIDE], [z, -WIDE, WIDE])
      .floor(y, [z, -WIDE, far[0]], [front, -WIDE, near[0]])
      .floor(y, [z, far[1], WIDE], [front, near[1], WIDE])
      .front(front, -WIDE, near[0], bottom, y)
      .front(front, near[1], WIDE, bottom, y)
      .front(z, far[0], far[1], deep, y)
      .quad([near[0], deep, front], [far[0], deep, z], [far[0], y, z], [near[0], y, front]) // prettier-ignore
      .quad([far[1], deep, z], [near[1], deep, front], [near[1], y, front], [far[1], y, z]); // prettier-ignore
  }
  if (lock) banks(faces, lock, layout.lock!.wall, water);
  if (bank) faces.floor(bank.y, [bank.z, -WIDE, WIDE], [12, -WIDE, WIDE]);
  if (bays.length) shed(faces, bays);
  if (house !== undefined) building(faces, house, quays[0]!.front + 0.03, water); // prettier-ignore
  return faces.front(-12, -60, 60, -2, 30).build();
}

/** The two sides of the lock. */
function banks(
  faces: Faces,
  { left, right, back }: Basin,
  wall: number,
  water: number,
): void {
  const bottom = 2 * water - wall;
  faces
    .floor(wall, [back, -WIDE, left], [12, -WIDE, left])
    .side(left, back, 12, bottom, wall)
    .floor(wall, [back, right, WIDE], [back + PIER, right, WIDE])
    .front(back + PIER, right, WIDE, bottom, wall)
    .quad(
      [right, bottom, back],
      [right, bottom, back + PIER],
      [right, wall, back + PIER],
      [right, wall, back],
    ); // prettier-ignore
}

/** The shed: its front, its roof, and the smaller roofs over its doors. */
function shed(faces: Faces, bays: Bay[]): void {
  const { top, canopy } = SHED;
  const [from, to] = [bays[0]!.from, bays.at(-1)!.to];
  faces.front(0, from, to, 0, top).floor(top, [-3.2, from, to], [0, from, to]);
  for (const { middle } of bays) {
    const [left, right] = [middle - 0.91, middle + 0.91];
    faces
      .floor(canopy, [0, left, right], [0.46, left, right])
      .front(0.46, left, right, canopy - 0.055, canopy);
  }
}

/** The tall building at the water, and the way out of it. */
function building(
  faces: Faces,
  side: number,
  face: number,
  water: number,
): void {
  const { back, front, top, deep } = PORTAL;
  const high = 7;
  faces
    .front(face, -WIDE, side, 2 * water - high, high)
    .side(side, -3.3, back, 0, high)
    .side(side, back, front, top, high)
    .side(side, front, face, 2 * water, high)
    .front(back, side - deep, side, 0, top)
    .side(side - deep, back, front, 0, top);
}

export function sea({ layout, quays }: Site): BufferGeometry {
  const front = quays.at(-1)!.front;
  return new Faces()
    .floor(layout.water, [front, -WIDE, WIDE], [front + 26, -WIDE, WIDE])
    .build();
}
