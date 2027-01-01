// What the tests of the pages share: the home page, and the projects' own.
import { expect, type Locator, type Page } from '@playwright/test';
import sharp from 'sharp';
import { patience } from './machine';

export const home = '/';

/** The two screens that everything is tried on. */
export const wide = { viewport: { width: 1440, height: 900 } };
export const phone = {
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
};

/**
 * A piece of a page. Its `data-state` says how far the light is with it: "building", "built", or nothing at
 * first. What's drawn in it can't be asked, so it says what it's up to in `data-does`.
 */
export const piece = (page: Page, name: string) =>
  page.locator(`[data-piece='${name}']`);
export const menu = (page: Page) =>
  page.getByRole('navigation', { name: 'Primary' });

/** Opens a page, once the light has taken over from the HTML. */
export async function open(page: Page, path = home) {
  await page.goto(path);
  await expect(page.locator('html')).toHaveAttribute('data-light', 'on');
}
export const scrolled = (page: Page) => page.evaluate(() => scrollY);
/**
 * Waits for this long by the page's own clock, in ms. A frame that's late counts as 50 ms at most, there (director.ts)
 * and here, so a slow computer sees the same.
 */
export const pass = (page: Page, ms: number) =>
  page.evaluate(
    (ms) =>
      new Promise<void>((done) => {
        let last = performance.now();
        requestAnimationFrame(function tick(now) {
          ms -= Math.min(50, Math.max(0, now - last));
          last = now;
          if (ms > 0) requestAnimationFrame(tick);
          else done();
        });
      }),
    ms,
  );
/** Puts a spot in the page at the top of the screen, at once. The light knows a frame later, so it waits for that. */
export const jump = (page: Page, to: number) =>
  page.evaluate(
    (top) =>
      new Promise<void>((there) => {
        scrollTo({ top, behavior: 'instant' });
        requestAnimationFrame(() => requestAnimationFrame(() => there()));
      }),
    to,
  );

type Spot = { x: number; y: number };
/**
 * Fingers that go down on the screen, move, hold still and lift. The browser makes the scroll or the zoom of them
 * itself, and a listener that cancels them would stop it. Its own commands for a whole swipe or pinch do nothing on
 * Linux.
 */
async function fingers(page: Page, at: (share: number) => Spot[]) {
  const cdp = await page.context().newCDPSession(page);
  const touch = (
    type: 'touchStart' | 'touchMove' | 'touchEnd',
    spots: Spot[] = [],
  ) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: spots.map((spot, id) => ({ ...spot, id })),
    });
  await touch('touchStart', at(0));
  for (let i = 1; i <= 12; i++) {
    await page.waitForTimeout(12);
    await touch('touchMove', at(i / 12));
  }
  await page.waitForTimeout(100);
  await touch('touchEnd');
  await cdp.detach();
}
/** A finger goes up the screen, which scrolls the page down. */
export const swipeUp = (page: Page, { x, y }: Spot, by: number) =>
  fingers(page, (share) => [{ x, y: y - by * share }]);
/** Two fingers move apart, and the page should be zoomed in. */
export async function expectZoom(page: Page, { x, y }: Spot) {
  await fingers(page, (share) =>
    [-1, 1].map((side) => ({ x, y: y + side * (40 + 60 * share) })),
  );
  await expect
    .poll(() => page.evaluate(() => visualViewport!.scale))
    .toBeGreaterThan(1.7);
}

export const topOf = (section: Locator) =>
  section.evaluate((element) => element.getBoundingClientRect().top + scrollY);
/** The same for a piece. A font that's still to come could move it, so it waits for those. */
export async function jumpTo(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  await piece(page, name).evaluate(
    (section) =>
      new Promise<void>((there) => {
        const top = section.getBoundingClientRect().top + scrollY;
        scrollTo({ top, behavior: 'instant' });
        requestAnimationFrame(() => requestAnimationFrame(() => there()));
      }),
  );
}
export const expectBuilt = (page: Page, name: string) =>
  expect(piece(page, name)).toHaveAttribute('data-state', 'built', {
    timeout: 10_000 * patience,
  });

/** Screens that not every piece fits on: small phones, tablets, phones held sideways, and a laptop at 200%. */
const tight = [
  [360, 640],
  [390, 844],
  [768, 1024],
  [1024, 768],
  [844, 390],
  [734, 343],
  [720, 450],
];
/** Expects the title of a page not to run into its menu on any of those, nor off the screen. */
export async function expectTitleClear(page: Page, path: string) {
  await page.goto(path);
  for (const [width, height] of tight) {
    await page.setViewportSize({ width, height });
    const [title, links] = await page.evaluate(() =>
      ['h1', 'nav ul'].map((selector) => {
        const range = document.createRange();
        range.selectNodeContents(document.querySelector(selector)!);
        const { left, right, top, bottom } = range.getBoundingClientRect();
        return { left, right, top, bottom };
      }),
    );
    const size = `${width} x ${height}`;
    expect(title.top, size).toBeGreaterThanOrEqual(links.bottom);
    expect(title.bottom, size).toBeLessThanOrEqual(height);
    expect(title.left, size).toBeGreaterThanOrEqual(0);
    expect(title.right, size).toBeLessThanOrEqual(width);
  }
}
/** What has the focus, and whether all of it is on the screen. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const element = document.activeElement;
    if (!element || element === document.body) return undefined;
    const { top, bottom } = element.getBoundingClientRect();
    const label = element.getAttribute('aria-label') ?? element.textContent;
    // The tower and the Bay are buttons too, as large as they are.
    const large = bottom - top > innerHeight / 2;
    const there = large
      ? top < innerHeight / 2 && bottom > innerHeight / 2
      : top >= 0 && bottom <= innerHeight;
    return { label: label?.trim(), there };
  });
/** Tabs through a page on each of those, and expects all of what has the focus to end up on the screen. */
export async function expectFocusOnScreen(page: Page, path: string) {
  for (const [width, height] of tight) {
    await page.setViewportSize({ width, height });
    await open(page, path);
    let stops = 0;
    for (; stops < 100; stops++) {
      await page.keyboard.press('Tab');
      const at = await focused(page);
      if (!at) break;
      await expect
        .poll(async () => (await focused(page))?.there, {
          message: `"${at.label}" at ${width} x ${height}`,
        })
        .toBe(true);
    }
    // The skip link, the menu's, and at least one more.
    expect(stops).toBeGreaterThan(6);
  }
}

