// Lays out the archive for /lab/direction, finds the ribbon's path and unpacks Artata's models, all off
// the main thread.
import { fromRows, random, type Commit } from '../../lib/archive';
import { archiveForm, type ArchiveForm } from '../../lib/archive-form';
import { LEAD_IN, scaleOf } from '../../lib/direction-chart';
import { onChart } from '../../lib/direction-motion';
import { buildPath } from '../../lib/direction-path';
import { polarForm, type PolarForm } from '../../lib/hero-motion';
import { unpackLily } from '../../lib/lily';
import type { ArchiveFile } from '../hero-motion/messages';
import {
  FORM_STRIDE,
  PENS,
  STRIDE,
  type FromWorker,
  type ParticleSet,
  type ToWorker,
} from './messages';

const scope = globalThis as unknown as Worker;
const send = (message: FromWorker, moved: ArrayBufferLike[]) =>
  scope.postMessage(message, moved as ArrayBuffer[]);
const TAU = 2 * Math.PI;

interface Archive {
  form: ArchiveForm;
  polar: PolarForm;
  commits: Commit[];
}
let archive: Archive | undefined;
let modelLines: number[] = [];

/**
 * Lines go to the renderer every fourth one first, then the ones between those, so a slow device can
 * draw a half or a quarter of them and still have as much of every commit.
 */
const shuffled = (count: number) => {
  const order: number[] = [];
  for (const first of [0, 2, 1, 3])
    for (let i = first; i < count; i += 4) order.push(i);
  return order;
};

interface Particle {
  share: number;
  lane: number;
  date: number;
  chart: number;
  thread: number;
  cool: number;
  grain: number;
  commit: number;
  swing: number;
  size: number;
}
const pack = (count: number, read: (i: number) => Particle): ParticleSet => {
  const data = new ArrayBuffer(count * STRIDE);
  const view = new DataView(data);
  const unsigned = (value: number, most: number) =>
    Math.round(Math.min(1, Math.max(0, value)) * most);
  for (let i = 0; i < count; i++) {
    const p = read(i);
    const at = i * STRIDE;
    view.setUint16(at, unsigned(p.share, 65535), true);
    view.setInt16(
      at + 2,
      Math.round(Math.min(1, Math.max(-1, p.lane)) * 32767),
      true,
    );
    view.setUint16(at + 4, unsigned(p.date, 65535), true);
    view.setUint16(at + 6, unsigned(p.chart, 65535), true);
    view.setUint8(at + 8, p.thread);
    view.setUint8(at + 9, unsigned(p.cool, 255));
    view.setUint8(at + 10, unsigned(p.grain, 255));
    view.setUint8(at + 11, unsigned(p.commit, 255));
    view.setUint8(at + 12, unsigned(p.swing, 255));
    view.setUint8(at + 13, unsigned(p.size, 255));
  }
  return { count, data };
};

/**
 * Threads are spun from fibers: lines gather in a few even circles across their ring, and some stray
 * between them.
 */
const STRAYS = 0.12;
const LOOSE = 0.09;

