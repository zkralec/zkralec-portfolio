import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { archiveForm, styleFromTokens } from './archive-form.ts';
import { fromRows, toRows, type ArchiveDataset } from './archive.ts';
import { readTokens } from './color.ts';
import { packLily, unpackLily } from './lily.ts';
import { ribbonMotion } from './ribbon-motion.ts';
import { ribbonRiver } from './ribbon-river.ts';
import {
  ribbonRoute,
  sizesFor,
  type Box,
  type PageLayout,
  type SlotThread,
} from './ribbon-route.ts';
import { styleNames, styles } from './ribbon-styles.ts';

const read = (file: string) =>
  readFileSync(new URL(file, import.meta.url), 'utf8');
const dataset = JSON.parse(read('../data/commits.json')) as ArchiveDataset & {
  repos: { label?: string }[];
};
const rows = toRows(dataset);
const { rings } = archiveForm(
  rows,
  styleFromTokens(readTokens(read('../styles/tokens.css'))),
);
const repos = new Map(fromRows(rows).repos.map((repo) => [repo.index, repo]));
const threads = rings.map(({ repo }, ring): SlotThread => {
  const { lines, commits } = repos.get(repo)!;
  const stars = Array.from({ length: commits }, (_, i) => ({
    turn: i / commits,
    size: 0.006,
  }));
  return { ring, lines, commits, stars };
});
const middles = rings.map(({ inner, outer }) => (inner + outer) / 2);
const band: [number, number] = [rings[0].inner, rings.at(-1)!.outer];

/** A page like the home page at a width: hero, two rows of cards, a long list, Contact. */
function pageAt(width: number): PageLayout {
  const phone = width < 640;
  const view = phone ? 844 : 900;
  const side = phone ? 20 : (width - Math.min(1280, width - 64)) / 2;
  const inner = width - 2 * side;
  const text: Box[] = [];
  let y = 0;
  /** So many lines, each a little shorter or longer than the one before. */
  const lines = (count: number, x: number, wide: number, height = 22) => {
    for (let i = 0; i < count; i++, y += height * 1.35)
      text.push({ x, y, width: wide * (0.82 + 0.06 * ((i * 7) % 4)), height });
  };
  const radius = phone ? 450 : 733;
  const eye = { x: width / 2, y: phone ? 560 : 455, radius, bottom: 860 };
  y = eye.y - 130;
  lines(phone ? 5 : 6, width / 2 - 125, 250, 34);
  y = 960;
  lines(phone ? 8 : 4, side, phone ? inner : inner * 0.55);
  y += 180;
  const sections = [{ id: 'work', y: y - 90, bottom: 0 }];
  lines(2, side, inner * 0.5);
  y += 50;
  const columns = phone ? 1 : 2;
  const wide = (inner - 32 * (columns - 1)) / columns;
  const slots = ['one', 'two', 'three', 'four'].map((id, i) => {
    const x = side + (i % columns) * (wide + 32);
    const slot = { id, x, y, width: wide, height: wide * 0.75 };
    const top = y;
    y += slot.height + 24;
    lines(6, x, wide * 0.95);
    y = i % columns < columns - 1 ? top : y + 100;
    const ring = [23, 24, undefined, 11][i];
    return ring === undefined ? slot : { ...slot, thread: threads[ring] };
  });
  y += 90;
  sections.push({ id: 'other-work', y: y - 90, bottom: 0 });
  for (let row = 0; row < 12; row++) {
    const top = y;
    if (!phone) lines(2, side, 150, 14);
    y = top;
    lines(
      5,
      phone ? side : side + 0.26 * inner,
      phone ? inner : Math.min(560, 0.5 * inner),
    );
    y += 90;
  }
  // A heading beside or above what belongs to it, twice.
  for (const id of ['experience', 'skills']) {
    y += 90;
    sections.push({ id, y: y - 90, bottom: 0 });
    const top = y;
    const beside = width >= 800;
    lines(3, side, beside ? 0.3 * inner : Math.min(inner, 520), 40);
    y = beside ? top : y + 40;
    for (let group = 0; group < 4; group++) {
      const x = beside ? side + 0.38 * inner : side;
      lines(5, x, beside ? Math.min(0.45 * inner, 600) : inner);
      y += 60;
    }
  }
  y += 90;
  sections.push({ id: 'contact', y: y - 90, bottom: 0 });
  const contact = y;
  // The closing Eye is beside the text, or under it where there's no room.
  const beside = width >= 800;
  lines(8, side, phone ? inner : 420);
  const across = beside ? 328 : Math.min(inner, 544) / 2;
  const closing = beside
    ? { x: side + inner - 330, y: contact + 200, radius: across, hole: 0.42 }
    : { x: width / 2, y: y + 80 + across, radius: across, hole: 0.45 };
  sections.forEach((section, i) => {
    section.bottom = sections[i + 1]?.y ?? closing.y + closing.radius + 60;
  });
  for (const dy of [-40, 0, 40])
    text.push({
      x: closing.x - 60,
      y: closing.y + dy - 10,
      width: 120,
      height: 20,
    });
  return {
    width,
    height: closing.y + closing.radius + 60,
    eye,
    band,
    closing,
    text,
    slots,
    sections,
    small: threads.filter(({ ring }) => ring % 6 === 1),
    view,
  };
}

