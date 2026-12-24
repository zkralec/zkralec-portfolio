// Lays out the archive and works out each load-in off the main thread: 279,000 lines take long
// enough on a phone to make the page miss a tap.
import { random } from '../../lib/archive';
import { archiveForm, type ParticleArrays } from '../../lib/archive-form';
import {
  loadIn,
  polarForm,
  type PolarArrays,
  type PolarForm,
} from '../../lib/hero-motion';
import type { ArchiveForm, PaintStyle } from '../../lib/archive-form';
import type { ArchiveFile, FieldSet, FromWorker, ToWorker } from './messages';

const scope = globalThis as unknown as Worker;
const send = (message: FromWorker, moved: ArrayBufferLike[]) =>
  scope.postMessage(message, moved as ArrayBuffer[]);

interface Archive {
  form: ArchiveForm;
  polar: PolarForm;
  paint: PaintStyle;
}
let archive: Archive | undefined;

const fieldSet = (set: ParticleArrays, polar: PolarArrays): FieldSet => {
  const colors = new Uint8Array(set.count * 4);
  for (let i = 0; i < set.count; i++) {
    colors.set(set.colors.subarray(i * 3, i * 3 + 3), i * 4);
    colors[i * 4 + 3] = 256 * random(polar.commit[i], 0, 3);
  }
  // Copies: the worker keeps its own for the next load-in, or the next canvas.
  return {
    count: set.count,
    rest: polar.rest.slice(),
    speed: polar.speed.slice(),
    sizes: set.sizes.slice(),
    colors,
  };
};

async function layOut(url: string): Promise<Archive> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const { rows, form: style, paint } = (await response.json()) as ArchiveFile;
  const form = archiveForm(rows, style);
  return { form, polar: polarForm(form, rows), paint };
}

/** Sends the field. Asked again after a lost context, it already has the layout. */
async function prepare(url: string) {
  archive ??= await layOut(url);
  const { form, polar, paint } = archive;
  const lines = fieldSet(form.lines, polar.lines);
  const stars = fieldSet(form.stars, polar.stars);
  const band: [number, number] = [
    form.rings[0].inner,
    form.rings.at(-1)!.outer,
  ];
  send(
    { type: 'field', field: { lines, stars, paint, band } },
    [lines, stars].flatMap((set) => [
      set.rest.buffer,
      set.speed.buffer,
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
  } else if (archive) {
    const load = loadIn(data.name, archive.form, archive.polar, data.stage);
    send(
      { type: 'load-in', id: data.id, load },
      [load.lines, load.stars].flatMap((set) => [
        set.from.buffer,
        set.start.buffer,
      ]),
    );
  }
});
