// The motion's promises: nothing leaves the disc's band (so nothing crosses the text), everything
// ends at rest, and the spiral lights commits one at a time, faster and faster up to a limit.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { archiveForm, styleFromTokens } from './archive-form.ts';
import { toRows, type ArchiveDataset } from './archive.ts';
import { readTokens } from './color.ts';
import {
  FINALE_LENGTH,
  loadIn,
  loadIns,
  pace,
  polarForm,
  spiralLaps,
  type LoadInName,
  type Stage,
} from './hero-motion.ts';
import { projector, unprojector, views } from './hero-views.ts';

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
const rows = toRows(JSON.parse(read('../data/commits.json')) as ArchiveDataset);
const form = archiveForm(
  rows,
  styleFromTokens(readTokens(read('../styles/tokens.css'))),
);
const polar = polarForm(form, rows);
const names = Object.keys(loadIns) as LoadInName[];
const TAU = Math.PI * 2;

/** The Eye composition in a 1440 x 828 window. */
const eye: Stage = {
  crop: views.eye.wide,
  x: 720,
  y: 382,
  radius: 749,
  width: 1440,
  height: 764,
};
/** The whole disc in view. */
const whole: Stage = { ...eye, x: 800, y: 800, width: 1600, height: 1600 };

const max = (values: Float32Array) =>
  values.reduce((most, value) => Math.max(most, value), 0);

describe('the camera', () => {
  test('finds the point of the disc under any point on screen', () => {
    for (const crops of Object.values(views))
      for (const crop of Object.values(crops))
        for (const [x, y] of [
          [0.5, 0.2],
          [-0.7, 0.6],
          [0.1, -0.9],
        ]) {
          const on = projector(crop)(x, y);
          const back = unprojector(crop)(on.x, on.y);
          assert.ok(Math.hypot(back[0] - x, back[1] - y) < 1e-9);
        }
  });
});

describe('the rest pose', () => {
  test('is the form’s own, in polar coordinates', () => {
    for (const [set, own] of [
      [form.lines, polar.lines],
      [form.stars, polar.stars],
    ] as const)
      for (let i = 0; i < set.count; i++) {
        const [radius, angle] = own.rest.subarray(i * 2, i * 2 + 2);
        const dx = radius * Math.sin(angle) - set.positions[i * 3];
        const dy = radius * Math.cos(angle) - set.positions[i * 3 + 1];
        assert.ok(Math.hypot(dx, dy) < 1e-5);
      }
  });

  test('knows each line’s commit', () => {
    const counts = new Uint32Array(rows.length);
    for (const commit of polar.lines.commit) counts[commit]++;
    assert.deepEqual(
      [...counts],
      rows.map((row) => row[3] + row[4]),
    );
  });

  test('turns every ring as one piece, inner rings faster', () => {
    const byRing = form.rings.map(() => new Set<number>());
    polar.lines.commit.forEach((commit, i) =>
      byRing[polar.ring[commit]].add(polar.lines.speed[i]),
    );
    const speeds = byRing.flatMap((set) => [...set]);
    assert.equal(speeds.length, byRing.filter((set) => set.size).length);
    speeds.slice(1).forEach((speed, i) => assert.ok(speed < speeds[i]));
  });
});

describe('the pace', () => {
  test('speeds up briefly, then stays steady, and fits the time it’s given', () => {
    const at = pace(600, 7, 1);
    assert.ok(Math.abs(at(600) - 7) < 1e-6);
    const waits = Array.from({ length: 600 }, (_, i) => at(i + 1) - at(i));
    waits.slice(1).forEach((wait, i) => assert.ok(wait <= waits[i] + 1e-9));
    const steady = waits.filter((wait) => wait < waits[599] * 1.001).length;
    assert.ok(steady > 480, `${steady} of 600 at full speed`);
    assert.ok(waits[0] < waits[599] * 4, 'no slow start');
  });

  test('doesn’t stretch a short list to fill the time', () => {
    assert.ok(pace(30, 7, 12)(30) < 3.5);
  });
});