const found = [390, 768, 1024, 1440, 1920].map((width) => {
  const layout = pageAt(width);
  const route = ribbonRoute(layout);
  const river = ribbonRiver(
    layout,
    route,
    rings.map(({ inner, outer }, i) => ({
      middle: middles[i],
      width: outer - inner,
    })),
  );
  return { width, layout, route, river };
});

test('neither the ribbon nor the river comes near text', () => {
  for (const { width, route, river } of found) {
    const { clear } = sizesFor(width);
    assert.ok(
      route.clearance >= clear - 0.5,
      `route at ${width}: ${route.clearance}`,
    );
    assert.ok(
      river.clearance >= clear - 0.5,
      `river at ${width}: ${river.clearance}`,
    );
  }
});

test('threads of the river only ever run down, from one Eye to the other', () => {
  for (const { width, layout, route, river } of found) {
    const { count } = route;
    const { eye, closing } = layout;
    rings.forEach((_, k) => {
      const at = (n: number) =>
        river.threads.subarray((k * count + n) * 4, (k * count + n) * 4 + 2);
      for (let n = 1; n < count; n++)
        assert.ok(
          at(n)[1] >= at(n - 1)[1] - 0.01,
          `${width}: thread ${k} at ${n}`,
        );
      // It leaves and arrives right where its ring moves straight down.
      const place = (middles[k] - band[0]) / (band[1] - band[0]);
      const rim = closing.hole + (1 - closing.hole) * place;
      for (const [n, x, y] of [
        [0, eye.x + middles[k] * eye.radius, eye.y],
        [count - 1, closing.x + rim * closing.radius, closing.y],
      ]) {
        assert.ok(
          Math.abs(at(n)[0] - x) < 1,
          `${width}: thread ${k}, x at ${n}`,
        );
        assert.ok(
          Math.abs(at(n)[1] - y) < 1,
          `${width}: thread ${k}, y at ${n}`,
        );
      }
    });
  }
});

test('threads of the river keep their order, except on the way to a ring', () => {
  for (const { width, route, river } of found) {
    const free = threads.filter(
      ({ ring }) => !route.loops.some((loop) => loop.ring === ring),
    );
    /** How far across the page a thread is at a height. */
    const placeAt = (k: number, y: number) => {
      const n = Array.from({ length: route.count }).findIndex(
        (_, i) => river.threads[(k * route.count + i) * 4 + 1] >= y,
      );
      return river.threads[(k * route.count + n) * 4];
    };
    const { eye, closing } = pageAt(width);
    for (let y = eye.bottom + 100; y < closing.y - 100; y += 170) {
      const xs = free.map(({ ring }) => placeAt(ring, y));
      for (let i = 1; i < xs.length; i++)
        assert.ok(
          xs[i] > xs[i - 1] - 6,
          `${width} at ${y}: ${xs[i - 1]}, ${xs[i]}`,
        );
    }
  }
});

