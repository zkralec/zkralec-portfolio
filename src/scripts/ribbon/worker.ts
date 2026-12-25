// Lays out the archive, works out the load-in and finds the ribbon's route, all off the main thread.
import { fromRows, random } from '../../lib/archive';
import {
  archiveForm,
  type ArchiveForm,
  type PaintStyle,
  type ParticleArrays,
} from '../../lib/archive-form';
import {
  loadIn,
  polarForm,
  type Arrivals,
  type PolarArrays,
  type PolarForm,
} from '../../lib/hero-motion';
import { unpackLily } from '../../lib/lily';
import { ribbonRiver } from '../../lib/ribbon-river';
import {
  ribbonRoute,
  type PageLayout,
  type Route,
  type SlotThread,
} from '../../lib/ribbon-route';
import type { ArchiveFile } from '../hero-motion/messages';
import type { FromWorker, ParticleSet, ToWorker } from './messages';

const scope = globalThis as unknown as Worker;
const send = (message: FromWorker, moved: ArrayBufferLike[]) =>
  scope.postMessage(message, moved as ArrayBuffer[]);

interface Archive {
  form: ArchiveForm;
  polar: PolarForm;
  paint: PaintStyle;
  /** What a slot has to work with, per ring. */
  threads: SlotThread[];
}
let archive: Archive | undefined;
/** The latest route: the river starts from it. */
let found: { layout: PageLayout; route: Route } | undefined;

/**
 * Lines go to the renderer every fourth one first, then the ones between those, so a slow device can
 * draw a half or a quarter of them and still have as much of every commit.
 */
const shuffled = (count: number) => {
  const order = new Uint32Array(count);
  let k = 0;
  for (const first of [0, 2, 1, 3])
    for (let i = first; i < count; i += 4) order[k++] = i;
  return order;
};
const same = (count: number) =>
  Uint32Array.from({ length: count }, (_, i) => i);

const particleSet = (
  set: ParticleArrays,
  polar: PolarArrays,
  ring: Uint8Array,
  order: Uint32Array,
): ParticleSet => {
  const count = order.length;
  const out: ParticleSet = {
    count,
    rest: new Float32Array(count * 2),
    thread: new Uint8Array(count),
    sizes: new Float32Array(count),
    colors: new Uint8Array(count * 4),
  };
  for (let i = 0; i < count; i++) {
    const k = order[i];
    out.rest[i * 2] = polar.rest[k * 2];
    out.rest[i * 2 + 1] = polar.rest[k * 2 + 1];
    out.thread[i] = ring[polar.commit[k]];
    out.sizes[i] = set.sizes[k];
    for (let c = 0; c < 3; c++) out.colors[i * 4 + c] = set.colors[k * 3 + c];
    out.colors[i * 4 + 3] = 256 * random(polar.commit[k], 0, 3);
  }
  return out;
};

const reordered = (set: Arrivals): Arrivals => {
  const { from, start, travel } = set;
  const at = shuffled(start.length);
  const out = {
    ...set,
    from: new Float32Array(from.length),
    start: new Float32Array(start.length),
    travel:
      typeof travel === 'number' ? travel : new Float32Array(travel.length),
  };
  for (let i = 0; i < start.length; i++) {
    const k = at[i];
    out.from[i * 2] = from[k * 2];
    out.from[i * 2 + 1] = from[k * 2 + 1];
    out.start[i] = start[k];
    if (typeof travel !== 'number') (out.travel as Float32Array)[i] = travel[k];
  }
  return out;
};

async function layOut(url: string): Promise<Archive> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const { rows, form: style, paint } = (await response.json()) as ArchiveFile;
  const form = archiveForm(rows, style);
  const polar = polarForm(form, rows);
  const repos = new Map(fromRows(rows).repos.map((repo) => [repo.index, repo]));
  const threads = form.rings.map(({ repo }, ring): SlotThread => {
    const { lines, commits } = repos.get(repo)!;
    return { ring, lines, commits, stars: [] };
  });
  polar.ring.forEach((ring, i) =>
    threads[ring].stars.push({
      turn: polar.stars.rest[i * 2 + 1] / (2 * Math.PI),
      size: form.stars.sizes[i],
    }),
  );
  return { form, polar, paint, threads };
}

/** Sends the field. Asked again after a lost context, it already has the layout. */
async function prepare(url: string) {
  archive ??= await layOut(url);
  const { form, polar, paint } = archive;
  const lines = particleSet(
    form.lines,
    polar.lines,
    polar.ring,
    shuffled(form.lines.count),
  );
  const stars = particleSet(
    form.stars,
    polar.stars,
    polar.ring,
    same(form.stars.count),
  );
  const speeds = new Map<number, number>();
  polar.ring.forEach((ring, i) => speeds.set(ring, polar.stars.speed[i]));
  send(
    {
      type: 'field',
      field: {
        lines,
        stars,
        paint,
        line: form.lines.sizes[0],
        band: [form.rings[0].inner, form.rings.at(-1)!.outer],
        threads: form.rings.map(({ repo, inner, outer }, i) => ({
          repo,
          middle: (inner + outer) / 2,
          width: outer - inner,
          speed: speeds.get(i)! / (2 * Math.PI),
        })),
      },
    },
    [lines, stars].flatMap((set) => [
      set.rest.buffer,
      set.thread.buffer,
      set.sizes.buffer,
      set.colors.buffer,
    ]),
  );
}

