// Draws the three still chapters of the study at /lab/direction, each once, as light on black:
//
//   node scripts/direction/sketches.ts [ticket-triage | cmmc | chesapeake]
//
// - ticket-triage: a stream of tickets sorts itself into three lanes. Every stroke stands for one ticket.
//   They are made up; the lanes are the three teams the panel knows, and a stroke's color is its team's.
// - cmmc: a field of about a hundred points, checked one after the other. Every point stands for one
//   computer. Made up as well: no real device, name or result.
// - chesapeake: the bay's real shoreline (shore.ts), and on it, spaced evenly, one point for every line I
//   added or removed in that project, in the order of the commits, in its language's color.
//
// Written to src/assets/lab/direction as AVIF. The same numbers always give the same picture.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {
  families,
  fromRows,
  makeParticles,
  toRows,
  type ArchiveDataset,
} from '../../src/lib/archive.ts';
import { hexToRgb, readTokens, type Rgb } from '../../src/lib/color.ts';
import { Light, type Finish } from './light.ts';

const root = path.resolve(import.meta.dirname, '../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const tokens = readTokens(read('src/styles/tokens.css'));
const ramp = [0, 50, 100].map((stop) =>
  hexToRgb(tokens[`--color-ramp-${stop}`]),
) as [Rgb, Rgb, Rgb];

const [COPPER, CREAM, ICE] = [0.03, 0.5, 0.97];
const mix = (a: number, b: number, share: number) => a + (b - a) * share;
const smoothstep = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
function dice(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Vec = [x: number, y: number, z: number];
/**
 * A camera over a plain: x to the right, y up, z away from it. It looks down by `pitch`, and things at
 * `sharp` from it are in focus.
 */
function camera(
  light: Light,
  {
    at,
    pitch,
    lens,
    center,
    sharp: focus,
    blur,
  }: {
    at: Vec;
    pitch: number;
    lens: number;
    center: [number, number];
    sharp: number;
    blur: number;
  },
) {
  const [c, s] = [Math.cos(pitch), Math.sin(pitch)];
  return (point: Vec) => {
    const [x, y, z] = point.map((v, k) => v - at[k]);
    const depth = z * c - y * s;
    const up = y * c + z * s;
    const scale = lens / Math.max(0.05, depth);
    return {
      seen: depth > 0.05,
      at: [
        center[0] * light.width + x * scale,
        center[1] * light.height - up * scale,
      ] as [number, number],
      scale,
      soft: blur * Math.abs(depth / focus - 1),
    };
  };
}

const pictures: Record<
  string,
  { size: [number, number]; draw(light: Light): Omit<Finish, 'ramp'> }
> = {
  'ticket-triage': {
    size: [2000, 1250],
    draw(light) {
      const random = dice(11);
      const unit = light.width / 2000;
      const see = camera(light, {
        at: [0, 5.2, 0],
        pitch: 0.6,
        lens: 1560 * unit,
        center: [0.58, 0.44],
        sharp: 8.2,
        blur: 8 * unit,
      });
      const lanes = [
        { x: -2.3, cool: COPPER },
        { x: 0.12, cool: CREAM },
        { x: 2.5, cool: ICE },
      ];
      const [FAR, NEAR] = [30, 2.6];
      const threads = Array.from({ length: 78 }, (_, i) => {
        const lane = lanes[i % 3];
        return {
          lane,
          /** Its place in the stream, in the lane, and how early it finds it. */
          mixed: [2 * random() - 1, 2 * random() - 1],
          own: (2 * (Math.floor(i / 3) + 0.5)) / 26 - 1,
          early: 1.7 * (random() - 0.5),
          phase: 2 * Math.PI * random(),
        };
      });
      const place = (
        { lane, mixed, own, early, phase }: (typeof threads)[0],
        z: number,
      ): Vec => {
        const sorted = smoothstep(10.4 + early, 4.9 + early, z);
        const stream =
          0.7 * Math.sin((z - 9) * 0.19) +
          0.62 * mixed[0] +
          0.17 * Math.sin(z * 0.8 + phase);
        // Lanes go on opening a little toward the viewer.
        const opens = 1 + 0.035 * (6 - z);
        return [
          mix(stream, (lane.x + 0.5 * own) * opens, sorted),
          mix(
            0.34 * mixed[1] + 0.12 * Math.sin(z * 0.7 + phase * 2),
            0,
            sorted,
          ),
          z,
        ];
      };
      /** One stretch of a thread, drawn in short pieces so that it bends. */
      const trace = (
        thread: (typeof threads)[0],
        from: number,
        to: number,
        width: number,
        flux: number,
      ) => {
        const pieces = Math.max(1, Math.ceil(Math.abs(to - from) / 0.12));
        let last = see(place(thread, from));
        for (let i = 1; i <= pieces; i++) {
          const next = see(place(thread, mix(from, to, i / pieces)));
          if (last.seen && next.seen) {
            const size = Math.hypot(
              Math.max(0.62 * unit, width * next.scale),
              next.soft,
            );
            const length = Math.hypot(
              next.at[0] - last.at[0],
              next.at[1] - last.at[1],
            );
            light.stroke(
              last.at,
              next.at,
              size,
              flux * length,
              thread.lane.cool,
            );
          }
          last = next;
        }
      };
      for (const thread of threads) trace(thread, FAR, NEAR, 0.004, 0.16);
      for (let i = 0; i < 2000; i++) {
        const thread = threads[Math.floor(random() * threads.length)];
        // Evenly spread on the picture rather than over the plain, where most would be far away.
        const z = 1 / mix(1 / FAR, 1 / NEAR, random() ** 0.8);
        const length = 0.1 + 0.16 * random();
        trace(thread, z + length, z, 0.011, 0.5 + 3.2 * random() ** 4);
      }
      return { exposure: 0.95, glow: 0.5, edges: [0.2, 0.1, 0.16, 0.08] };
    },
  },
  cmmc: {
    size: [2000, 1250],
    draw(light) {
      const random = dice(5);
      const unit = light.width / 2000;
      const see = camera(light, {
        at: [-0.5, 3.3, -3],
        pitch: 0.52,
        lens: 1420 * unit,
        center: [0.53, 0.42],
        sharp: 7.6,
        blur: 11 * unit,
      });
      const [COLUMNS, ROWS] = [11, 9];
      // One row after the other, there and back, nearest first.
      const field = Array.from({ length: COLUMNS * ROWS }, (_, i) => {
        const row = Math.floor(i / COLUMNS);
        const column = row % 2 ? COLUMNS - 1 - (i % COLUMNS) : i % COLUMNS;
        return [
          (column - (COLUMNS - 1) / 2) * 1.34 + 0.3 * (random() - 0.5),
          0,
          row * 1.42 + 0.3 * (random() - 0.5),
        ] as Vec;
      });
      const now = 47;
      const dot = (at: Vec, size: number, flux: number, cool: number) => {
        const spot = see(at);
        if (!spot.seen) return;
        const real = size * spot.scale;
        light.dot(
          ...spot.at,
          Math.hypot(Math.max(0.8 * unit, real), spot.soft),
          flux * real * real,
          cool,
        );
      };
      const line = (
        points: Vec[],
        size: number,
        flux: number,
        cool: number,
      ) => {
        for (let i = 1; i < points.length; i++) {
          const [a, b] = [see(points[i - 1]), see(points[i])];
          if (!a.seen || !b.seen) continue;
          const real = size * a.scale;
          const wide = Math.hypot(Math.max(0.6 * unit, real), a.soft);
          const length = Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1]);
          light.stroke(a.at, b.at, wide, flux * length * real, cool);
        }
      };
      const ring = ([x, y, z]: Vec, radius: number, share = 1): Vec[] =>
        Array.from({ length: 73 }, (_, k) => {
          const angle = 2 * Math.PI * share * (k / 72) - Math.PI / 2;
          return [
            x + radius * Math.cos(angle),
            y,
            z + radius * Math.sin(angle),
          ];
        });

      // The thread through everything that has been checked, a smooth curve from one to the next.
      const spline = (k: number, t: number): Vec => {
        const p = [-1, 0, 1, 2].map(
          (o) => field[Math.min(now, Math.max(0, k + o))],
        );
        return p[1].map((_, axis) => {
          const [a, b, c, d] = p.map((v) => v[axis]);
          return (
            0.5 *
            (2 * b +
              (c - a) * t +
              (2 * a - 5 * b + 4 * c - d) * t * t +
              (3 * b - a - 3 * c + d) * t ** 3)
          );
        }) as Vec;
      };
      const way: Vec[] = [];
      for (let k = 0; k < now; k++)
        for (let i = 0; i < 24; i++) way.push(spline(k, i / 24));
      way.push(field[now]);
      way.forEach((point, i) => {
        if (!i) return;
        const old = 1 - i / way.length;
        line(
          [way[i - 1], point],
          0.011,
          1.5 - 0.7 * old,
          mix(CREAM, ICE, 0.75 * old),
        );
      });

      field.forEach((at, i) => {
        if (i < now) {
          // Checked: a steady light in a closed ring.
          const cool = mix(0.72, ICE, random());
          dot(at, 0.05, 15, mix(CREAM, cool, 0.6));
          line(ring(at, 0.27), 0.011, 1.5, cool);
          line(ring(at, 0.4), 0.008, 0.35, cool);
        } else if (i === now) {
          // Being checked: the ring closes around it.
          dot(at, 0.085, 60, COPPER + 0.1);
          dot(at, 0.3, 0.9, COPPER);
          line(ring(at, 0.27, 0.68), 0.02, 4.5, COPPER);
          for (const [radius, flux] of [
            [0.52, 0.9],
            [0.84, 0.5],
            [1.24, 0.26],
          ])
            line(ring(at, radius), 0.012, flux, COPPER);
        } else {
          // Still to come.
          dot(at, 0.04, 4.2, COPPER + 0.05);
        }
      });
      return { exposure: 1.05, glow: 0.8, edges: [0.1, 0.1, 0.1, 0.1] };
    },
  },
  chesapeake: {
    size: [2000, 1250],
    draw(light) {
      const random = dice(3);
      const unit = light.width / 2000;
      const { lines } = JSON.parse(
        read('scripts/direction/chesapeake.json'),
      ) as {
        lines: [number, number][][];
      };
      // Kilometers from the mouth of the bay, north away from the viewer.
      const shore = lines.map((line) =>
        line.map(
          ([lon, lat]) =>
            [
              (lon + 76.35) * 111.32 * Math.cos((38 * Math.PI) / 180),
              0,
              (lat - 36.95) * 110.57,
            ] as Vec,
        ),
      );
      const see = camera(light, {
        at: [8, 150, -112],
        pitch: 0.62,
        lens: 1950 * unit,
        center: [0.56, 0.4],
        sharp: 270,
        blur: 10 * unit,
      });
      const steps = shore.map((line) =>
        line
          .slice(1)
          .map((point, i) =>
            Math.hypot(point[0] - line[i][0], point[2] - line[i][2]),
          ),
      );
      const total = steps.flat().reduce((sum, step) => sum + step, 0);

      // Faintly, the shore itself.
      shore.forEach((line) => {
        for (let i = 1; i < line.length; i++) {
          const [a, b] = [see(line[i - 1]), see(line[i])];
          const length = Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1]);
          light.stroke(
            a.at,
            b.at,
            Math.hypot(0.75 * unit, a.soft),
            0.34 * length,
            0.62,
          );
        }
      });

      // The project's own lines, commit by commit, each in the color it has everywhere on the site.
      const dataset = JSON.parse(
        read('src/data/commits.json'),
      ) as ArchiveDataset & {
        repos: { name?: string }[];
      };
      const repo = dataset.repos.findIndex(({ name }) =>
        name?.includes('ChesapeakeCommunityConnect'),
      );
      const archive = fromRows(toRows(dataset));
      const all = makeParticles(archive);
      const own = Array.from(all.family).flatMap((family, i) =>
        archive.commits[all.commit[i]].repo === repo
          ? [families[family].stop / 100]
          : [],
      );
      const every = total / own.length;
      let [line, step, gone] = [0, 0, 0];
      own.forEach((cool, i) => {
        const goal = (i + 0.5) * every;
        while (gone + steps[line][step] < goal) {
          gone += steps[line][step];
          if (++step >= steps[line].length) [line, step] = [line + 1, 0];
        }
        const share = (goal - gone) / steps[line][step];
        const at = shore[line][step].map((v, k) =>
          mix(v, shore[line][step + 1][k], share),
        ) as Vec;
        const spot = see(at);
        const size = (0.8 + 0.7 * random() ** 2) * spot.scale;
        light.dot(
          ...spot.at,
          Math.hypot(0.42 * size, spot.soft),
          (5 + 16 * random() ** 3) * size,
          cool,
        );
      });
      console.log(own.length, 'lines, one every', every.toFixed(2), 'km');
      return { exposure: 1, glow: 0.7, edges: [0.08, 0.08, 0.12, 0.08] };
    },
  },
};

const only = process.argv.slice(2);
for (const [name, { size, draw }] of Object.entries(pictures)) {
  if (only.length && !only.includes(name)) continue;
  const light = new Light(...size);
  const finish = draw(light);
  const data = light.finish({ ...finish, ramp });
  const file = path.join(root, `src/assets/lab/direction/${name}.avif`);
  const raw = { width: size[0], height: size[1], channels: 3 as const };
  const { size: bytes } = await sharp(data, { raw })
    .avif({ quality: 62, effort: 6 })
    .toFile(file);
  console.log(name, size.join(' x '), `${(bytes / 1000).toFixed(0)} KB`);
}
