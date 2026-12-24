// Renders the hero posters from src/data/commits.json: every crop in src/lib/hero-views.ts, as AVIF
// and WebP, into src/assets/hero, with a JSON file per composition saying what its posters show. The
// same input gives the same picture.
//
// The home hero's posters (eye) aren't in git: `npm run dev`, `check` and `build` draw them first, so
// they always match the data, here, in CI and on Vercel. The lab's other two compositions are
// committed; redraw those by hand.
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
import { views, type Crop, type ViewName } from '../../src/lib/hero-views.ts';
import { paintPoster } from './render.ts';

const root = path.resolve(import.meta.dirname, '../..');
const { values, positionals } = parseArgs({
  options: { out: { type: 'string', default: 'src/assets/hero' } },
  allowPositionals: true,
});
/** What a composition’s JSON file says about each of its posters. */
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

const started = performance.now();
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
/** Leaves a file alone when it already says this, so a running dev server doesn't reload. */
const save = (file: string, content: Buffer) => {
  const target = path.join(out, file);
  if (!existsSync(target) || !readFileSync(target).equals(content))
    writeFileSync(target, content);
};

async function draw(name: string, crop: string, view: Crop) {
  const poster = paintPoster(form, view, paint);
  const { width, height, data } = poster;
  const image = sharp(data, { raw: { width, height, channels: 3 } });
  // The picture is fine grain, so quality sets the size almost alone. Higher settings add bytes
  // that don't show at the size the page draws it. Every build waits for the AVIF: effort 4 takes
  // three times as long as 3, looks the same and saves 2 KB on a phone.
  const [avif, webp] = await Promise.all([
    image.clone().avif({ quality: 48, effort: 3 }).toBuffer(),
    image.clone().webp({ quality: 52, effort: 6 }).toBuffer(),
  ]);
  save(`${name}-${crop}.avif`, avif);
  save(`${name}-${crop}.webp`, webp);
  const record: PosterRecord = {
    width,
    height,
    avif: avif.length,
    webp: webp.length,
    stars: poster.stars,
    lost: poster.lost,
    smallest: Number(poster.smallest.toFixed(1)),
  };
  return [crop, record] as const;
}

for (const name of chosen) {
  const drawn = await Promise.all(
    Object.entries(views[name]).map(([crop, view]) => draw(name, crop, view)),
  );
  const record = Object.fromEntries(drawn);
  save(`${name}.json`, Buffer.from(`${JSON.stringify(record, null, 2)}\n`));
  console.log(name);
  console.table(record);
}
const seconds = ((performance.now() - started) / 1000).toFixed(1);
console.log(`Drew ${chosen.join(', ')} in ${seconds} s.`);
