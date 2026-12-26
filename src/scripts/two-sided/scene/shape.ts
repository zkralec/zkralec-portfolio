import {
  BufferAttribute,
  BufferGeometry,
  ShapeUtils,
  Vector2,
  type Vector2Tuple as Point,
} from 'three';

/** Outlines of the parts, and the board they are cut from. Lengths are design units, y runs up. */
export type { Point };
export const TURN = Math.PI * 2;

export const polar = (radius: number, angle: number): Point => [
  radius * Math.cos(angle),
  radius * Math.sin(angle),
];

export function arc(
  x: number,
  y: number,
  radius: number,
  from: number,
  to: number,
): Point[] {
  const count = Math.max(
    2,
    Math.ceil((Math.abs(to - from) * Math.sqrt(radius + 4)) / 0.62),
  );
  return Array.from({ length: count + 1 }, (_, i) => {
    const angle = from + ((to - from) * i) / count;
    return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)];
  });
}

export const circle = (radius: number, x = 0, y = 0) =>
  arc(x, y, radius, 0, TURN).slice(1);

/** Corners in order, each with the radius it is rounded by: [x, y, radius]. */
export function corners(points: [number, number, number?][]): Point[] {
  return points.flatMap(([x, y, radius = 0], index) => {
    const before = points.at(index - 1)!;
    const after = points[(index + 1) % points.length];
    const a = Math.hypot(before[0] - x, before[1] - y);
    const b = Math.hypot(after[0] - x, after[1] - y);
    const cut = Math.min(radius, a / 2.01, b / 2.01);
    if (!cut) return [[x, y] as Point];
    const from = [
      x + ((before[0] - x) * cut) / a,
      y + ((before[1] - y) * cut) / a,
    ];
    const to = [x + ((after[0] - x) * cut) / b, y + ((after[1] - y) * cut) / b];
    const count = Math.max(3, Math.ceil(Math.sqrt(cut) * 1.6));
    return Array.from({ length: count + 1 }, (_, i): Point => {
      const t = i / count;
      const [u, v, w] = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
      return [u * from[0] + v * x + w * to[0], u * from[1] + v * y + w * to[1]];
    });
  });
}

/** A rectangle from its left, bottom, width and height. */
export const rect = (
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number | [number, number, number, number] = 0,
) => {
  const [a, b, c, d] =
    typeof radius === 'number' ? Array(4).fill(radius) : radius;
  return corners([
    [x, y, a],
    [x + width, y, b],
    [x + width, y + height, c],
    [x, y + height, d],
  ]);
};

/** A slot with round ends. */
export const slot = (from: Point, to: Point, radius: number): Point[] => {
  const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
  return [
    ...arc(...to, radius, angle - Math.PI / 2, angle + Math.PI / 2),
    ...arc(...from, radius, angle + Math.PI / 2, angle + Math.PI * 1.5),
  ];
};

/** A wheel's edge with notches to hold on to. */
export function knurled(radius: number, notches: number, depth: number) {
  return Array.from({ length: notches }, (_, i) =>
    [
      [0.1, depth],
      [0.24, 0],
      [0.62, 0],
      [0.76, depth],
    ].map(([share, in_]) =>
      polar(radius - in_, ((i + share) * TURN) / notches),
    ),
  ).flat();
}

const area = (points: Point[]) =>
  points.reduce((sum, [x, y], i) => {
    const [u, v] = points[(i + 1) % points.length];
    return sum + x * v - u * y;
  }, 0);

export type Paint = [red: number, green: number, blue: number];

export interface Part {
  outline: Point[];
  holes?: Point[][];
  from: number;
  to: number;
  color: Paint;
  /** Which of the machine's casters it is, so it does not stand in its own shade. */
  caster?: number;
  chamfer?: number;
  /** Its other face shows as well. */
  under?: boolean | Paint;
  /** Layers in its edge: up to where each one goes, from `from` up. */
  layers?: [to: number, color: Paint][];
}

/** Collects parts that move together into one mesh. */
export class Pile {
  private readonly places: number[] = [];
  private readonly facing: number[] = [];
  private readonly paint: number[] = [];
  private readonly index: number[] = [];

  private point(
    x: number,
    y: number,
    z: number,
    normal: [number, number, number],
    [red, green, blue]: Paint,
    caster: number,
    metal = 0,
  ) {
    this.places.push(x, y, z);
    this.facing.push(...normal.map((n) => Math.round(n * 127)), caster);
    this.paint.push(red, green, blue, metal);
    return this.places.length / 3 - 1;
  }

