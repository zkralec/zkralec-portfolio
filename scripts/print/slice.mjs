/**
 * Slices the lily in PrusaSlicer's resin mode and packs the layer images the page flashes:
 *
 *     node scripts/print/slice.mjs
 *
 * Reads scripts/print/out/lily.stl (written by export.py: the lily, its supports and its raft, standing on
 * the plate at z = 0). The printer, print and resin settings are PrusaSlicer's own for an Original Prusa
 * SL1S SPEED with orange resin at 0.05 mm; only its supports and pad are switched off, since the STL
 * brings its own. The result is an .sl1s archive: one 2560 x 1620 picture per layer, as the printer's
 * screen would show it.
 *
 * The page gets every `EVERY`th of those layers at a quarter of the screen's resolution, in
 * src/assets/lab/print/layers.bin, and the facts about the real print in layers.json.
 */
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { gzipSync } from 'node:zlib';
import sharp from 'sharp';

const slicer = '/Applications/PrusaSlicer.app/Contents/MacOS/PrusaSlicer';
const profiles =
  '/Applications/PrusaSlicer.app/Contents/Resources/profiles/PrusaResearchSLA.ini';
const PRESETS = {
  printer: 'Original Prusa SL1S SPEED',
  sla_print: '0.05 Normal @SL1S',
  sla_material: 'Prusament Resin Tough Prusa Orange @0.05 SL1S',
};
/** One layer in this many reaches the page. */
const EVERY = Number(process.env.EVERY ?? 6);
/** Screen pixels per packed pixel, each way. */
const SHRINK = 4;

const out = 'scripts/print/out';
const stl = process.argv[2] ?? `${out}/lily.stl`;

/** PrusaSlicer's presets inherit from one another; this flattens one into plain keys. */
function preset(sections, kind, name) {
  const own = sections.get(`${kind}:${name}`);
  if (!own) throw new Error(`No preset ${kind}:${name}`);
  const merged = {};
  for (const parent of (own.inherits ?? '').split(';')) {
    if (parent.trim())
      Object.assign(merged, preset(sections, kind, parent.trim()));
  }
  return Object.assign(merged, own);
}

function config() {
  const sections = new Map();
  let current;
  for (const line of readFileSync(profiles, 'utf8').split('\n')) {
    const head = line.match(/^\[(.+)\]\s*$/);
    if (head) sections.set(head[1], (current = {}));
    else if (current && !/^\s*[#;]/.test(line) && line.includes('=')) {
      const at = line.indexOf('=');
      current[line.slice(0, at).trim()] = line.slice(at + 1).trim();
    }
  }
  const all = Object.assign(
    {},
    ...Object.entries(PRESETS).map(([kind, name]) =>
      preset(sections, kind, name),
    ),
  );
  for (const key of Object.keys(all)) {
    if (/^(inherits|compatible_|default_sla_|thumbnails$)/.test(key))
      delete all[key];
  }
  // The STL carries its own supports and raft.
  Object.assign(all, { supports_enable: 0, pad_enable: 0 });
  return all;
}

const settings = config();
mkdirSync(`${out}/layers`, { recursive: true });
writeFileSync(
  `${out}/sl1s.ini`,
  Object.entries(settings)
    .map(([key, value]) => `${key} = ${value}`)
    .join('\n'),
);
execFileSync(
  slicer,
  ['--export-sla', '--load', `${out}/sl1s.ini`, '--output', `${out}/lily.sl1s`, stl], // prettier-ignore
  { stdio: 'inherit' },
);
rmSync(`${out}/layers`, { recursive: true });
mkdirSync(`${out}/layers`);
execFileSync('unzip', ['-q', '-o', `${out}/lily.sl1s`, '-d', `${out}/layers`]);

const sliced = Object.fromEntries(
  readFileSync(`${out}/layers/config.ini`, 'utf8')
    .split('\n')
    .filter((line) => line.includes('='))
    .map((line) => line.split('=').map((part) => part.trim())),
);
const files = readdirSync(`${out}/layers`)
  .filter((name) => name.endsWith('.png'))
  .sort();
const total = files.length;
const layerHeight = Number(sliced.layerHeight);
console.log(
  `${total} layers of ${layerHeight} mm, ${sliced.printTime} s of printing, ${sliced.usedMaterial} ml of resin`,
);

// The pictures are in the screen's portrait frame, with the model's +x pointing up and its +y to the
// right (checked with an L-shaped test solid), and the model's middle on the screen's middle. A quarter
// turn puts x along the rows and y down the columns. Then find the part the print ever touches.
const first = await sharp(`${out}/layers/${files[0]}`).metadata();
const [wide, high] = [first.height / SHRINK, first.width / SHRINK];
const picked = files.filter(
  (_, index) => index % EVERY === 0 || index === total - 1,
);
const pictures = [];
let box = [wide, high, 0, 0];
for (const name of picked) {
  const gray = await sharp(`${out}/layers/${name}`)
    .greyscale()
    .rotate(90)
    .resize(wide, high, { kernel: 'linear' })
    .raw()
    .toBuffer();
  for (let y = 0; y < high; y++)
    for (let x = 0; x < wide; x++)
      if (gray[y * wide + x] > 12) {
        box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x + 1), Math.max(box[3], y + 1)]; // prettier-ignore
      }
  pictures.push(gray);
}
const [left, top] = box;
const [w, h] = [box[2] - box[0], box[3] - box[1]];

