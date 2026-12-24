// The hero form's contract: the same arrays every time, an id that stays with its line, and no star
// lost among the lines. Runs on small made-up archives, then on the real src/data/commits.json.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import {
  fromRows,
  makeParticles,
  measure,
  ringsLayout,
  toRows,
  type ArchiveDataset,
} from './archive.ts';
import {
  archiveForm,
  parseParticleId,
  styleFromTokens,
  type ArchiveForm,
  type ParticleArrays,
} from './archive-form.ts';
import { readTokens } from './color.ts';

type Commit = ArchiveDataset['commits'][number];

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
const style = styleFromTokens(readTokens(read('../styles/tokens.css')));
const real = () => JSON.parse(read('../data/commits.json')) as ArchiveDataset;
const build = (dataset: ArchiveDataset) => archiveForm(toRows(dataset), style);

const DAY = 86_400;
let made = 0;
const commit = (over: Partial<Commit> = {}): Commit => {
  made++;
  return {
    id: (0x9e3779b1 * made).toString(16).slice(-8).padStart(8, '0') + 'beef',
    time: 1_700_000_000 + made * DAY,
    repo: 0,
    added: 40,
    deleted: 10,
    langs: { ts: 40 },
    ...over,
  };
};

const point = (set: ParticleArrays, i: number) => ({
  x: set.positions[i * 3],
  y: set.positions[i * 3 + 1],
});
const radiusOf = (set: ParticleArrays, i: number) => {
  const { x, y } = point(set, i);
  return Math.hypot(x, y);
};
const colorOf = (set: ParticleArrays, i: number) =>
  `#${Buffer.from(set.colors.subarray(i * 3, i * 3 + 3)).toString('hex')}`;
/** Where each particle is, by id. */
const places = (set: ParticleArrays) =>
  new Map(Array.from(set.ids, (id, i) => [id, i]));

/** The closest any line comes to a star's edge, and any two stars' edges to each other. */
function clearance({ lines, stars }: ArchiveForm) {
  const cell = 0.03;
  const key = (x: number, y: number) =>
    Math.floor((x + 2) / cell) * 1000 + Math.floor((y + 2) / cell);
  const grid = new Map<number, number[]>();
  for (let s = 0; s < stars.count; s++) {
    const { x, y } = point(stars, s);
    grid.set(key(x, y), [...(grid.get(key(x, y)) ?? []), s]);
  }
  const nearest = (set: ParticleArrays, i: number, self: boolean) => {
    const { x, y } = point(set, i);
    let least = Infinity;
    for (const dx of [-cell, 0, cell])
      for (const dy of [-cell, 0, cell])
        for (const s of grid.get(key(x + dx, y + dy)) ?? []) {
          if (self && s === i) continue;
          const star = point(stars, s);
          least = Math.min(
            least,
            Math.hypot(x - star.x, y - star.y) -
              (set.sizes[i] + stars.sizes[s]) / 2,
          );
        }
    return least;
  };
  let toLine = Infinity;
  for (let p = 0; p < lines.count; p++)
    toLine = Math.min(toLine, nearest(lines, p, false));
  let toStar = Infinity;
  for (let s = 0; s < stars.count; s++)
    toStar = Math.min(toStar, nearest(stars, s, true));
  return { toLine, toStar };
}

describe('the arrays', () => {
  test('hold one particle per line and one star per commit', () => {
    const { lines, stars } = build({
      commits: [commit(), commit({ added: 0, deleted: 0, langs: {} })],
    });
    assert.equal(lines.count, 50);
    assert.equal(stars.count, 2);
    for (const set of [lines, stars]) {
      assert.equal(set.ids.length, set.count);
      assert.equal(set.positions.length, set.count * 3);
      assert.equal(set.colors.length, set.count * 3);
      assert.equal(set.sizes.length, set.count);
      assert.ok(set.positions.every(Number.isFinite));
    }
  });

  test('are identical every time the same data comes in', () => {
    assert.deepEqual(build(real()), build(real()));
  });

  test('color added lines by language, deleted ones by commit, and private stars grey', () => {
    const { lines, stars } = build({
      commits: [
        commit({ added: 3, deleted: 2, langs: { py: 2, ts: 1 } }),
        commit({ added: 1, deleted: 0, langs: { ts: 1 }, private: true }),
      ],
    });
    const [copper, , , , ice] = style.ramp;
    assert.deepEqual(
      Array.from({ length: lines.count }, (_, i) => colorOf(lines, i)),
      [copper, copper, ice, copper, copper, ice],
    );
    assert.equal(colorOf(stars, 0), copper);
    assert.equal(colorOf(stars, 1), style.private);
  });
});

