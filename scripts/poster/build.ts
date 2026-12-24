// Renders the hero posters from src/data/commits.json: every crop in src/lib/hero-views.ts, as AVIF
// and WebP, into src/assets/hero, with posters.json saying what each one shows. Run it with
// `npm run poster` after the dataset, the particle tokens or a view changes; the same input gives
// the same picture.
//
//   npm run poster              every composition
//   npm run poster -- eye       only the ones named
//   npm run poster -- --out dir somewhere else
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { toRows, type ArchiveDataset } from '../../src/lib/archive.ts';
import {
  archiveForm,
  paintStyleFromTokens,
  styleFromTokens,
} from '../../src/lib/archive-form.ts';
import { readTokens } from '../../src/lib/color.ts';
import { views, type ViewName } from '../../src/lib/hero-views.ts';
import { paintPoster } from './render.ts';

const root = path.resolve(import.meta.dirname, '../..');
const { values, positionals } = parseArgs({
  options: { out: { type: 'string', default: 'src/assets/hero' } },
  allowPositionals: true,
});
/** What posters.json says about each poster. */
interface PosterRecord {
  width: number;
  height: number;
  /** File sizes, in bytes. */
  avif: number;
  webp: number;
  /** Stars in the picture, and how many of them don't stand out. */
  stars: number;
  lost: number;
  /** The smallest star's diameter, in CSS pixels. */
  smallest: number;
}

const names = Object.keys(views) as ViewName[];
const unknown = positionals.filter((name) => !names.includes(name as ViewName));
if (unknown.length)
  throw new Error(
    `No composition called ${unknown.join(', ')}. There are: ${names.join(', ')}.`,
  );
const chosen = positionals.length ? (positionals as ViewName[]) : names;

const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const dataset = JSON.parse(read('src/data/commits.json')) as ArchiveDataset;
const tokens = readTokens(read('src/styles/tokens.css'));
const form = archiveForm(toRows(dataset), styleFromTokens(tokens));
const paint = paintStyleFromTokens(tokens);

const out = path.resolve(root, values.out);
mkdirSync(out, { recursive: true });
const recordFile = path.join(out, 'posters.json');
const record: Record<string, PosterRecord> = existsSync(recordFile)
  ? (JSON.parse(readFileSync(recordFile, 'utf8')) as typeof record)
  : {};

for (const name of chosen)
  for (const [crop, view] of Object.entries(views[name])) {
    const poster = paintPoster(form, view, paint);
    const { width, height, data } = poster;
    const image = sharp(data, { raw: { width, height, channels: 3 } });
    // The picture is fine grain, so quality sets the size almost alone. Higher settings add bytes
    // that don't show at the size the page draws it.
    const [avif, webp] = await Promise.all([
      image.clone().avif({ quality: 48, effort: 7 }).toBuffer(),
      image.clone().webp({ quality: 52, effort: 6 }).toBuffer(),
    ]);
    writeFileSync(path.join(out, `${name}-${crop}.avif`), avif);
    writeFileSync(path.join(out, `${name}-${crop}.webp`), webp);
    record[`${name}-${crop}`] = {
      width,
      height,
      avif: avif.length,
      webp: webp.length,
      stars: poster.stars,
      lost: poster.lost,
      smallest: Number(poster.smallest.toFixed(1)),
    };
  }
writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`);
console.table(record);
