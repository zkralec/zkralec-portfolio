import { readFileSync } from 'node:fs';
import type { Locator } from '@playwright/test';
import sharp from 'sharp';
import { hexToRgb, readTokens } from '../src/lib/color';

const canvas = hexToRgb(
  readTokens(readFileSync('src/styles/tokens.css', 'utf8'))['--color-canvas'],
);

/** Lines of text (and the button) in `composition` with anything but clear canvas behind them. */
export async function textOverField(composition: Locator) {
  const boxes = await composition.evaluate(async (element) => {
    const img = element.querySelector('img')!;
    img.loading = 'eager';
    await img.decode();
    const origin = element.getBoundingClientRect();
    const boxes = [
      ...element.querySelectorAll(
        '.comp-title, .comp-lead, .button, .comp-links a, .comp-caption, [data-pause]',
      ),
    ].flatMap((text) => {
      const range = document.createRange();
      range.selectNodeContents(text);
      const rects = text.matches('.button')
        ? [text.getBoundingClientRect()]
        : [...range.getClientRects()];
      return rects
        .filter((rect) => rect.width > 1 && rect.height > 1)
        .map((rect) => ({
          text: text.textContent!.trim().replace(/\s+/g, ' ').slice(0, 30),
          x: rect.x - origin.x,
          y: rect.y - origin.y,
          width: rect.width,
          height: rect.height,
        }));
    });
    // Only the picture stays; the skip link waits above the page and would get in the shot.
    element.querySelector<HTMLElement>('.comp-text')!.style.visibility =
      'hidden';
    document.querySelector<HTMLElement>('.skip-link')!.hidden = true;
    document.querySelector<HTMLElement>('.skip-link')!.style.display = 'none';
    return boxes;
  });
  const { data, info } = await sharp(await composition.screenshot())
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const margin = 4;
  return boxes.flatMap((box) => {
    let lit = 0;
    const right = Math.min(info.width, box.x + box.width + margin);
    const bottom = Math.min(info.height, box.y + box.height + margin);
    for (let y = Math.max(0, Math.floor(box.y - margin)); y < bottom; y++)
      for (let x = Math.max(0, Math.floor(box.x - margin)); x < right; x++) {
        const k = (y * info.width + x) * 3;
        // 8 levels of slack for the image's compression.
        if (canvas.some((channel, c) => Math.abs(data[k + c] - channel) > 8))
          lit++;
      }
    return lit ? [`“${box.text}”: ${lit} px`] : [];
  });
}
