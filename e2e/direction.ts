// What the tests of /lab/direction share: where things are on a page, and how the ribbon runs through it
// there, worked out by the functions the page itself uses.
import { readFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import sharp from 'sharp';
import { toRows, type ArchiveDataset } from '../src/lib/archive.ts';
import { archiveForm, styleFromTokens } from '../src/lib/archive-form.ts';
import { readTokens } from '../src/lib/color.ts';
import {
  buildPath,
  sharpestBend,
  type Path,
  type Seen,
  type Vec,
} from '../src/lib/direction-path.ts';
import {
  ringsOf,
  scenes,
  type Camera,
  type DirectionName,
  type Layout,
  type Scene,
} from '../src/lib/direction-scenes.ts';

const read = (file: string) => readFileSync(file, 'utf8');
export const threads = archiveForm(
  toRows(JSON.parse(read('src/data/commits.json')) as ArchiveDataset),
  styleFromTokens(readTokens(read('src/styles/tokens.css'))),
).rings;

/** As measureLayout() in src/scripts/direction/measure.ts reads it. */
export const layoutOf = (page: Page): Promise<Layout> =>
  page.evaluate(() => {
    const stage = document.querySelector<HTMLElement>('[data-direction]')!;
    const places = [...stage.querySelectorAll<HTMLElement>('[data-place]')].map(
      (element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        const box = { x: left + scrollX, y: top + scrollY, width, height };
        return [element.dataset.place!, box];
      },
    );
    return {
      width: stage.clientWidth,
      view: innerHeight,
      height: stage.offsetHeight,
      places: Object.fromEntries(places),
    };
  });

/** Where a camera shows a place in the scene. */
function through({ turn, at, lens, center }: Camera, place: Vec) {
  const d = place.map((v, k) => v - at[k]);
  const [x, y, z] = [0, 1, 2].map(
    (row) => turn[row] * d[0] + turn[3 + row] * d[1] + turn[6 + row] * d[2],
  );
  const scale = lens / Math.max(1, -z);
  return [center[0] + x * scale, center[1] + y * scale] as [number, number];
}

export interface Run {
  scene: Scene;
  path: Path;
  /** Each thread's place across the band, -1 to 1. */
  places: number[];
}
export function runOf(direction: DirectionName, layout: Layout): Run {
  const scene = scenes[direction](layout);
  const places = scene.eye
    ? ringsOf(scene.eye, threads).map(([, , across]) => across)
    : threads.map((_, i) => (2 * i) / (threads.length - 1) - 1);
  return { scene, path: buildPath(scene.plan), places };
}

/** How far off the screen a thread still counts, in pixels: its glow reaches onto it. */
const EDGE = 40;
/** The sharpest bend of any thread, as it is on the screen with that place halfway up. */
export function sharpestOf({ scene, path, places }: Run, layout: Layout) {
  const { eye, leaving, lift } = scene;
  const rings =
    eye && leaving
      ? ringsOf(eye, threads).map(([radius]) => ({
          eye,
          radius,
          ...leaving(radius),
        }))
      : [];
  const cameras = new Map<number, Camera>();
  const seen: Seen = (at, s) => {
    const sample = Math.min(path.count - 1, Math.round(s / path.step));
    let camera = cameras.get(sample);
    if (!camera) {
      const most = Math.max(0, layout.height - layout.view);
      const scroll = path.page[sample] - layout.view / 2;
      camera = scene.camera(Math.min(most, Math.max(0, scroll)));
      cameras.set(sample, camera);
    }
    const [x, y] = through(camera, lift ? lift(at) : at);
    const sight =
      x > -EDGE &&
      x < layout.width + EDGE &&
      y > -EDGE &&
      y < layout.view + EDGE;
    return sight ? [x, y] : [NaN, NaN];
  };
  return sharpestBend(path, places, seen, undefined, undefined, rings);
}

const linear = (byte: number) =>
  byte <= 10.31 ? byte / 3294.6 : ((byte / 255 + 0.055) / 1.055) ** 2.4;
const luminance = ([r, g, b]: Iterable<number>) =>
  0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
/** What the page looks like now, three bytes a pixel. */
const pictureOf = async (page: Page) =>
  sharp(await page.screenshot())
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

/**
 * The text on the screen that doesn't stand out enough from what is behind it, with its contrast. Light
 * moves behind it, so this looks at the picture and not at two colors: of all pixels behind a line of
 * text it takes the brightest but for 2 in 100, which are single sparks. Colossal's letters are lit
 * themselves, by light in front of them, so clearEdges looks at those.
 */
export async function hardToRead(page: Page): Promise<string[]> {
  const lines = await page.evaluate(() => {
    const found: {
      text: string;
      color: number[];
      least: number;
      box: number[];
    }[] = [];
    const walker = document.createTreeWalker(
      document.querySelector('[data-direction]')!,
      NodeFilter.SHOW_TEXT,
    );
    const range = document.createRange();
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const element = node.parentElement!;
      const text = node.textContent!.trim();
      if (!text || element.closest('script, style, .sr-only, [data-letters]'))
        continue;
      if (
        !element.checkVisibility({
          contentVisibilityAuto: true,
          visibilityProperty: true,
          opacityProperty: true,
        })
      )
        continue;
      const style = getComputedStyle(element);
      const size = parseFloat(style.fontSize);
      if (size > 90 && element.closest('.word')) continue;
      const large = size >= 24 || (size >= 18.66 && +style.fontWeight >= 700);
      range.selectNodeContents(node);
      for (const { left, top, width, height } of range.getClientRects()) {
        if (top + height <= 0 || top >= innerHeight || width < 2) continue;
        // What passes under the controls is covered by them.
        const over = document.elementFromPoint(
          left + width / 2,
          top + height / 2,
        );
        if (over && !over.contains(node) && over.closest('.controls')) continue;
        found.push({
          text: text.slice(0, 40),
          color: style.color.match(/[\d.]+/g)!.map(Number),
          least: large ? 3 : 4.5,
          box: [left, top, left + width, top + height],
        });
      }
    }
    // Everything but the words, for the picture.
    const words = document.createElement('style');
    words.id = 'no-words';
    words.textContent = `[data-direction] :not([data-letters], [data-letters] *) {
      color: transparent !important; text-decoration-color: transparent !important;
      transition: none !important }`;
    document.head.append(words);
    return found;
  });
  await page.waitForTimeout(50);
  const { data, info } = await pictureOf(page);
  const scale = info.width / page.viewportSize()!.width;
  await page.evaluate(() => document.querySelector('#no-words')!.remove());
  return lines.flatMap(({ text, color, least, box }) => {
    const [left, top, right, bottom] = box.map((v) => Math.round(v * scale));
    const behind: number[] = [];
    for (let y = Math.max(0, top); y < Math.min(info.height, bottom); y++)
      for (let x = Math.max(0, left); x < Math.min(info.width, right); x++) {
        const i = (y * info.width + x) * 3;
        behind.push(luminance(data.subarray(i, i + 3)));
      }
    if (!behind.length) return [];
    behind.sort((a, b) => a - b);
    const brightest = behind[Math.floor(0.98 * (behind.length - 1))];
    const contrast = (luminance(color) + 0.05) / (brightest + 0.05);
    return contrast < least ? [`${text}: ${contrast.toFixed(1)}`] : [];
  });
}

