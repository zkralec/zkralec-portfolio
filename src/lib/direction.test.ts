import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import test from 'node:test';
import type { ArchiveDataset } from './archive.ts';
import {
  dateOnPaper,
  LEAD_IN,
  onPaper,
  scaleOf,
  TURNS,
  type Stops,
} from './direction-chart.ts';
import { onChart, spacing } from './direction-motion.ts';
import {
  buildPath,
  sharpestBend,
  type PathPlan,
  type Station,
  type Vec,
} from './direction-path.ts';
import { directionNames, modelNames } from './direction-scenes.ts';
import { heightOf, mediaFor, walls } from './direction-wall.ts';

const FACING: Vec = [0, 0, 1];
const plan = (
  stations: Station[],
  start: Partial<PathPlan['start']> = {},
  more: Partial<PathPlan> = {},
): PathPlan => ({
  start: {
    at: [0, 0, 0],
    heading: [0, 1, 0],
    facing: FACING,
    half: 24,
    ...start,
  },
  stations,
  facing: FACING,
  unit: 1,
  usual: 24,
  ...more,
});
/** As many threads as there are repos, evenly across. */
const places = Array.from({ length: 26 }, (_, i) => (2 * i) / 25 - 1);

test('a bend is as sharp as the circle that fits it', () => {
  const radius = 400;
  const half = 60;
  const around = Array.from({ length: 12 }, (_, i): Station => {
    const angle = ((i + 1) * Math.PI) / 8;
    return {
      at: [radius * (1 - Math.cos(angle)), radius * Math.sin(angle), 0],
      half,
    };
  });
  const circle = buildPath(plan(around, { half }, { ruled: true }));
  const near = (across: number) =>
    sharpestBend(circle, [across], undefined, 200, 1400).radius;
  assert.ok(Math.abs(near(0) - radius) < 0.05 * radius, `${near(0)}`);
  // The outermost threads turn tighter on the inside and wider on the outside.
  const [one, other] = [near(-1), near(1)].sort((a, b) => a - b);
  assert.ok(Math.abs(one - (radius - half)) < 0.08 * radius, `${one}`);
  assert.ok(Math.abs(other - (radius + half)) < 0.08 * radius, `${other}`);

  const straight = buildPath(
    plan([{ at: [0, 2000, 0], half: 24 }], {}, { ruled: true }),
  );
  assert.ok(sharpestBend(straight, [0]).radius > 1e5);
});

// What went wrong on /lab/ribbon: a narrow braid that becomes a wide open sheet.
const opens = plan([
  { at: [0, 900, 0], half: 24, braid: 1 },
  { at: [0, 1800, 0], half: 24, braid: 1 },
  { at: [0, 2700, 0], half: 118, turned: 0.4 },
  { at: [0, 3600, 0], half: 118, turned: 0.4 },
]);

test('a braid opens into a sheet in long curves', () => {
  const { radius, page } = sharpestBend(buildPath(opens), places);
  assert.ok(radius > 60, `${radius} px, ${page} px down`);
});

test('the check finds the kinks there were', () => {
  const path = buildPath(opens);
  // Braided up to here and open 32 px later, as wide as it will get.
  const from = Math.round(2200 / path.step);
  const over = 32 / path.step;
  for (let i = 0; i < path.count; i++) {
    path.braid[i] = Math.min(1, Math.max(0, 1 - (i - from) / over));
    path.half[i] = 24 + 94 * Math.min(1, Math.max(0, (i - from) / over));
  }
  const { radius, page } = sharpestBend(path, places);
  assert.ok(radius < 20, `${radius} px`);
  assert.ok(Math.abs(page - 2200) < 80, `${page} px down`);
});

test('the ribbon passes every place it is given, as wide and as open as asked', () => {
  const path = buildPath(opens);
  for (const { at, half, braid = 0 } of opens.stations.slice(0, -1)) {
    let [near, away] = [0, Infinity];
    for (let i = 0; i < path.count; i++) {
      const far = Math.hypot(...at.map((v, k) => v - path.points[i * 3 + k]));
      if (far < away) [near, away] = [i, far];
    }
    assert.ok(away <= path.step);
    assert.ok(Math.abs(path.half[near] - half) < 0.25 * half);
    assert.ok(Math.abs(path.braid[near] - braid) < 0.25);
  }
});

test("threads don't fold back on the way out of the Eye", () => {
  for (const lean of [0.05, 0.4, 1])
    for (const even of [0, 0.5, 1]) {
      assert.equal(spacing(0, lean, even), 0);
      assert.ok(Math.abs(spacing(1, lean, even) - 1) < 1e-9);
      let last = 0;
      for (let share = 0.02; share <= 1; share += 0.02) {
        const next = spacing(share, lean, even);
        assert.ok(next >= last);
        last = next;
      }
    }
});

test('the chart and its readout agree on what day it is', () => {
  const { commits } = JSON.parse(
    readFileSync(new URL('../data/commits.json', import.meta.url), 'utf8'),
  ) as ArchiveDataset;
  const [first, last] = [commits[0].time - LEAD_IN, commits.at(-1)!.time];
  assert.ok(first < TURNS[0] && TURNS[0] < TURNS[1] && TURNS[1] < last);
  const scale = scaleOf(first, last);
  const stops: Stops = [80, 960, 2600, 3300];
  let before = -Infinity;
  for (const { time } of commits) {
    const share = (time - first) / (last - first);
    const s = onPaper(stops, onChart(scale, share));
    assert.ok(s >= before && s >= stops[0] && s <= stops[3]);
    before = s;
    // Within a minute, over three years.
    const read = first + dateOnPaper(stops, scale, s) * (last - first);
    assert.ok(Math.abs(read - time) < 60);
  }
});

test('the headline has a wall for every screen, and every wall a picture', () => {
  const shapes = walls.map(({ from }) => (from ? from[0] / from[1] : 0));
  assert.deepEqual(
    shapes,
    [...shapes].sort((a, b) => a - b),
  );
  assert.equal(mediaFor(walls[0]), undefined);
  // The wider the screen, the lower the wall.
  const heights = walls.map(heightOf);
  assert.deepEqual(
    heights,
    [...heights].sort((a, b) => b - a),
  );

  const folder = new URL('../assets/lab/direction/', import.meta.url);
  const measured = Object.keys(
    JSON.parse(readFileSync(new URL('stills.json', folder), 'utf8')),
  );
  const pictures = readdirSync(new URL('stills/', folder)).map((file) =>
    file.replace(/\.avif$/, ''),
  );
  for (const { name } of walls) {
    assert.ok(measured.includes(`colossal-${name}`));
    assert.ok(pictures.includes(`colossal-${name}`));
  }
  for (const direction of directionNames)
    for (const model of modelNames)
      assert.ok(pictures.includes(`${direction}-${model}`));
  // They are what a slow phone waits for.
  for (const name of pictures) {
    const { size } = statSync(new URL(`stills/${name}.avif`, folder));
    assert.ok(size < 140_000, `${name}: ${size} bytes`);
  }
});