/** Takes the page's canvas away, as a browser does that's short of memory. */
export const loseCanvas = (page: Page) =>
  page
    .locator('canvas')
    .evaluate((canvas: HTMLCanvasElement) =>
      canvas
        .getContext('webgl2')!
        .getExtension('WEBGL_lose_context')!
        .loseContext(),
    );
/** Expects none of the buttons that would then do nothing. */
export async function expectNoDeadButtons(page: Page) {
  for (const button of await page
    .locator('[data-reach], [data-sea], [data-track], [data-pause]')
    .all())
    await expect(button).toBeHidden();
}

/** One thing a drawing was up to, and when it began, in ms by the page's own clock (`pass`). */
export interface Entry {
  does: string;
  at: number;
}
/**
 * Writes down what a drawing is up to from now on. `read` gives back the entries, and `now` tells the time they go by.
 */
export async function follow(drawing: Locator) {
  const diary = await drawing.evaluateHandle((element: HTMLElement) => {
    const diary = { entries: [] as { does: string; at: number }[], now: 0 };
    let last = performance.now();
    requestAnimationFrame(function tick(now) {
      diary.now += Math.min(50, Math.max(0, now - last));
      last = now;
      requestAnimationFrame(tick);
    });
    const note = () =>
      diary.entries.push({ does: element.dataset.does ?? '', at: diary.now });
    note();
    new MutationObserver(note).observe(element, {
      attributeFilter: ['data-does'],
    });
    return diary;
  });
  return {
    read: async (): Promise<Entry[]> => (await diary.jsonValue()).entries,
    now: async () => (await diary.jsonValue()).now,
  };
}

/** How bright a part of the screen is on average, and its color as [red, green, blue]. */
export async function lightOf(page: Page, element: Locator) {
  const box = (await element.boundingBox())!;
  const { channels } = await sharp(
    await page.screenshot({ clip: box }),
  ).stats();
  const color = channels.slice(0, 3).map(({ mean }) => mean);
  return { color, sum: color.reduce((sum, each) => sum + each, 0) };
}
/** How much of the screen is clearly different from one moment to the next, in px times three colors. */
export async function changes(page: Page) {
  const before = await page.screenshot();
  await pass(page, 400);
  const pixels = await sharp(before)
    .composite([{ input: await page.screenshot(), blend: 'difference' }])
    .removeAlpha()
    .raw()
    .toBuffer();
  return pixels.filter((each) => each > 5).length;
}

/** The page's words as a reader gets them: without what's only there for later, or for screen readers. */
export const reads =
  'main :is(h1, h2, h3, p, li, mark):not([data-scene]:not([data-on]) *, details:not([open]) > :not(summary) *, [hidden], [hidden] *, [role=status])';

/** Expects the letters themselves to be showing, not only the canvas's. */
export async function expectText(page: Page) {
  await expect(page.locator('html')).not.toHaveClass(/lit/);
  const texts = await page.locator(reads).all();
  expect(texts.length).toBeGreaterThan(0);
  for (const text of texts) {
    await expect(text).toBeVisible();
    await expect(text).not.toHaveCSS('color', 'rgba(0, 0, 0, 0)');
  }
}

/** Expects the home page's lily and tower to be there as pictures. */
export async function expectPictures(page: Page) {
  for (const each of ['artata', 'cmmc']) {
    const picture = piece(page, each).locator('.still');
    await picture.scrollIntoViewIfNeeded();
    await expect(picture).toBeVisible();
    await expect
      .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
  }
}

/** What a page's script is made of. */
const parts = /\/_astro\/.*\.js/;
/** Keeps the script from coming, until what this returns is called. */
export async function holdScript(page: Page) {
  let letGo = () => {};
  const free = new Promise<void>((resolve) => (letGo = resolve));
  await page.route(parts, async (route) => {
    await free;
    // The test may be over by now.
    await route.continue().catch(() => {});
  });
  return letGo;
}
/** The words that don't show, since the canvas is to draw them. */
export const hiddenWords = (page: Page) =>
  page
    .locator(reads)
    .evaluateAll((all) =>
      all
        .filter((each) => getComputedStyle(each).color === 'rgba(0, 0, 0, 0)')
        .map((each) => each.textContent?.replace(/\s+/g, ' ').trim()),
    );

/** Makes a browser that has no WebGL 2 of this one. */
export const withoutWebGL = (page: Page) =>
  page.addInitScript(() => {
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      kind: string,
      ...rest: unknown[]
    ) {
      return kind === 'webgl2'
        ? null
        : (getContext as (...all: unknown[]) => RenderingContext | null).call(
            this,
            kind,
            ...rest,
          );
    } as typeof getContext;
  });