/**
 * How much of the outline of a heading's letters stands out by 3:1 from what is right beside it, 0 to 1:
 * the 6 px inside an edge against the 6 px outside, in squares of 20 px. For letters that are part of the
 * scene, where the same light falls on them and on what is behind them.
 */
export async function clearEdges(
  page: Page,
  heading: Locator,
): Promise<number> {
  const seen = await pictureOf(page);
  await heading.evaluate((element) => {
    element.setAttribute('data-alone', '');
    const alone = document.createElement('style');
    alone.id = 'alone';
    alone.textContent = `* { transition: none !important }
      html, body { background: #000 !important }
      body * { visibility: hidden !important }
      [data-alone], [data-alone] * { visibility: visible !important; color: #fff !important }`;
    document.head.append(alone);
  });
  await page.waitForTimeout(50);
  const letters = await pictureOf(page);
  await heading.evaluate((element) => {
    element.removeAttribute('data-alone');
    document.querySelector('#alone')!.remove();
  });

  const { width, height } = letters.info;
  const how = (x: number, y: number) =>
    x < 0 || y < 0 || x >= width || y >= height
      ? -1
      : letters.data[(y * width + x) * 3];
  const isLetter = (value: number) => value > 200;
  const isGround = (value: number) => value >= 0 && value < 24;
  const nextTo = (x: number, y: number, is: (value: number) => boolean) => {
    for (let d = 1; d <= 6; d++)
      if (
        is(how(x + d, y)) ||
        is(how(x - d, y)) ||
        is(how(x, y + d)) ||
        is(how(x, y - d))
      )
        return true;
    return false;
  };
  const mean = (list: number[]) =>
    list.reduce((sum, value) => sum + value, 0) / list.length;
  let [edges, clear] = [0, 0];
  for (let top = 0; top < height; top += 20)
    for (let left = 0; left < width; left += 20) {
      const [inside, outside]: number[][] = [[], []];
      for (let y = top; y < Math.min(height, top + 20); y++)
        for (let x = left; x < Math.min(width, left + 20); x++) {
          const i = (y * width + x) * 3;
          const light = () => luminance(seen.data.subarray(i, i + 3));
          const here = how(x, y);
          if (isLetter(here) && nextTo(x, y, isGround)) inside.push(light());
          if (isGround(here) && nextTo(x, y, isLetter)) outside.push(light());
        }
      if (inside.length < 12 || outside.length < 12) continue;
      edges++;
      if ((mean(inside) + 0.05) / (mean(outside) + 0.05) >= 3) clear++;
    }
  return clear / edges;
}