/** Rethrown outside the promise, so the page's `error` listener hears about it. */
const loudly = (error: unknown) =>
  setTimeout(() => {
    throw error;
  });

/**
 * Finds each of a repo's lines a place in the lily: the one at the same angle as its place on the
 * ring, so the ring opens into the flower without anything crossing over.
 */
async function bloom(url: string, repo: number) {
  if (!archive) return;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const plain = response.body!.pipeThrough(new DecompressionStream('gzip'));
  const { positions, colors } = unpackLily(
    new Uint8Array(await new Response(plain).arrayBuffer()),
  );
  const { form, polar } = archive;
  const ring = form.rings.findIndex((each) => each.repo === repo);
  const order = shuffled(form.lines.count).filter(
    (i) => polar.ring[polar.lines.commit[i]] === ring,
  );
  const lines = particleSet(form.lines, polar.lines, polar.ring, order);
  /** Both from the top, clockwise, in turns. A thread starts at the right side of its ring. */
  const turn = (value: number) => value - Math.floor(value);
  const byAngle = (count: number, angle: (i: number) => number) => {
    const angles = Float64Array.from({ length: count }, (_, i) =>
      turn(angle(i) / (2 * Math.PI)),
    );
    return Array.from(angles.keys()).sort((a, b) => angles[a] - angles[b]);
  };
  const places = positions.length / 3;
  const onRing = byAngle(
    lines.count,
    (i) => lines.rest[i * 2 + 1] - Math.PI / 2,
  );
  const inFlower = byAngle(places, (i) =>
    Math.atan2(positions[i * 3], positions[i * 3 + 1]),
  );
  const out = {
    lines,
    positions: new Int16Array(lines.count * 3),
    colors: new Uint8Array(lines.count * 3),
  };
  onRing.forEach((line, i) => {
    const from = inFlower[Math.floor((i * places) / lines.count)];
    for (let k = 0; k < 3; k++) {
      out.positions[line * 3 + k] = positions[from * 3 + k] * 32767;
      out.colors[line * 3 + k] = colors[from * 3 + k];
    }
  });
  send({ type: 'lily', lily: out }, [
    out.positions.buffer,
    out.colors.buffer,
    ...Object.values(lines).flatMap((each) =>
      typeof each === 'number' ? [] : [each.buffer],
    ),
  ]);
}

scope.addEventListener('message', ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'prepare') {
    prepare(data.url).catch(loudly);
  } else if (!archive) {
    return;
  } else if (data.type === 'lily') {
    // Without it the ring stays a ring.
    bloom(data.url, data.repo).catch((error: unknown) =>
      console.warn('No lily:', error),
    );
  } else if (data.type === 'route') {
    const { form, threads } = archive;
    const layout: PageLayout = {
      ...data.page,
      band: [form.rings[0].inner, form.rings.at(-1)!.outer],
      small: threads.filter(({ ring }) =>
        data.page.asides.includes(form.rings[ring].repo),
      ),
      slots: data.page.slots.map(({ repo, ...slot }) => {
        const ring = form.rings.findIndex((each) => each.repo === repo);
        return ring < 0 ? slot : { ...slot, thread: threads[ring] };
      }),
    };
    const route = ribbonRoute(layout);
    // What is sent is gone from here.
    const { points, sides } = route;
    found = {
      layout,
      route: { ...route, points: points.slice(), sides: sides.slice() },
    };
    send({ type: 'route', id: data.id, route }, [
      route.points.buffer,
      route.sides.buffer,
      route.half.buffer,
      route.ease.buffer,
      route.fan.buffer,
      route.near.buffer,
      route.free.buffer,
    ]);
  } else if (data.type === 'river') {
    if (!found) return;
    const river = ribbonRiver(
      found.layout,
      found.route,
      archive.form.rings.map(({ inner, outer }) => ({
        middle: (inner + outer) / 2,
        width: outer - inner,
      })),
    );
    send({ type: 'river', id: data.id, river }, [river.threads.buffer]);
  } else {
    const load = loadIn('timeline', archive.form, archive.polar, data.stage);
    load.lines = reordered(load.lines);
    send(
      { type: 'load-in', id: data.id, load },
      [load.lines, load.stars].flatMap((set) => [
        set.from.buffer,
        set.start.buffer,
      ]),
    );
  }
});
