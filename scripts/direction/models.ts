// Exports Artata's two models for /lab/direction: its lily and its galaxy, each with as many particles
// as Artata's repo has lines in src/data/commits.json, so the page has one real line per particle.
// Both are made by Artata's own generators, at its own seed. Only the colors change: a particle gets a
// place on this site's copper-to-ice ramp and a brightness instead of Artata's own pigments.
//
//   node scripts/direction/models.ts ../artata
//
// Only reads from the Artata checkout. Run it again when the line count changes: the page's tests
// compare the two. The files are packed like the lily for /lab/ribbon (src/lib/lily.ts), with the
// place on the ramp and the brightness where that one has red and green.
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import { packLily } from '../../src/lib/lily.ts';

const root = path.resolve(import.meta.dirname, '../..');
const artata = path.resolve(process.argv[2] ?? '../artata');

interface Points {
  /** x, y and z per particle: z is the flower's or the disc's axis. */
  positions: Float32Array;
  normals: Float32Array;
}
interface LilyModule {
  loadBlenderLily(): Promise<void>;
  /** style: along its organ, across it, which organ, how much of a vein. */
  generateBlenderLily(count: number): Points & { style: Float32Array };
}
interface GalaxyModule {
  generateGalaxyCandidate(count: number): Points;
  /** Size, luminosity, coolness and phase per particle. */
  galaxyStyles(positions: ArrayLike<number>): Float32Array;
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

const folder = mkdtempSync(path.join(tmpdir(), 'artata-'));
/** One of Artata's modules, bundled so Node can run it. */
async function load<Module>(entry: string): Promise<Module> {
  const fileName = path.basename(entry, '.ts');
  await build({
    configFile: false,
    root: artata,
    logLevel: 'error',
    publicDir: false,
    cacheDir: path.join(folder, 'cache'),
    build: {
      outDir: folder,
      emptyOutDir: false,
      lib: { entry: path.join(artata, entry), formats: ['es'], fileName },
    },
  });
  return (await import(
    pathToFileURL(path.join(folder, `${fileName}.js`)).href
  )) as Module;
}

const step = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const light = [-0.32, -0.55, 0.78].map((v) => v / Math.hypot(0.32, 0.55, 0.78));

/** A particle's place on the ramp, 0 copper to 1 ice, and its brightness, both 0 to 1. */
type Look = [cool: number, bright: number];

/** Copper in the heart, cream along the petals and ice at their tips; veins stay warm. */
function lilyLook(
  { normals, style }: { normals: Float32Array; style: Float32Array },
  i: number,
): Look {
  const [s, v, organ, veined] = style.subarray(i * 4, i * 4 + 4);
  if (organ < 5.5) {
    const heart = Math.exp(-6 * s * s);
    const vein = step(0.05, 0.75, veined);
    const facing = light.reduce((sum, l, k) => sum + l * normals[i * 3 + k], 0);
    const cool =
      0.1 + 0.86 * step(0.16, 0.92, s + 0.1 * Math.abs(v)) - 0.16 * vein;
    const bright =
      (0.2 + 0.62 * step(-0.4, 0.9, facing) + 0.2 * heart) *
        (1 - 0.3 * Math.abs(v) ** 3) +
      0.26 * vein;
    return [cool, bright];
  }
  // The stigma, the anthers, the filaments and the throat.
  if (organ < 6.5) return [0.36, 0.86];
  if (organ < 7.5) return [0, 1];
  if (organ < 8.5) return [0.12, 0.9];
  return [0.5, 0.7];
}

const target = path.join(root, 'src/assets/lab/direction');
mkdirSync(target, { recursive: true });
function save(name: string, { positions }: Points, look: (i: number) => Look) {
  const colors = new Uint8Array(count * 3);
  for (let i = 0; i < count; i++)
    look(i).forEach((value, k) => {
      colors[i * 3 + k] = Math.round(255 * Math.min(1, Math.max(0, value)));
    });
  const packed = gzipSync(packLily({ positions, colors }), { level: 9 });
  writeFileSync(path.join(target, `${name}.bin`), packed);
  console.log(
    `${name}: ${count} particles, ${(packed.length / 1000).toFixed(0)} KB`,
  );
}

try {
  const { loadBlenderLily, generateBlenderLily } =
    await load<LilyModule>('src/blenderLily.ts');
  await loadBlenderLily();
  const lily = generateBlenderLily(count);
  save('lily', lily, (i) => lilyLook(lily, i));

  const { generateGalaxyCandidate, galaxyStyles } = await load<GalaxyModule>(
    'src/galaxyCandidate.ts',
  );
  const galaxy = generateGalaxyCandidate(count);
  const styles = galaxyStyles(galaxy.positions);
  save('galaxy', galaxy, (i) => {
    const [, luminosity, coolness] = styles.subarray(i * 4, i * 4 + 4);
    return [coolness, luminosity / 1.6];
  });
} finally {
  rmSync(folder, { recursive: true });
}
