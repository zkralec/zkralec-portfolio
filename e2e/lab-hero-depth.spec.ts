import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';
import { hexToRgb, readTokens } from '../src/lib/color';
import { versions, type VersionName } from '../src/lib/hero-depth';

// /lab/hero-depth: three versions that answer to the scroll. All of them start as the poster, keep
// off the text and leave scrolling to the browser.
const path = '/lab/hero-depth/';
const names = Object.keys(versions) as VersionName[];
const composition = (page: Page) => page.locator('#top .comp');
const poster = (page: Page) => composition(page).locator('img');
const canvas = (page: Page) => composition(page).locator('canvas');
const pause = (page: Page) => composition(page).locator('[data-pause]');

async function expectStill(page: Page) {
  await expect(poster(page)).toHaveCSS('opacity', '1');
  await expect(canvas(page).and(page.locator(':visible'))).toHaveCount(0);
  await expect(pause(page)).toBeHidden();
  await expect(page.locator('[data-controls]')).toHaveAttribute('inert');
}

/** Opens a version with its load-in done: after a lost context it starts from the finished picture. */
async function openFinished(page: Page, name: VersionName) {
  await page.goto(`${path}?version=${name}`);
  await page.evaluate(() => document.fonts.ready);
  await expect(canvas(page)).toBeVisible();
  const context = await canvas(page).evaluateHandle((element) =>
    (element as HTMLCanvasElement)
      .getContext('webgl2')!
      .getExtension('WEBGL_lose_context')!,
  );
  await context.evaluate((extension) => extension.loseContext());
  await expect(poster(page)).toHaveCSS('opacity', '1');
  await context.evaluate((extension) => extension.restoreContext());
  await expect(canvas(page)).toBeVisible();
}

/** Scrolls until this share of the hero is out of view, and lets the scene catch up. */
async function scrollTo(page: Page, share: number) {
  await page.evaluate((part) => {
    const hero = document.querySelector('.comp-poster')!;
    const end = hero.getBoundingClientRect().bottom + window.scrollY;
    window.scrollTo({ top: end * part, behavior: 'instant' });
  }, share);
  await page.waitForTimeout(700);
}

test('the study stays out of search, the sitemap and the home page', async ({
  page,
  request,
}) => {
  expect(await (await request.get('/sitemap.xml')).text()).not.toContain(
    '/lab',
  );
  expect(await (await request.get('/')).text()).not.toContain('/lab');
  await page.goto(path);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    'content',
    'noindex',
  );
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('the poster is the whole hero', async ({ page }) => {
    await page.goto(path);
    await expectStill(page);
    await expect(poster(page)).toHaveAttribute('fetchpriority', 'high');
  });
});

