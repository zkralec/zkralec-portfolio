import { expect, test, type Page } from '@playwright/test';
import { cropPixels, views } from '../src/lib/hero-views';
import { textOverField } from './clear-field';

// The home page's hero: a complete picture by itself, with motion that arrives after it has
// painted and steps aside whenever it can't or shouldn't run.
const composition = (page: Page) => page.locator('#top .comp');
const poster = (page: Page) => composition(page).locator('img');
const canvas = (page: Page) => composition(page).locator('canvas');
const pause = (page: Page) => composition(page).locator('[data-pause]');
const opacity = (page: Page) =>
  poster(page).evaluate((img) => Number(getComputedStyle(img).opacity));

/** Expects the still picture alone, at full strength, with nothing to pause. */
async function expectStill(page: Page) {
  await expect(poster(page)).toHaveCSS('opacity', '1');
  await expect(canvas(page).and(page.locator(':visible'))).toHaveCount(0);
  await expect(pause(page)).toBeHidden();
}
/** Expects the canvas to be showing. */
async function expectMoving(page: Page) {
  await expect(canvas(page)).toBeVisible();
  await expect(pause(page)).toBeVisible();
}

/** Counts the canvas's frames from here on. */
async function countFrames(page: Page) {
  await page.addInitScript(() => {
    const counted = window as unknown as { frames: number };
    counted.frames = 0;
    const { clear } = WebGL2RenderingContext.prototype;
    WebGL2RenderingContext.prototype.clear = function (mask) {
      counted.frames++;
      clear.call(this, mask);
    };
  });
  const frames = () =>
    page.evaluate(() => (window as unknown as { frames: number }).frames);
  return {
    async expectRunning() {
      const before = await frames();
      await expect.poll(frames).toBeGreaterThan(before + 2);
    },
    async expectStopped() {
      // A frame may already be on its way.
      await page.waitForTimeout(100);
      const before = await frames();
      await page.waitForTimeout(400);
      expect(await frames()).toBe(before);
    },
  };
}

/** Files the motion needs, as they're asked for. */
const motionFiles = /hero-archive\.json|\/_astro\/(player|worker)/;

test('the hero is a sized poster with the headline and links in the HTML', async ({
  page,
}) => {
  await page.goto('/');
  const { width, height } = cropPixels(views.eye.phone);
  const img = poster(page);
  await expect(img).toHaveAttribute('width', String(width));
  await expect(img).toHaveAttribute('height', String(height));
  await expect(img).toHaveAttribute('fetchpriority', 'high');
  await expect(img).toHaveAttribute('loading', 'eager');
  await expect(img).toHaveAttribute('alt', '');
  await expect(page.locator('.comp-poster')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  const types = await composition(page)
    .locator('source')
    .evaluateAll((sources) => sources.map((s) => s.getAttribute('type')));
  expect(types).toEqual(['image/avif', 'image/webp', 'image/avif']);

  await expect(page.locator('h1')).toHaveCount(1);
  for (const [name, href] of [
    ['View selected work', '#work'],
    ['Download resume', '/Zachary-Kralec-Resume.pdf'],
    [/GitHub/, 'https://github.com/zkralec'],
    [/LinkedIn/, /linkedin\.com/],
    ['Contact', '#contact'],
  ] as const)
    await expect(composition(page).getByRole('link', { name })).toHaveAttribute(
      'href',
      href,
    );
});

test('the archive file holds numbers only', async ({ request }) => {
  const { rows } = await (await request.get('/hero-archive.json')).json();
  expect(rows.length).toBeGreaterThan(600);
  expect(rows.flat().every((value: unknown) => typeof value === 'number')).toBe(
    true,
  );
});

test('the motion is fetched only after the poster has painted', async ({
  page,
}) => {
  // Holds the poster back for long enough that anything fetched too early would show.
  let released = 0;
  const early: string[] = [];
  page.on('request', (request) => {
    if (!released && motionFiles.test(request.url())) early.push(request.url());
  });
  await page.route(/eye-(wide|phone)\.[\w-]+\.(avif|webp)/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    released = Date.now();
    await route.continue();
  });
  await page.goto('/', { waitUntil: 'commit' });
  // Dimmed while it waits for the particles, never invisible.
  await poster(page).waitFor();
  expect(await opacity(page)).toBeGreaterThan(0.1);
  await expectMoving(page);
  expect(released).toBeGreaterThan(0);
  expect(early).toEqual([]);

  const { painted, started } = await page.evaluate((source) => {
    const files = new RegExp(source);
    return {
      painted: performance.getEntriesByName('first-contentful-paint')[0]
        .startTime,
      started: performance
        .getEntriesByType('resource')
        .filter(({ name }) => files.test(name))
        .map(({ startTime }) => startTime),
    };
  }, motionFiles.source);
  expect(started.length).toBeGreaterThan(1);
  expect(Math.min(...started)).toBeGreaterThan(painted);
});