  add({
    outline,
    holes = [],
    from,
    to,
    color,
    caster = 0,
    chamfer = 0.8,
    under = false,
    layers = [[to, color]],
  }: Part): this {
    const inset = Math.min(chamfer, (to - from) / 2.5);
    const loops = [outline, ...holes].map((loop, i) =>
      area(loop) > 0 === !i ? loop : [...loop].reverse(),
    );
    const caps: Point[][] = [];
    for (const loop of loops) {
      const count = loop.length;
      const outward = loop.map(([x, y], i): Point => {
        const [u, v] = loop[(i + 1) % count];
        const length = Math.hypot(u - x, v - y) || 1;
        return [(v - y) / length, (x - u) / length];
      });
      const edge = loop.map(([x, y], i) => {
        const [a, b] = [outward.at(i - 1)!, outward[i]];
        const along = a[0] * b[0] + a[1] * b[1];
        const reach = inset / Math.max(0.35, 1 + along);
        const smooth = along > 0.84;
        const length = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1;
        const mean: Point = [(a[0] + b[0]) / length, (a[1] + b[1]) / length];
        return {
          at: [x, y] as Point,
          cap: [x - (a[0] + b[0]) * reach, y - (a[1] + b[1]) * reach] as Point,
          before: smooth ? mean : a,
          after: smooth ? mean : b,
        };
      });
      caps.push(edge.map(({ cap }) => cap));
      const strip = (
        low: number,
        high: number,
        paint: Paint,
        slope: number,
        ends: ['at' | 'cap', 'at' | 'cap'],
      ) => {
        for (let i = 0; i < count; i++) {
          const [a, b] = [edge[i], edge[(i + 1) % count]];
          const flat = Math.sqrt(1 - slope * slope);
          const corner = (
            { at, cap }: (typeof edge)[number],
            [nx, ny]: Point,
            end: 0 | 1,
          ) => {
            const [x, y] = ends[end] === 'at' ? at : cap;
            return this.point(
              x,
              y,
              end ? high : low,
              [nx * flat, ny * flat, slope],
              paint,
              caster,
            );
          };
          const p = corner(a, a.after, 0);
          const q = corner(b, b.before, 0);
          const r = corner(b, b.before, 1);
          const s = corner(a, a.after, 1);
          this.index.push(p, q, r, p, r, s);
        }
      };
      let low = from;
      for (const [level, paint] of layers) {
        const high = Math.min(level, to - inset);
        if (high > low) strip(low, high, paint, 0, ['at', 'at']);
        low = high;
      }
      strip(to - inset, to, color, Math.SQRT1_2, ['at', 'cap']);
    }
    this.cap(caps, to, 1, color, caster);
    if (under)
      this.cap(loops, from, -1, Array.isArray(under) ? under : color, caster);
    return this;
  }

  private cap(
    [outline, ...holes]: Point[][],
    z: number,
    up: 1 | -1,
    color: Paint,
    caster: number,
  ) {
    const start = this.places.length / 3;
    const vectors = [outline, ...holes].map((loop) =>
      loop.map(([x, y]) => new Vector2(x, y)),
    );
    for (const { x, y } of vectors.flat())
      this.point(x, y, z, [0, 0, up], color, caster);
    for (const [a, b, c] of ShapeUtils.triangulateShape(
      vectors[0],
      vectors.slice(1),
    ))
      this.index.push(
        start + a,
        start + (up > 0 ? b : c),
        start + (up > 0 ? c : b),
      );
  }

  /** The round head of a brass pin. */
  pin(
    x: number,
    y: number,
    z: number,
    radius: number,
    height: number,
    caster = 0,
  ): this {
    const rim = 1.2;
    const around = Math.max(14, Math.round(radius * 3));
    const rings: [number, number, number, number][] = [
      [radius, 0, 1, 0],
      [radius, rim, 1, 0],
    ];
    for (let i = 1; i <= 7; i++) {
      const angle = ((i / 7) * Math.PI) / 2;
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      const steep = Math.hypot(c / radius, s / (height - rim));
      rings.push([
        radius * c,
        rim + (height - rim) * s,
        c / radius / steep,
        s / (height - rim) / steep,
      ]);
    }
    const start = this.places.length / 3;
    for (const [r, up, out, tilt] of rings)
      for (let i = 0; i < around; i++) {
        const [c, s] = polar(1, (i * TURN) / around);
        this.point(
          x + r * c,
          y + r * s,
          z + up,
          [out * c, out * s, tilt],
          [192, 138, 44],
          caster,
          255,
        );
      }
    for (let ring = 0; ring < rings.length - 1; ring++)
      for (let i = 0; i < around; i++) {
        const a = start + ring * around + i;
        const b = start + ring * around + ((i + 1) % around);
        this.index.push(a, b, b + around, a, b + around, a + around);
      }
    return this;
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      'position',
      new BufferAttribute(new Float32Array(this.places), 3),
    );
    geometry.setAttribute(
      'facing',
      new BufferAttribute(new Int8Array(this.facing), 4),
    );
    geometry.setAttribute(
      'paint',
      new BufferAttribute(new Uint8Array(this.paint), 4, true),
    );
    geometry.setIndex(this.index);
    return geometry;
  }
}