test('under reduced motion nothing is fetched, and turning it on stops everything', async ({
  page,
}) => {
  const fetched: string[] = [];
  page.on('request', (request) => {
    if (/hero-archive\.json|\/_astro\/worker/.test(request.url()))
      fetched.push(request.url());
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await expectStill(page);
  expect(fetched).toEqual([]);
  await scrollTo(page, 0.4);
  await expectStill(page);

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(canvas(page)).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expectStill(page);
});

test('without WebGL2 the poster stays', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto(path);
  await expectStill(page);
});

test('the bar switches versions, and the address keeps the choice', async ({
  page,
}) => {
  await page.goto(`${path}?version=tilt`);
  await expect(canvas(page)).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Tilt' })).toBeChecked();
  await page.getByRole('radio', { name: 'Tilt' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Unroll' })).toBeChecked();
  await expect(page).toHaveURL(/version=unroll/);
});

test('no version adds scroll length, moves the page or holds anything in place', async ({
  page,
  browser,
}) => {
  const still = await browser.newContext({ javaScriptEnabled: false });
  const plain = await still.newPage();
  await plain.goto(path);
  const length = (await plain.locator('html').boundingBox())!.height;
  await still.close();

  await page.addInitScript(() => {
    const moves: string[] = [];
    Object.assign(window, { moves });
    for (const name of ['scrollTo', 'scrollBy', 'scroll'] as const) {
      const native = window[name].bind(window) as (...args: unknown[]) => void;
      Object.assign(window, {
        [name]: (...args: unknown[]) => {
          moves.push(name);
          native(...args);
        },
      });
    }
  });
  for (const name of names) {
    await page.goto(`${path}?version=${name}`);
    await expect(canvas(page)).toBeVisible();
    await page.mouse.move(640, 400);
    await page.mouse.wheel(0, 300);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(300);
    await page.waitForTimeout(300);
    const after = await page.evaluate(() => ({
      y: window.scrollY,
      length: document.documentElement.getBoundingClientRect().height,
      moves: (window as unknown as { moves: string[] }).moves,
      placed: getComputedStyle(document.querySelector('#top canvas')!).position,
    }));
    expect(after, name).toEqual({
      y: 300,
      length,
      moves: [],
      placed: 'absolute',
    });
  }
});

/** The next frame drawn, as text. The canvas is empty between frames, so it's read within one. */
const canvasPixels = (page: Page) =>
  page.evaluate(() => {
    const element = document.querySelector<HTMLCanvasElement>('#top canvas')!;
    const { clear } = WebGL2RenderingContext.prototype;
    return new Promise<string>((resolve) => {
      WebGL2RenderingContext.prototype.clear = function (mask) {
        clear.call(this, mask);
        WebGL2RenderingContext.prototype.clear = clear;
        queueMicrotask(() => resolve(element.toDataURL()));
      };
      // A paused scene draws again only when something asks for it.
      document.dispatchEvent(new Event('scroll'));
    });
  });

for (const name of names)
  test(`${name}: pausing stops what moves by itself, and it still answers to the scroll`, async ({
    page,
  }) => {
    await openFinished(page, name);
    const shot = () => page.screenshot();
    // The currents need a moment to get going.
    await page.waitForTimeout(3000);
    const moving = await shot();
    await page.waitForTimeout(500);
    expect((await shot()).equals(moving)).toBe(false);

    // By keyboard, so no pointer stirs the field.
    await pause(page).press('Enter');
    await expect(pause(page)).toHaveText('Play motion');
    await page.waitForTimeout(700);
    const paused = await shot();
    await page.waitForTimeout(700);
    expect((await shot()).equals(paused)).toBe(true);

    await scrollTo(page, 0.2);
    const before = await canvasPixels(page);
    await scrollTo(page, 0.35);
    expect(await canvasPixels(page)).not.toBe(before);
    const scrolled = await shot();
    await page.waitForTimeout(700);
    expect((await shot()).equals(scrolled)).toBe(true);
  });

/** Mean difference per channel between two pictures of the same size, 0 to 255. */
async function difference(a: Buffer, b: Buffer) {
  const [one, two] = await Promise.all(
    [a, b].map((image) =>
      // Blurred: the poster is compressed and scaled, so single specks differ.
      sharp(image).removeAlpha().blur(3).raw().toBuffer(),
    ),
  );
  let sum = 0;
  for (let i = 0; i < one.length; i++) sum += Math.abs(one[i] - two[i]);
  return sum / one.length;
}

for (const [width, height] of [
  [390, 844],
  [1440, 900],
])
  test(`at the top every version is the poster at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    const still = await page.screenshot();
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    for (const name of names) {
      await openFinished(page, name);
      // Without focusing it, which would scroll it into view on a phone.
      await pause(page).dispatchEvent('click');
      await page.waitForTimeout(700);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      const moving = await page.screenshot();
      expect(await difference(still, moving), name).toBeLessThan(2);
    }
  });

const background = hexToRgb(
  readTokens(readFileSync('src/styles/tokens.css', 'utf8'))['--color-canvas'],
);

/** Text in view with anything but clear canvas behind it, as the page stands now. */
async function textOverField(page: Page) {
  const boxes = await page.evaluate(() => {
    const comp = document.querySelector<HTMLElement>('#top .comp')!;
    const header = document.querySelector('.site-header')!;
    const top =
      getComputedStyle(header).position === 'sticky'
        ? header.getBoundingClientRect().bottom
        : 0;
    const found = [
      ...comp.querySelectorAll(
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
          left: Math.max(0, rect.left - 3),
          top: Math.max(top + 1, rect.top - 3),
          right: Math.min(innerWidth, rect.right + 3),
          bottom: Math.min(innerHeight, rect.bottom + 3),
        }))
        .filter((box) => box.bottom > box.top && box.right > box.left);
    });
    comp.querySelector<HTMLElement>('.comp-text')!.style.visibility = 'hidden';
    return found;
  });
  const { data, info } = await sharp(await page.screenshot())
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  await page.evaluate(() =>
    document
      .querySelector<HTMLElement>('#top .comp-text')!
      .style.removeProperty('visibility'),
  );
  return boxes.flatMap((box) => {
    let lit = 0;
    for (let y = Math.floor(box.top); y < Math.floor(box.bottom); y++)
      for (let x = Math.floor(box.left); x < Math.floor(box.right); x++) {
        const k = (y * info.width + x) * 3;
        if (background.some((value, c) => Math.abs(data[k + c] - value) > 8))
          lit++;
      }
    return lit ? [`“${box.text}”: ${lit} px`] : [];
  });
}

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [768, 1024],
  [1024, 768],
  [1440, 900],
  [2560, 1080],
])
  for (const name of names)
    test(`${name}: nothing crosses the text while scrolling at ${width}×${height}`, async ({
      page,
    }) => {
      test.slow();
      await page.setViewportSize({ width, height });
      await openFinished(page, name);
      const shares = [0, 0.08, 0.16, 0.24, 0.32, 0.4, 0.48, 0.56, 0.7, 0.85];
      for (const share of shares) {
        await scrollTo(page, share);
        // The pointer pushes and, in Tilt, turns: try it from two corners.
        if (share === 0 || share === 0.24)
          for (const [x, y] of [
            [0.2, 0.35],
            [0.8, 0.8],
          ]) {
            await page.mouse.move(width * x, height * y, { steps: 4 });
            await page.waitForTimeout(700);
            expect(await textOverField(page), `${share} ${x}`).toEqual([]);
          }
        expect(await textOverField(page), String(share)).toEqual([]);
      }
    });