describe('ids', () => {
  test('are unique, and name the commit and the line', () => {
    const dataset = real();
    const { lines, stars } = build(dataset);
    const ids = new Set([...lines.ids, ...stars.ids]);
    assert.equal(ids.size, lines.count + stars.count);
    assert.ok([...ids].every(Number.isSafeInteger));

    const last = dataset.commits.length - 1;
    const { id, added, deleted } = dataset.commits[last];
    assert.deepEqual(parseParticleId(stars.ids[last]), {
      commit: id.slice(0, 8),
      slot: 0,
    });
    assert.deepEqual(parseParticleId(lines.ids[lines.count - 1]), {
      commit: id.slice(0, 8),
      slot: added + deleted,
    });
  });

  test('stay with their line when older and newer commits join', () => {
    const kept = [commit(), commit({ langs: { py: 40 } }), commit()];
    const before = build({ commits: kept });
    const after = build({
      commits: [
        commit({ repo: 1, time: kept[0].time - DAY }),
        ...kept,
        commit({ repo: 2, time: kept[2].time + DAY }),
      ],
    });
    for (const set of ['lines', 'stars'] as const) {
      const now = places(after[set]);
      before[set].ids.forEach((id, i) => {
        assert.ok(now.has(id), `${set} ${id} is gone`);
        assert.equal(
          colorOf(after[set], now.get(id)!),
          colorOf(before[set], i),
        );
      });
    }
  });

  test('refuse data they can’t tell apart', () => {
    const twin = commit();
    assert.throws(
      () => build({ commits: [twin, { ...twin, time: twin.time + 1 }] }),
      /share their first 32 bits/,
    );
    assert.throws(
      () => build({ commits: [commit({ added: 2 ** 20 })] }),
      /ids hold 1048575/,
    );
  });
});

describe('the rings', () => {
  test('hold one repo each, the earliest first commit innermost', () => {
    const { rings, stars } = build({
      commits: [
        commit({ repo: 7 }),
        commit({ repo: 2 }),
        commit({ repo: 7 }),
        commit({ repo: 4 }),
      ],
    });
    assert.deepEqual(
      rings.map((ring) => ring.repo),
      [7, 2, 4],
    );
    const ringOf = [0, 1, 0, 2];
    ringOf.forEach((ring, star) => {
      assert.ok(radiusOf(stars, star) > rings[ring].inner);
      assert.ok(radiusOf(stars, star) < rings[ring].outer);
    });
    for (let r = 1; r < rings.length; r++)
      assert.ok(rings[r].inner > rings[r - 1].outer);
    assert.ok(Math.abs(rings.at(-1)!.outer - 1) < 1e-9);
  });

  test('run clockwise, in commit order', () => {
    const { stars } = build({
      commits: Array.from({ length: 6 }, () => commit()),
    });
    for (let s = 1; s < stars.count; s++) {
      const [a, b] = [point(stars, s - 1), point(stars, s)];
      assert.ok(a.x * b.y - a.y * b.x < 0, `star ${s} runs clockwise`);
    }
  });
});

describe('every star stays visible', () => {
  /** How close to the halo's full width the pressed lines must get. */
  const kept = 0.99;

  test('in a ring packed with lines, and in a long run of tiny commits', () => {
    const dense = build({
      commits: Array.from({ length: 30 }, () =>
        commit({ added: 2000, deleted: 0, langs: { swift: 2000 } }),
      ),
    });
    assert.ok(clearance(dense).toLine >= style.halo * kept);
    assert.ok(clearance(dense).toStar > 0);

    const run = build({
      commits: [
        commit({ added: 20_000, langs: { ts: 20_000 } }),
        ...Array.from({ length: 200 }, () =>
          commit({ added: 1, deleted: 0, langs: { ts: 1 } }),
        ),
      ],
    });
    assert.ok(clearance(run).toLine >= style.halo * kept);
    assert.ok(clearance(run).toStar > 0);
  });

  test('in the real archive, where the study lost about half of them', () => {
    const rows = toRows(real());
    const form = archiveForm(rows, style);
    const { toLine, toStar } = clearance(form);
    assert.ok(toLine >= style.halo * kept, `a line is ${toLine} from a star`);
    assert.ok(toStar > 0, `two stars overlap by ${-toStar}`);

    // The study's own measure: stars on a pixel that holds four lines or more, at 720 px.
    const archive = fromRows(rows);
    const particles = makeParticles(archive);
    const flat = ({ positions, count }: ParticleArrays) =>
      Float32Array.from({ length: count * 2 }, (_, i) =>
        i % 2 ? -positions[(i >> 1) * 3 + 1] : positions[(i >> 1) * 3],
      );
    const lost = (layout: ReturnType<typeof ringsLayout>) =>
      measure(archive, particles, layout, 720, 4).starsLost;
    assert.ok(lost(ringsLayout(archive, particles)) > 0.4);
    assert.equal(lost({ lines: flat(form.lines), stars: flat(form.stars) }), 0);
  });
});
