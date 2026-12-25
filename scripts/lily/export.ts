// Exports Artata's lily for /lab/ribbon: where each of its particles is and what color, as many of
// them as Artata's repo has lines in src/data/commits.json. The page then has one real line per
// particle. The lily is made by Artata's own generator, at its own seed.
//
//   node scripts/lily/export.ts ../artata
//
// Only reads from the Artata checkout. Run it again when the line count changes: the ribbon's tests
// compare the two. The file is described in src/lib/lily.ts.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import { packLily, STEPS } from '../../src/lib/lily.ts';

const root = path.resolve(import.meta.dirname, '../..');
const artata = path.resolve(process.argv[2] ?? '../artata');

interface Bloom {
  /** x, y and z per particle: z is the flower's axis, toward whoever looks into it. */
  positions: Float32Array;
  normals: Float32Array;
  /** Along its organ, across it, which organ, how much of a vein. */
  style: Float32Array;
}
interface Generator {
  loadBlenderLily(): Promise<void>;
  generateBlenderLily(count: number): Bloom;
}

const dataset = JSON.parse(
  readFileSync(path.join(root, 'src/data/commits.json'), 'utf8'),
) as {
  repos: { label?: string }[];
  commits: { repo: number; added: number; deleted: number }[];
};
const repo = dataset.repos.findIndex(({ label }) => label === 'artata');
const count = dataset.commits
  .filter((commit) => commit.repo === repo)
  .reduce((sum, { added, deleted }) => sum + added + deleted, 0);

const folder = mkdtempSync(path.join(tmpdir(), 'lily-'));
let bloom: Bloom;
try {
  await build({
    configFile: false,
    root: artata,
    logLevel: 'error',
    publicDir: false,
    cacheDir: path.join(folder, 'cache'),
    build: {
      outDir: folder,
      emptyOutDir: false,
      lib: {
        entry: path.join(artata, 'src/blenderLily.ts'),
        formats: ['es'],
        fileName: 'lily',
      },
    },
  });
  const module = pathToFileURL(path.join(folder, 'lily.js')).href;
  const { loadBlenderLily, generateBlenderLily } = (await import(
    module
  )) as Generator;
  await loadBlenderLily();
  bloom = generateBlenderLily(count);
} finally {
  rmSync(folder, { recursive: true });
}

type Rgb = [number, number, number];
const mix = (a: Rgb, b: Rgb, share: number) =>
  a.map((v, i) => v + (b[i] - v) * share) as Rgb;
const step = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const light = [-0.32, -0.55, 0.78].map((v) => v / Math.hypot(0.32, 0.55, 0.78));

/** The color Artata's shader (src/lilyShaders.ts, BLENDER_LILY) gives a particle. */
function pigment(i: number): Rgb {
  const { positions, normals, style } = bloom;
  const [s, v, organ, veined] = style.subarray(i * 4, i * 4 + 4);
  const heart = Math.exp(-4.5 * s * s);
  let color: Rgb;
  let bright: number;
  if (organ < 5.5) {
    const blush = (1 - step(0.22, 0.95, Math.abs(v))) * (1 - step(0.48, 1, s));
    color = mix([0.96, 0.79, 0.63], [0.78, 0.25, 0.34], blush * 0.78);
    color = mix(color, [1, 0.42, 0.095], heart * 0.88);
    const vein = step(0.045, 0.8, veined);
    color = mix(color, [0.53, 0.035, 0.11], vein * (1 - 0.7 * heart));
    const facing = light.reduce((sum, l, k) => sum + l * normals[i * 3 + k], 0);
    bright =
      (0.34 + 1.24 * step(-0.4, 0.88, facing) + 0.5 * heart) *
      (1 - 0.38 * Math.abs(v) ** 3);
  } else if (organ < 6.5) [color, bright] = [[1, 0.78, 0.36], 1.65];
  else if (organ < 7.5) [color, bright] = [[1, 0.43, 0.055], 2.4];
  else if (organ < 8.5) [color, bright] = [[1, 0.58, 0.17], 2];
  else [color, bright] = [[0.86, 0.82, 0.39], 1.65];
  const sheen =
    0.85 +
    0.15 * Math.sin(81.7 * positions[i * 3] + 99.3 * positions[i * 3 + 2]);
  // Artata adds its particles up on a screen that clips; here each stays within its color.
  return color.map((c) => 1 - Math.exp(-1.5 * c * bright * sheen)) as Rgb;
}

const colors = new Uint8Array(count * 3);
for (let i = 0; i < count; i++)
  colors.set(
    pigment(i).map((c) => Math.round(c * 255)),
    i * 3,
  );
const packed = gzipSync(packLily({ positions: bloom.positions, colors }), {
  level: 9,
});
const target = path.join(root, 'src/assets/lab/artata-lily.bin');
writeFileSync(target, packed);
console.log(
  `${count} particles, ${STEPS} steps across, ${(packed.length / 1000).toFixed(0)} KB`,
);
