/** The set's surfaces, as few as there are: the picture is drawn on them, so that depth and shadows are real. */
import { BufferGeometry, Float32BufferAttribute } from 'three';
import { PIER, WIDE, type Site } from '../site';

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

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.position, 3)); // prettier-ignore
    geometry.setAttribute('normal', new Float32BufferAttribute(this.normal, 3));
    geometry.setIndex(this.index);
    return geometry;
  }
}

export function harbour(site: Site): BufferGeometry {
  const { layout, quays, left, right, back } = site;
  const bottom = layout.water - 1.2;
  const faces = new Faces();
  const behind = -14;
  for (const { y, front, slot } of quays) {
    if (!slot) {
      faces.floor(y, [behind, -WIDE, WIDE], [front, -WIDE, WIDE]);
      faces.front(front, -WIDE, WIDE, bottom, y);
      continue;
    }
    const { back: z, near, far } = slot;
    faces
      .floor(y, [behind, -WIDE, WIDE], [z, -WIDE, WIDE])
      .floor(y, [z, -WIDE, far[0]], [front, -WIDE, near[0]])
      .floor(y, [z, far[1], WIDE], [front, near[1], WIDE])
      .front(front, -WIDE, near[0], bottom, y)
      .front(front, near[1], WIDE, bottom, y)
      .front(z, far[0], far[1], bottom, y)
      .quad([near[0], bottom, front], [far[0], bottom, z], [far[0], y, z], [near[0], y, front]) // prettier-ignore
      .quad([far[1], bottom, z], [near[1], bottom, front], [near[1], y, front], [far[1], y, z]); // prettier-ignore
  }
  const { wall } = layout;
  return faces
    .floor(wall, [back, -WIDE, left], [12, -WIDE, left])
    .quad(
      [left, bottom, 12],
      [left, bottom, back],
      [left, wall, back],
      [left, wall, 12],
    ) // prettier-ignore
    .floor(wall, [back, right, WIDE], [back + PIER, right, WIDE])
    .front(back + PIER, right, WIDE, bottom, wall)
    .quad(
      [right, bottom, back],
      [right, bottom, back + PIER],
      [right, wall, back + PIER],
      [right, wall, back],
    ) // prettier-ignore
    .front(-12, -60, 60, -2, 30)
    .build();
}

export function sea({ layout, quays }: Site): BufferGeometry {
  const front = quays.at(-1)!.front;
  return new Faces()
    .floor(layout.water, [front, -WIDE, WIDE], [front + 26, -WIDE, WIDE])
    .build();
}
