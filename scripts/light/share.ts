// Makes what stands for the site elsewhere: the picture that shows where a link to it is shared, and the icons.
// Make them again when the name, the sentence under it or the lily look different, or the icon does:
//
//   npm run dev
//   npm run share                            or with another address: npm run share -- http://localhost:4420
//
// The picture is a real one of the home page, so it needs a graphics card. The icons all come from
// public/images/favicon.svg. All of it is in git: no build makes them.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import sharp from 'sharp';

const address = process.argv[2] ?? 'http://localhost:4321';
const out = path.resolve(import.meta.dirname, '../../public');
const at = (file: string) => path.join(out, file);

// ------------------------------------------------------------------------------------------- The picture
const [WIDTH, HEIGHT] = [1200, 630];
/** The page is this much smaller than the picture, so the light's rows still show when that's small. */
const ZOOM = 1.6;
/**
 * The name and the sentence on the left, the lily on the right, and everything else far below. The lily's piece
 * starts so low that the light stays with the name, at the end of the sentence.
 */
const LAYOUT = `
  .menu, .pause { display: none }
  html { scrollbar-gutter: auto }
  .light { height: 100vh }
  .piece, .piece-artata .words { position: absolute; top: 500vh }
  .piece.piece-name, .piece.piece-artata { bottom: 0; min-height: 0; padding: 0 }
  .piece.piece-name { top: 0; left: 5.5vw }
  .piece.piece-artata { top: 70vh; left: 53vw; right: 2.5vw }
  .piece-name h1 { font-size: 16.4vw; line-height: 0.86 }
  .piece-name h1 span { display: block }
  .piece-name .line { max-width: none; margin-top: 4vw; font-size: 2.7vw; white-space: nowrap }
  .piece-artata .lily { position: absolute; inset: -68vh 0 2vh; margin: 0 }
`;
const browser = await chromium.launch({
  args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({
  viewport: { width: WIDTH / ZOOM, height: Math.round(HEIGHT / ZOOM) },
  deviceScaleFactor: 2 * ZOOM,
  // Everything is there at once, and holds still.
  reducedMotion: 'reduce',
});
await page.route(`${address}/`, async (route) => {
  const response = await route.fetch();
  const body = (await response.text()).replace(
    '</body>',
    `<style>${LAYOUT}</style></body>`,
  );
  await route.fulfill({ response, body });
});
await page.goto(`${address}/`, { waitUntil: 'networkidle' });
await page.locator('html[data-light="on"]').waitFor({ timeout: 10_000 });
await page.waitForTimeout(800);
const picture = await sharp(await page.screenshot())
  .resize(WIDTH, HEIGHT)
  .removeAlpha()
  .png({ compressionLevel: 9, palette: true, quality: 90, effort: 10 })
  .toFile(at('images/social-preview.png'));
await browser.close();
console.log(`social-preview.png: ${Math.round(picture.size / 1024)} KB`);

// --------------------------------------------------------------------------------------------- The icons
const icon = readFileSync(at('images/favicon.svg'), 'utf8');
const draw = (svg: string, size: number) =>
  sharp(Buffer.from(svg), { density: (72 * size) / 32 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toBuffer();
/** A home screen cuts an icon to its own shape. So it's square, with room around the letter. */
const whole = icon
  .replace(' rx="6"', '')
  .replace(/(<rect [^>]*>)([\s\S]*)(<\/svg>)/, (_, back, letter, end) =>
    [
      back,
      '<g transform="translate(16 16) scale(0.72) translate(-16 -16)">',
      letter,
      '</g>',
      end,
    ].join(''),
  );
for (const [file, size] of [
  ['images/logo.png', 512],
  ['logo512.png', 512],
  ['logo192.png', 192],
] as const)
  writeFileSync(at(file), await draw(whole, size));

/** An .ico is a list of pictures: a header, where each of them is, and then the pictures. */
const sizes = [16, 32, 48];
const images = await Promise.all(sizes.map((size) => draw(icon, size)));
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let start = header.length;
for (const [i, image] of images.entries()) {
  const entry = 6 + 16 * i;
  header.writeUInt8(sizes[i], entry);
  header.writeUInt8(sizes[i], entry + 1);
  header.writeUInt16LE(1, entry + 4);
  header.writeUInt16LE(32, entry + 6);
  header.writeUInt32LE(image.length, entry + 8);
  header.writeUInt32LE(start, entry + 12);
  start += image.length;
}
writeFileSync(at('favicon.ico'), Buffer.concat([header, ...images]));
console.log('favicon.ico, logo192.png, logo512.png and images/logo.png');