test('every ring hangs in its slot, and small ones keep out of them', () => {
  for (const { width, layout, route, river } of found)
    for (const way of [route, river]) {
      const inSlot = (loop: { x: number; y: number }) =>
        layout.slots.find(
          ({ x, y, width: w, height }) =>
            loop.x > x && loop.x < x + w && loop.y > y && loop.y < y + height,
        )?.id;
      assert.deepEqual(
        way.loops.map(({ ring, slot }) => [ring, slot]).sort(),
        layout.slots
          .flatMap(({ id, thread }) => (thread ? [[thread.ring, id]] : []))
          .sort(),
      );
      for (const loop of way.loops) assert.equal(inSlot(loop), loop.slot);
      assert.ok(way.asides.length > 0, `${width}: no small loops`);
      for (const loop of way.asides) assert.equal(inSlot(loop), undefined);
    }
});

test('scrolling down never moves a thread back', () => {
  for (const { width, layout, route, river } of found) {
    const { view, eye, closing } = layout;
    const most = layout.height - view;
    for (const [name, way] of Object.entries({ route, river })) {
      const loops = [...way.loops, ...way.asides];
      const motion = ribbonMotion({
        route: { ...route, ...way, loops },
        streams: name === 'river' ? river.threads : undefined,
        eye,
        closing,
        band,
        view,
        most,
        middles,
      });
      rings.forEach((_, k) => {
        let last = motion.pose(k, 0);
        for (let scroll = 12; scroll <= most; scroll += 12) {
          const next = motion.pose(k, scroll);
          for (const key of ['tail', 'head', 'out', 'wound'] as const)
            assert.ok(
              next[key] >= last[key] - 0.01,
              `${name} at ${width}: ${key} of thread ${k} at ${scroll}`,
            );
          last = next;
        }
        assert.ok(motion.pose(k, most).wound > 0.999);
      });
    }
  }
});

test('the lily has one particle for every line of Artata', () => {
  const file = readFileSync(
    new URL('../assets/lab/artata-lily.bin', import.meta.url),
  );
  const { positions, colors } = unpackLily(new Uint8Array(gunzipSync(file)));
  const artata = dataset.repos.findIndex(({ label }) => label === 'artata');
  // Run scripts/lily/export.ts again if this fails: commits.json has changed.
  assert.equal(positions.length / 3, repos.get(artata)!.lines);
  assert.equal(colors.length, positions.length);
  assert.ok(positions.every((value) => Math.abs(value) <= 1));
});

test('a packed lily unpacks to the same flower', () => {
  const positions = Float32Array.from({ length: 300 }, (_, i) =>
    Math.sin(i * 12.9898),
  );
  const colors = Uint8Array.from({ length: 300 }, (_, i) => (i * 37) % 256);
  const { positions: back, colors: shades } = unpackLily(
    packLily({ positions, colors }),
  );
  let reach = 0;
  for (let i = 0; i < 100; i++)
    reach = Math.max(
      reach,
      Math.hypot(positions[i * 3], positions[i * 3 + 1]),
      Math.abs(positions[i * 3 + 2]),
    );
  for (let i = 0; i < 100; i++) {
    const near = Array.from({ length: 100 }, (_, k) =>
      Math.hypot(
        ...[0, 1, 2].map((c) => positions[i * 3 + c] / reach - back[k * 3 + c]),
      ),
    );
    const k = near.indexOf(Math.min(...near));
    assert.ok(near[k] < 0.004);
    for (let c = 0; c < 3; c++)
      assert.ok(Math.abs(colors[i * 3 + c] - shades[k * 3 + c]) <= 8);
  }
});

test('a style is a share of every effect', () => {
  assert.equal(styleNames.length, 7);
  for (const name of styleNames)
    for (const amount of Object.values(styles[name].amounts))
      assert.ok(amount >= 0 && amount <= 1, name);
});