test('the particles take over from the poster as they arrive', async ({
  page,
}) => {
  test.slow();
  await page.goto('/');
  await expectMoving(page);
  await expect.poll(() => opacity(page), { timeout: 40_000 }).toBe(0);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('the poster is the whole hero', async ({ page }) => {
    await page.goto('/');
    await expectStill(page);
    await expect(page.locator('#intro-title')).toBeVisible();
  });
});

test('under reduced motion nothing is fetched, and the setting works both ways', async ({
  page,
}) => {
  const fetched: string[] = [];
  page.on('request', (request) => {
    if (motionFiles.test(request.url())) fetched.push(request.url());
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.waitForTimeout(800);
  await expectStill(page);
  expect(fetched).toEqual([]);

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expectMoving(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expectStill(page);
});

test('without WebGL2 the poster stays, at full strength', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto('/');
  await expectStill(page);
});

test('if the motion can’t be fetched, the poster comes back', async ({
  page,
}) => {
  await page.route('**/hero-archive.json', (route) => route.abort());
  await page.goto('/');
  await expectStill(page);
});

/** Lets the page draw only every `interval` milliseconds or so, as a slow or capped device does. */
const slowFrames = (page: Page, interval: number) =>
  page.addInitScript((least) => {
    const next = window.requestAnimationFrame.bind(window);
    let last = 0;
    window.requestAnimationFrame = (callback) =>
      next(function frame(now) {
        if (now - last < least) return void next(frame);
        last = now;
        callback(now);
      });
  }, interval);

test('a device too slow for the motion goes back to the poster', async ({
  page,
}) => {
  await slowFrames(page, 95);
  const frames = await countFrames(page);
  await page.goto('/');
  await expectMoving(page);
  // Three slow seconds in a row, each at fewer pixels than the last.
  await expect(pause(page)).toBeHidden({ timeout: 10_000 });
  await expectStill(page);
  await frames.expectStopped();
});

test('a phone held to 30 frames a second keeps moving', async ({ page }) => {
  await slowFrames(page, 28);
  const frames = await countFrames(page);
  await page.goto('/');
  await expectMoving(page);
  await page.waitForTimeout(5000);
  await expectMoving(page);
  await frames.expectRunning();
});

test('it stops offscreen and in a hidden tab, and goes on after', async ({
  page,
}) => {
  const frames = await countFrames(page);
  await page.goto('/');
  await expectMoving(page);
  await frames.expectRunning();

  await page.locator('#contact').scrollIntoViewIfNeeded();
  await frames.expectStopped();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await frames.expectRunning();

  const setHidden = (hidden: boolean) =>
    page.evaluate((value) => {
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: () => value,
      });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await setHidden(true);
  await frames.expectStopped();
  await setHidden(false);
  await frames.expectRunning();
});

test('a lost WebGL context shows the poster, then the canvas again', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const frames = await countFrames(page);
  await page.goto('/');
  await expectMoving(page);
  const loseContext = await canvas(page).evaluateHandle((element) =>
    (element as HTMLCanvasElement)
      .getContext('webgl2')!
      .getExtension('WEBGL_lose_context')!,
  );

  // Twice: coming back once has to leave it able to come back again.
  for (let i = 0; i < 2; i++) {
    await loseContext.evaluate((extension) => extension.loseContext());
    await expectStill(page);
    await frames.expectStopped();
    await loseContext.evaluate((extension) => extension.restoreContext());
    await expectMoving(page);
    // It picks up from the finished picture instead of dimming what the visitor was looking at.
    expect(await opacity(page)).toBe(0);
    await frames.expectRunning();
  }
  expect(errors).toEqual([]);
});

test('the pause button works from the keyboard and holds still', async ({
  page,
}) => {
  const frames = await countFrames(page);
  await page.goto('/');
  await expectMoving(page);
  await pause(page).focus();
  await page.keyboard.press('Enter');
  await expect(pause(page)).toHaveText('Play motion');
  await frames.expectStopped();
  await page.keyboard.press('Enter');
  await expect(pause(page)).toHaveText('Pause motion');
  await frames.expectRunning();
});

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [600, 900],
  [768, 1024],
  [1024, 768],
  [1280, 720],
  [1440, 900],
  [2560, 1080],
]) {
  test.describe(`at ${width}×${height}`, () => {
    test.use({ viewport: { width, height } });

    test('text sits over clear field only, still and mid-motion', async ({
      page,
    }) => {
      test.slow();
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/');
      await page.evaluate(() => document.fonts.ready);
      expect(await textOverField(composition(page)), 'still').toEqual([]);

      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.goto('/');
      await expectMoving(page);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(4000);
      await pause(page).click();
      expect(await textOverField(composition(page)), 'moving').toEqual([]);
    });
  });
}

test('from a tablet up, the hero and its caption fit the first screen', async ({
  page,
}) => {
  for (const [width, height] of [
    [768, 1024],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    const bottom = await composition(page).evaluate(
      (element) => element.getBoundingClientRect().bottom,
    );
    expect(Math.abs(bottom - height), `${width}×${height}`).toBeLessThan(1);
  }
});
