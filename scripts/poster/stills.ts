// Renders what /lab/ribbon shows where it can't move, from src/data/commits.json: each case study's
// ring for its poster slot and the closing Eye at Contact, as WebP, into src/assets/lab. The rings are
// laid out by the same functions as the moving ones, so they hold the same lines and commits.
//
//   node scripts/poster/stills.ts
import { readFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {
  fromRows,
  toRows,
  type ArchiveDataset,
} from '../../src/lib/archive.ts';
import {
  archiveForm,
  paintStyleFromTokens,
  styleFromTokens,
  type ArchiveForm,
  type ParticleArrays,
} from '../../src/lib/archive-form.ts';
import { readTokens } from '../../src/lib/color.ts';
import { polarForm, type PolarArrays } from '../../src/lib/hero-motion.ts';
import type { Crop } from '../../src/lib/hero-views.ts';
import { ringLook, spreadStars } from '../../src/lib/ribbon-route.ts';
import { paintPoster } from './render.ts';

const root = path.resolve(import.meta.dirname, '../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const dataset = JSON.parse(read('src/data/commits.json')) as ArchiveDataset & {
  repos: { name?: string; label?: string }[];
};
const tokens = readTokens(read('src/styles/tokens.css'));
const rows = toRows(dataset);
const form = archiveForm(rows, styleFromTokens(tokens));
const polar = polarForm(form, rows);
const paint = paintStyleFromTokens(tokens);

async function save(name: string, from: ArchiveForm, crop: Crop, alpha = 1) {
  const { width, height, data } = paintPoster(from, crop, {
    ...paint,
    lineAlpha: Math.min(1, paint.lineAlpha * alpha),
  });
  const file = path.join(root, `src/assets/lab/${name}.webp`);
  const { size } = await sharp(data, { raw: { width, height, channels: 3 } })
    .webp({ quality: 50, effort: 6 })
    .toFile(file);
  console.log(name, `${width} x ${height}`, `${(size / 1000).toFixed(0)} KB`);
}
const square = (scale: number, designed: number): Crop => ({
  left: -1.02,
  right: 1.02,
  top: -1.02,
  bottom: 1.02,
  scale,
  designed,
});

await save('still-closing', form, square(560, 320));

/** The repo behind each case study that has one, as in src/content/work. */
const slots = {
  artata: 'artata',
  'ticket-triage': 'zkralec/ticket-triage',
  'chesapeake-community-connect': 'drsimonread/ChesapeakeCommunityConnect-Old',
};
/** A slot's ring from its middle to its rim on a desktop, and the Eye's radius there. */
const OUTER = 160;
const EYE = 800;
const repos = fromRows(rows).repos;
for (const [slot, name] of Object.entries(slots)) {
  const index = dataset.repos.findIndex(
    (each) => each.name === name || each.label === name,
  );
  const repo = repos.find((each) => each.index === index);
  const ring = form.rings.findIndex((each) => each.repo === index);
  if (!repo || ring < 0) throw new Error(`No repo called ${name}`);
  const { inner, outer } = form.rings[ring];
  const look = ringLook(OUTER, repo);
  const own = Array.from(polar.ring.keys()).filter(
    (i) => polar.ring[i] === ring,
  );
  const spread = spreadStars(
    own.map((i) => ({
      turn: polar.stars.rest[i * 2 + 1] / (2 * Math.PI),
      size: form.stars.sizes[i],
    })),
    look,
    EYE,
  );
  /** Takes the chosen particles out of the Eye and puts them on a ring of this size. */
  const lay = (
    set: ParticleArrays,
    from: PolarArrays,
    chosen: number[],
    place: (
      i: number,
      k: number,
    ) => { along: number; over: number; size: number },
  ): ParticleArrays => {
    const out: ParticleArrays = {
      count: chosen.length,
      ids: new Float64Array(chosen.length),
      positions: new Float32Array(chosen.length * 3),
      colors: new Uint8Array(chosen.length * 3),
      sizes: new Float32Array(chosen.length),
    };
    chosen.forEach((i, k) => {
      const { along, over, size } = place(i, k);
      const angle = from.rest[i * 2 + 1] + along / look.radius;
      const radius = (look.radius + 0.5 * look.band * over) / OUTER;
      out.ids[k] = set.ids[i];
      out.positions[k * 3] = radius * Math.sin(angle);
      out.positions[k * 3 + 1] = radius * Math.cos(angle);
      out.colors.set(set.colors.subarray(i * 3, i * 3 + 3), k * 3);
      out.sizes[k] = size / OUTER;
    });
    return out;
  };
  const lines = Array.from(polar.lines.commit.keys()).filter(
    (i) => polar.ring[polar.lines.commit[i]] === ring,
  );
  const still: ArchiveForm = {
    rings: [{ repo: index, inner: 1 - look.band / OUTER, outer: 1 }],
    lines: lay(form.lines, polar.lines, lines, (i) => {
      const radius = polar.lines.rest[i * 2];
      const lane = (2 * radius - inner - outer) / (outer - inner) || 0;
      // Closer to the middle of the band, with a few strays: as in the shader.
      const over = lane * (0.42 + 0.58 * lane * lane);
      return {
        along: 0,
        over,
        size: look.line * (1.1 - 0.45 * Math.abs(over)),
      };
    }),
    stars: lay(form.stars, polar.stars, own, (i, k) => ({
      along: spread[k * 2],
      over: spread[k * 2 + 1],
      size: Math.max(paint.starFloor, form.stars.sizes[i] * EYE) * look.star,
    })),
  };
  await save(`still-${slot}`, still, square(320, 160), look.bright);
}
