// The painter: colors as the tokens say, the same pixels every time, and a `lost` count that means
// something, both on made-up fields and on every poster the site ships.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { toRows, type ArchiveDataset } from '../../src/lib/archive.ts';
import {
  archiveForm,
  paintStyleFromTokens,
  styleFromTokens,
  type ArchiveForm,
  type ParticleArrays,
} from '../../src/lib/archive-form.ts';
import { readTokens } from '../../src/lib/color.ts';
import { views, type Crop } from '../../src/lib/hero-views.ts';
import { paintPoster } from './render.ts';

const read = (path: string) =>
  readFileSync(new URL(`../../src/${path}`, import.meta.url), 'utf8');
const tokens = readTokens(read('styles/tokens.css'));
const paint = paintStyleFromTokens(tokens);

const particles = (
  spots: { x: number; y: number; size: number; color: number[] }[],
): ParticleArrays => ({
  count: spots.length,
  ids: Float64Array.from(spots, (_, i) => i),
  positions: Float32Array.from(spots.flatMap(({ x, y }) => [x, y, 0])),
  colors: Uint8Array.from(spots.flatMap(({ color }) => color)),
  sizes: Float32Array.from(spots, ({ size }) => size),
});
const form = (
  lines: Parameters<typeof particles>[0],
  stars: Parameters<typeof particles>[0],
): ArchiveForm => ({
  lines: particles(lines),
  stars: particles(stars),
  rings: [],
});
const crop: Crop = {
  left: -0.1,
  right: 0.1,
  top: -0.1,
  bottom: 0.1,
  scale: 1000,
  designed: 1000,
};
const cream = [243, 234, 215];
const hexAt = (
  { data, width }: { data: Uint8Array; width: number },
  x: number,
  y: number,
) =>
  `#${Buffer.from(data.subarray((y * width + x) * 3, (y * width + x) * 3 + 3)).toString('hex')}`;

describe('the painter', () => {
  test('puts y up, stars at full strength and lines at the line alpha', () => {
    const poster = paintPoster(
      form(
        [{ x: 0.05, y: 0.05, size: 0.01, color: cream }],
        [{ x: -0.05, y: -0.05, size: 0.01, color: cream }],
      ),
      crop,
      paint,
    );
    assert.equal(hexAt(poster, 150, 50), tokens['--color-particle-line-50']);
    assert.equal(hexAt(poster, 50, 150), tokens['--color-ramp-50']);
    assert.equal(hexAt(poster, 5, 5), tokens['--color-canvas']);
  });

  test('counts a star as lost when it sinks into its lines or under another', () => {
    const field = Array.from({ length: 40_000 }, (_, i) => ({
      x: ((i % 200) + 0.5) / 1000 - 0.1,
      y: (Math.floor(i / 200) + 0.5) / 1000 - 0.1,
      size: 0.003,
      color: cream,
    }));
    const star = { x: 0, y: 0, size: 0.004, color: cream };
    const bare = { ...paint, halo: 0, haloFloor: 0.001, glow: 0 };
    const lost = (...args: Parameters<typeof form>) => ({
      bare: paintPoster(form(...args), crop, bare).lost,
      halo: paintPoster(form(...args), crop, paint).lost,
    });
    assert.deepEqual(lost(field, [star]), { bare: 1, halo: 0 });
    const ice = { ...star, color: [56, 139, 255] };
    assert.equal(lost([], [star, ice]).halo, 1);
  });

  test('loses no star in the shipped posters, but for a few on the far rim of a leaning disc', () => {
    const dataset = JSON.parse(read('data/commits.json')) as ArchiveDataset;
    const archive = archiveForm(toRows(dataset), styleFromTokens(tokens));
    for (const [name, crops] of Object.entries(views))
      for (const [size, view] of Object.entries(crops)) {
        // At 1x, where a star has the fewest pixels, so the hardest case.
        const poster = paintPoster(
          archive,
          { ...view, scale: view.designed },
          paint,
        );
        assert.ok(
          poster.lost <= (view.tilt ? poster.stars * 0.02 : 0),
          `${name}-${size} loses ${poster.lost} of ${poster.stars} stars`,
        );
      }
  });
});
