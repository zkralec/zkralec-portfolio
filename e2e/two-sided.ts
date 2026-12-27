import { expect, type Page } from '@playwright/test';
import sharp from 'sharp';
import { hexToRgb, rgbToHex, type Rgb } from '../src/lib/color';

// What the tests of /lab/two-sided share: opening it, waiting until it rests, hands, and the colors on
// the screen.
export const path = '/lab/two-sided/';
export const slabs = ['top', 'ticket-triage', 'contact'] as const;
export type Slab = (typeof slabs)[number];
export type Side = 'front' | 'back';
export const wide = { width: 1440, height: 900 };
export const phone = { width: 390, height: 844 };

export const html = (page: Page) => page.locator('html');
export const tab = (page: Page, slab: Slab = 'top') =>
  page.locator(`#${slab} [data-turn]`);
export const face = (page: Page, side: Side, slab: Slab = 'top') =>
  page.locator(`#${slab} [data-face=${side}]`);

/** Everything the page warns about, from here on. */
export function complaints(page: Page) {
  const list: string[] = [];
  page.on('pageerror', ({ message }) => list.push(message));
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type()))
      list.push(message.text());
  });
  return list;
}

type Watched = { asked: number };
/** Notes when the page asks for frames, so that rest() can tell. Before goto(). */
export const watchFrames = (page: Page) =>
  page.addInitScript(() => {
    const watched = window as unknown as Watched;
    watched.asked = 0;
    const next = window.requestAnimationFrame;
    window.requestAnimationFrame = (callback) => {
      watched.asked = performance.now();
      return next.call(window, callback);
    };
  });
/** Until nothing on the page moves any more, for a quarter of a second from now on. */
export async function rest(page: Page) {
  await page.evaluate(() => {
    (window as unknown as Watched).asked = performance.now();
  });
  await page.waitForFunction(
    () => performance.now() - (window as unknown as Watched).asked > 250,
    null,
    { polling: 50 },
  );
}

export const drawn = (page: Page) =>
  expect(html(page)).toHaveAttribute('data-canvas', '', { timeout: 15_000 });

/** Opens the page, waits for its scene, and until the slab has shown that it can turn. */
export async function open(page: Page, address = path) {
  await watchFrames(page);
  await page.goto(address);
  await drawn(page);
  await page.waitForTimeout(900);
  await rest(page);
}

/** Scrolls to where a slab has been held for this share of its time, and waits for its machine. */
export async function scrollTo(page: Page, slab: Slab, share: number) {
  await page.evaluate(
    ([id, share]) => {
      const track = document.getElementById(id)!;
      const peek = track.querySelector('.peek')!;
      const stage = track.querySelector('.stage')!;
      const hold = peek.clientHeight - stage.clientHeight;
      const from =
        track.getBoundingClientRect().bottom +
        window.scrollY -
        peek.clientHeight -
        parseFloat(getComputedStyle(stage).top);
      window.scrollTo({ top: from + hold * share, behavior: 'instant' });
    },
    [slab, share] as const,
  );
  await rest(page);
}

type Point = [x: number, y: number];
/** Where a slab's sides are on the screen. */
export async function edges(page: Page, slab: Slab = 'top') {
  const box = (await page.locator(`#${slab} .stage`).boundingBox())!;
  return {
    left: box.x,
    right: box.x + box.width,
    top: box.y,
    bottom: box.y + box.height,
  };
}

/** Drags with the mouse, and waits for what comes of it. */
export async function drag(
  page: Page,
  [x, y]: Point,
  [toX, toY]: Point,
  { steps = 12, pause = 12 } = {},
) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(
      x + ((toX - x) * i) / steps,
      y + ((toY - y) * i) / steps,
    );
    await page.waitForTimeout(pause);
  }
  await page.mouse.up();
  await rest(page);
}

/** The same with a finger, through the browser's own input. */
export async function swipe(
  page: Page,
  [x, y]: Point,
  [toX, toY]: Point,
  { steps = 10, pause = 10 } = {},
) {
  const cdp = await page.context().newCDPSession(page);
  const send = (
    type: 'touchStart' | 'touchMove' | 'touchEnd',
    ...touchPoints: { x: number; y: number }[]
  ) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await send('touchStart', { x, y });
  for (let i = 1; i <= steps; i++) {
    await send('touchMove', {
      x: x + ((toX - x) * i) / steps,
      y: y + ((toY - y) * i) / steps,
    });
    await page.waitForTimeout(pause);
  }
  await send('touchEnd');
  await rest(page);
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** The color that most of a box has on the screen: under words, the one they stand on. */
export async function ground(page: Page, clip: Box) {
  const { data } = await sharp(await page.screenshot({ clip }))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const middle = [0, 1, 2].map((channel) => {
    const values = data.filter((_, i) => i % 3 === channel).sort();
    return values[values.length >> 1];
  });
  return rgbToHex(middle as Rgb);
}

/** The most that one of a color's channels is off, out of 255. */
export const off = (color: string, from: string) => {
  const other = hexToRgb(from);
  return Math.max(...hexToRgb(color).map((c, i) => Math.abs(c - other[i])));
};