// Each layer: for every row, spans of lit pixels as (start, length, values…). Blobs: the middle and
// size of each separate island of resin, where a strand can hang.
const chunks = [];
const layers = [];
let offset = 0;
picked.forEach((name, k) => {
  const gray = pictures[k];
  const bytes = [];
  const lit = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let x = 0;
    const row = [];
    while (x < w) {
      if (gray[(y + top) * wide + x + left] <= 12) {
        x++;
        continue;
      }
      const start = x;
      while (x < w && gray[(y + top) * wide + x + left] > 12) {
        lit[y * w + x] = 1;
        x++;
      }
      row.push(start >> 8, start & 255, (x - start) >> 8, (x - start) & 255);
      // Sixteen levels of grey are plenty for a soft edge, and zip far smaller than 256.
      for (let i = start; i < x; i++)
        row.push((gray[(y + top) * wide + i + left] >> 4) * 17);
    }
    bytes.push(row.length >> 8, row.length & 255, ...row);
  }
  // Islands, by flood fill.
  const blobs = [];
  const seen = new Uint8Array(w * h);
  for (let at = 0; at < w * h; at++) {
    if (!lit[at] || seen[at]) continue;
    const stack = [at];
    seen[at] = 1;
    let sx = 0;
    let sy = 0;
    let count = 0;
    while (stack.length) {
      const p = stack.pop();
      const [x, y] = [p % w, Math.floor(p / w)];
      sx += x;
      sy += y;
      count++;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const [nx, ny] = [x + dx, y + dy];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        if (lit[n] && !seen[n]) {
          seen[n] = 1;
          stack.push(n);
        }
      }
    }
    blobs.push([Math.round(sx / count), Math.round(sy / count), count]);
  }
  blobs.sort((a, b) => b[2] - a[2]);
  const data = Buffer.from(bytes);
  chunks.push(data);
  layers.push({
    layer: Number(name.match(/(\d+)\.png$/)[1]),
    at: offset,
    size: data.length,
    blobs: blobs.slice(0, 24),
  });
  offset += data.length;
});

const pixel = (Number(settings.display_width) / first.height) * SHRINK;
// export.py notes where the middle of the model is in the lily's own frame.
const { centre } = JSON.parse(readFileSync(`${out}/lily.json`, 'utf8'));
const meta = {
  printer: PRESETS.printer,
  resin: PRESETS.sla_material,
  layerHeight,
  total,
  every: EVERY,
  seconds: Number(sliced.printTime),
  millilitres: Number(sliced.usedMaterial),
  exposure: Number(sliced.expTime),
  firstExposure: Number(sliced.expTimeFirst),
  /** The packed pictures: size, millimetres per pixel, and the lily's x and y at their first pixel's corner. */
  width: w,
  height: h,
  pixel: Number(pixel.toFixed(5)),
  origin: [
    Number((centre[0] + (left - wide / 2) * pixel).toFixed(4)),
    Number((centre[1] + (top - high / 2) * pixel).toFixed(4)),
  ],
  layers,
};
mkdirSync('src/assets/lab/print', { recursive: true });
const zipped = gzipSync(Buffer.concat(chunks), { level: 9 });
writeFileSync('src/assets/lab/print/layers.bin', zipped);
writeFileSync('src/assets/lab/print/layers.json', JSON.stringify(meta));
console.log(
  `${picked.length} of ${total} layers packed at ${w} x ${h}: ${Math.round(offset / 1000)} KB, ${Math.round(zipped.length / 1000)} KB zipped`,
);
