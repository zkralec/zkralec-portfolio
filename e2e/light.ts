// What the tests of the pages in the light's style share: /lab/light/ and the project pages that look like it.
import { expect, type Locator, type Page } from '@playwright/test';

export const home = '/lab/light/';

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
export const topOf = (section: Locator) =>
  section.evaluate((element) => element.getBoundingClientRect().top + scrollY);
export const jumpTo = async (page: Page, name: string) =>
  jump(page, await topOf(piece(page, name)));
export const expectBuilt = (page: Page, name: string) =>
  expect(piece(page, name)).toHaveAttribute('data-state', 'built', {
    timeout: 10_000,
  });

/** One thing a drawing was up to, and when it began, in ms. */
export interface Entry {
  does: string;
  at: number;
}
/** Writes down what a drawing is up to from now on. Read it with the function that this gives back. */
export async function follow(drawing: Locator) {
  const diary = await drawing.evaluateHandle((element: HTMLElement) => {
    const entries: { does: string; at: number }[] = [];
    const note = () =>
      entries.push({
        does: element.dataset.does ?? '',
        at: performance.now(),
      });
    note();
    new MutationObserver(note).observe(element, {
      attributeFilter: ['data-does'],
    });
    return entries;
  });
  return (): Promise<Entry[]> => diary.jsonValue();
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