describe('every load-in', () => {
  for (const name of names)
    test(`${name}: same every time, inside the band, and done on time`, () => {
      const load = loadIn(name, form, polar, eye);
      assert.deepEqual(loadIn(name, form, polar, eye), load);
      assert.ok(load.length < 11, `${load.length} s`);

      const low = Math.min(form.rings[0].inner, ...sample(polar.lines.rest));
      const high = Math.max(
        form.rings.at(-1)!.outer,
        ...sample(polar.lines.rest),
      );
      for (const set of [load.lines, load.stars]) {
        assert.ok(set.start.every((start) => start >= 0));
        assert.ok(max(set.start) + load.travel <= load.length + 1e-6);
        for (let i = 0; i < set.from.length; i += 2)
          assert.ok(set.from[i] >= low - 1e-6 && set.from[i] <= high + 1e-6);
      }
    });

  /** The extreme radii a rest pose reaches. */
  function sample(rest: Float32Array) {
    let [low, high] = [Infinity, -Infinity];
    for (let i = 0; i < rest.length; i += 2) {
      low = Math.min(low, rest[i]);
      high = Math.max(high, rest[i]);
    }
    return [low, high];
  }
});

describe('the spiral', () => {
  const laps = spiralLaps(form.rings);
  const lapOf = (star: number) =>
    laps.findIndex((lap) => lap.includes(polar.ring[star]));

  test('takes every ring once, outside in, and closes the innermost by itself', () => {
    assert.deepEqual(
      laps.flat(),
      form.rings.map((_, i) => form.rings.length - 1 - i),
    );
    assert.deepEqual(laps.at(-1), [0]);
  });

  test('runs clockwise, one commit at a time', () => {
    const { stars } = loadIn('spiral', form, polar, whole);
    const order = Array.from(stars.start.keys()).sort(
      (a, b) => stars.start[a] - stars.start[b],
    );
    for (let k = 1; k < order.length; k++) {
      const [a, b] = [order[k - 1], order[k]];
      assert.ok(stars.start[b] > stars.start[a], 'two at once');
      assert.ok(
        lapOf(b) > lapOf(a) ||
          (lapOf(b) === lapOf(a) &&
            polar.stars.rest[b * 2 + 1] > polar.stars.rest[a * 2 + 1]),
      );
    }
  });

  test('never whips through a lap', () => {
    const { lines } = loadIn('spiral', form, polar, eye);
    laps.forEach((lap, i) => {
      let [first, last] = [Infinity, 0];
      lines.start.forEach((start, line) => {
        if (!lap.includes(polar.ring[polar.lines.commit[line]])) return;
        first = Math.min(first, start);
        last = Math.max(last, start);
      });
      assert.ok(last - first > 0.5, `lap ${i} takes ${last - first} s`);
    });
  });

  test('pulses the moment the last star lands', () => {
    const load = loadIn('spiral', form, polar, eye);
    assert.ok(Math.abs(load.finale! - max(load.stars.start)) < 0.02);
    assert.ok(load.length >= load.finale! + FINALE_LENGTH);
  });

  test('spends no time on commits nobody can see', () => {
    const { stars } = loadIn('spiral', form, polar, {
      ...eye,
      crop: views['close-up'].wide,
      x: 1250,
      y: -1155,
      radius: 1650,
    });
    assert.ok(max(stars.start) < 4.5, `${max(stars.start)} s`);
  });
});

describe('the timeline', () => {
  test('ends quietly, without the spiral’s pulse', () => {
    assert.equal(loadIn('timeline', form, polar, eye).finale, undefined);
  });

  test('lands commits oldest first, and pours each one’s lines out of its star', () => {
    const load = loadIn('timeline', form, polar, eye);
    load.stars.start
      .slice(1)
      .forEach((start, i) => assert.ok(start >= load.stars.start[i]));
    for (let i = 0; i < polar.lines.count; i += 97) {
      const star = polar.lines.commit[i];
      const from = polar.lines.rest[i * 2 + 1] + load.lines.from[i * 2 + 1];
      const off = Math.cos(from - polar.stars.rest[star * 2 + 1]);
      assert.ok(off > 1 - 1e-5);
      assert.ok(load.lines.start[i] >= load.stars.start[star]);
      assert.ok(Math.abs(load.lines.from[i * 2 + 1]) <= TAU);
    }
  });
});
