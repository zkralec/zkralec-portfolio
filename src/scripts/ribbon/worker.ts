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
import { ribbonRoute, type SlotThread } from '../../lib/ribbon-route';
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

/**
 * Lines go to the renderer with the even ones first, so a slow device can draw half of them and still
 * have half of every commit.
 */
const shuffled = (count: number) => {
  const half = Math.ceil(count / 2);
  return (i: number) => (i < half ? i * 2 : (i - half) * 2 + 1);
};
const same = (i: number) => i;

const particleSet = (
  set: ParticleArrays,
  polar: PolarArrays,
  ring: Uint8Array,
  from: (i: number) => number,
): ParticleSet => {
  const { count } = set;
  const out: ParticleSet = {
    count,
    rest: new Float32Array(count * 2),
    thread: new Uint8Array(count),
    sizes: new Float32Array(count),
    colors: new Uint8Array(count * 4),
  };
  for (let i = 0; i < count; i++) {
    const k = from(i);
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
    const k = at(i);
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
  const stars = particleSet(form.stars, polar.stars, polar.ring, same);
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

scope.addEventListener('message', ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'prepare') {
    // Rethrown outside the promise, so the page's `error` listener hears about it.
    prepare(data.url).catch((error: unknown) =>
      setTimeout(() => {
        throw error;
      }),
    );
  } else if (!archive) {
    return;
  } else if (data.type === 'route') {
    const { form, threads } = archive;
    const route = ribbonRoute({
      ...data.page,
      band: [form.rings[0].inner, form.rings.at(-1)!.outer],
      slots: data.page.slots.map(({ repo, ...slot }) => {
        const ring = form.rings.findIndex((each) => each.repo === repo);
        return ring < 0 ? slot : { ...slot, thread: threads[ring] };
      }),
    });
    send({ type: 'route', id: data.id, route }, [
      route.points.buffer,
      route.sides.buffer,
      route.half.buffer,
      route.ease.buffer,
    ]);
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