async function prepare({
  url,
  repo,
  chart,
  fibers: [fewest, most],
}: Extract<ToWorker, { type: 'prepare' }>) {
  if (!archive) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    const { rows, form: style } = (await response.json()) as ArchiveFile;
    const form = archiveForm(rows, style);
    archive = {
      form,
      polar: polarForm(form, rows),
      commits: fromRows(rows).commits,
    };
  }
  const { form, polar, commits } = archive;
  const { rings } = form;
  const lines = new Array<number>(rings.length).fill(0);
  commits.forEach((commit, i) => (lines[polar.ring[i]] += commit.lines));
  const largest = Math.max(...lines);
  const fibers = lines.map((count) =>
    Math.round(fewest + (most - fewest) * Math.sqrt(count / largest)),
  );
  const first = commits[0].time - LEAD_IN;
  const last = commits.at(-1)!.time;
  const scale = scaleOf(first, last);
  const dateOf = (time: number) => (time - first) / (last - first);
  const loudest = Math.log1p(
    Math.max(...commits.map((commit) => commit.lines)),
  );
  /** How far a pen swings for a commit, by the logarithm of its lines. */
  const swingOf = (commit: Commit) =>
    0.04 + 0.96 * (Math.log1p(commit.lines) / loudest) ** 2.6;

  // Lines are stored in commit order.
  const starts = new Uint32Array(commits.length);
  for (let c = 1; c < commits.length; c++)
    starts[c] = starts[c - 1] + commits[c - 1].lines;
  const line = (i: number): Particle => {
    const c = polar.lines.commit[i];
    const commit = commits[c];
    const thread = polar.ring[c];
    const { inner, outer } = rings[thread];
    const k = i - starts[c];
    const place = (polar.lines.rest[i * 2] - inner) / (outer - inner);
    const n = fibers[thread];
    const strays = random(commit.seed, k, 5) < STRAYS;
    const fiber = Math.min(n - 1, Math.max(0, Math.floor(place * n)));
    const loose =
      (random(commit.seed, k, 6) + random(commit.seed, k, 7) - 1) * LOOSE;
    const lane = strays ? place : (fiber + 0.5 + loose) / n;
    const date = dateOf(commit.time);
    return {
      // On the chart a line's place is how far the pen's swing has died away.
      share: chart
        ? random(commit.seed, k, 8) ** 1.5
        : (polar.lines.rest[i * 2 + 1] / TAU - 0.25 + 1) % 1,
      lane: lane * 2 - 1,
      date,
      chart: onChart(scale, date),
      thread,
      // The ramp's family colors, 0 copper to 1 ice, found again from the bytes.
      cool: coolOf(form.lines.colors, i),
      grain: random(commit.seed, k, 9),
      commit: random(commit.seed, 0, 3),
      swing: swingOf(commit),
      size: 0,
    };
  };
  const modelThread = rings.findIndex((ring) => ring.repo === repo);
  const order = shuffled(form.lines.count);
  modelLines = order.filter(
    (i) => polar.ring[polar.lines.commit[i]] === modelThread,
  );
  const biggest = Math.max(...form.stars.sizes);
  const star = (i: number): Particle => {
    const thread = polar.ring[i];
    const { inner, outer } = rings[thread];
    const date = dateOf(commits[i].time);
    return {
      share: (polar.stars.rest[i * 2 + 1] / TAU - 0.25 + 1) % 1,
      lane: ((polar.stars.rest[i * 2] - inner) / (outer - inner)) * 2 - 1,
      date,
      chart: onChart(scale, date),
      thread,
      cool: commits[i].private ? 0.6 : coolOf(form.stars.colors, i),
      grain: random(commits[i].seed, 0, 9),
      commit: random(commits[i].seed, 0, 3),
      swing: 0,
      size: form.stars.sizes[i] / biggest,
    };
  };
  // A pen that has nothing to write still leaves a line, from its repo's first commit on.
  const born = rings.map(({ repo: own }) =>
    dateOf(commits.find((commit) => commit.repo === own)!.time),
  );
  const pen = (i: number): Particle => {
    const thread = Math.floor(i / PENS);
    return {
      share: ((i % PENS) + 0.5) / PENS,
      lane: 0,
      date: born[thread],
      chart: onChart(scale, born[thread]),
      thread,
      cool: 0.5,
      grain: 0.5,
      commit: 0.5,
      swing: 0,
      size: 0,
    };
  };

  const speeds = new Map<number, number>();
  polar.ring.forEach((ring, i) => speeds.set(ring, polar.stars.speed[i]));
  const sets = {
    lines: pack(order.length, (i) => line(order[i])),
    stars: pack(form.stars.count, star),
    pens: pack(chart ? PENS * rings.length : 0, pen),
    model: pack(modelLines.length, (i) => line(modelLines[i])),
  };
  send(
    {
      type: 'field',
      field: {
        ...sets,
        modelThread,
        threads: rings.map(({ repo: own, inner, outer }, i) => ({
          repo: own,
          inner,
          outer,
          lines: lines[i],
          speed: speeds.get(i)! / TAU,
          fibers: fibers[i],
        })),
        span: [first, last],
      },
    },
    Object.values(sets).map(({ data }) => data),
  );
}

/** Where on the ramp a line's color is. The five stops differ most in how much blue they have. */
function coolOf(colors: Uint8Array, i: number) {
  const blue = colors[i * 3 + 2] - colors[i * 3];
  return blue > 150
    ? 1
    : blue > 20
      ? 0.75
      : blue > -40
        ? 0.5
        : blue > -120
          ? 0.25
          : 0;
}

/**
 * Gives each of the thread's lines a place in the model: the one at about the same angle as its place
 * along the thread, so the thread opens into the model without everything crossing over.
 */
async function shape(id: number, url: string) {
  if (!archive) return;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const plain = response.body!.pipeThrough(new DecompressionStream('gzip'));
  const { positions, colors } = unpackLily(
    new Uint8Array(await new Response(plain).arrayBuffer()),
  );
  const count = modelLines.length;
  const places = positions.length / 3;
  const sorted = (length: number, value: (i: number) => number) => {
    const values = Float64Array.from({ length }, (_, i) => value(i));
    return Array.from(values.keys()).sort((a, b) => values[a] - values[b]);
  };
  const { rest } = archive.polar.lines;
  const along = sorted(
    count,
    (i) => (rest[modelLines[i] * 2 + 1] / TAU + 0.75) % 1,
  );
  const around = sorted(places, (i) =>
    Math.atan2(positions[i * 3], positions[i * 3 + 1]),
  );
  const data = new ArrayBuffer(count * FORM_STRIDE);
  const view = new DataView(data);
  along.forEach((to, i) => {
    const from = around[Math.floor((i * places) / count)];
    for (let k = 0; k < 3; k++)
      view.setInt16(
        to * FORM_STRIDE + k * 2,
        // y goes down on the page, and up in the model.
        Math.round(positions[from * 3 + k] * (k === 1 ? -32767 : 32767)),
        true,
      );
    view.setUint8(to * FORM_STRIDE + 6, colors[from * 3]);
    view.setUint8(to * FORM_STRIDE + 7, colors[from * 3 + 1]);
  });
  send({ type: 'model', id, form: data }, [data]);
}

/** Rethrown outside the promise, so the page's `error` listener hears about it. */
const loudly = (error: unknown) =>
  setTimeout(() => {
    throw error;
  });

scope.addEventListener('message', ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'prepare') prepare(data).catch(loudly);
  else if (data.type === 'model')
    // Without it the thread stays a thread.
    shape(data.id, data.url).catch((error: unknown) =>
      console.warn('No model:', error),
    );
  else {
    const path = buildPath(data.plan);
    send(
      { type: 'path', id: data.id, path },
      [...Object.values(path), ...Object.values(path.water ?? {})].flatMap(
        (value) => (value instanceof Float32Array ? [value.buffer] : []),
      ),
    );
  }
});
