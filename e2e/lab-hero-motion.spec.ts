import { expect, test, type Page } from '@playwright/test';
import { textOverField } from './clear-field';

// /lab/hero-motion: the poster is a complete page by itself, and motion only ever adds to it.
const pages = {
  eye: '/lab/hero-motion/',
  orbit: '/lab/hero-motion/orbit/',
  'close-up': '/lab/hero-motion/close-up/',
};
const loadIns = ['timeline', 'spiral', 'sort'];

const poster = (page: Page) => page.locator('.comp-poster img');
const canvas = (page: Page) => page.locator('.comp-poster canvas');
const opacity = (page: Page) =>
  poster(page).evaluate((img) => Number(getComputedStyle(img).opacity));

test('the motion study stays out of search and the sitemap', async ({
  page,
  request,
}) => {
  expect(await (await request.get('/sitemap.xml')).text()).not.toContain(
    '/lab',
  );
  for (const path of Object.values(pages)) {
    await page.goto(path);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      'content',
      'noindex',
    );
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Systems & Automation Analyst',
    );
  }
});

test('the archive file holds numbers only', async ({ request }) => {
  const { rows } = await (
    await request.get('/lab/hero-motion/archive.json')
  ).json();
  expect(rows.length).toBeGreaterThan(600);
  expect(rows.flat().every((value: unknown) => typeof value === 'number')).toBe(
    true,
  );
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('the poster is the whole hero', async ({ page }) => {
    await page.goto(pages.eye);
    await expect(poster(page)).toHaveCSS('opacity', '1');
    await expect(poster(page)).toHaveAttribute('fetchpriority', 'high');
    await expect(canvas(page)).toHaveCount(0);
    // Playwright's text locators skip <noscript>.
    await expect(page.locator('noscript p')).toBeVisible();
    await expect(page.locator('[data-controls]')).toHaveAttribute('inert');
  });
});

test('under reduced motion nothing starts, and turning it on stops everything', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(pages.eye);
  await expect(page.getByText('asks for reduced motion')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(canvas(page)).toHaveCount(0);
  await expect(poster(page)).toHaveCSS('opacity', '1');

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(canvas(page)).toHaveCount(1);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(canvas(page)).toHaveCount(0);
  await expect(poster(page)).toHaveCSS('opacity', '1');
});

test('without WebGL2 the poster comes back to full strength', async ({
  page,
}) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto(pages.eye);
  await expect(poster(page)).toHaveCSS('opacity', '1');
  await expect(canvas(page)).toHaveCount(0);
});

test('the poster is never invisible before the particles have arrived', async ({
  page,
}) => {
  await page.goto(pages.eye, { waitUntil: 'commit' });
  await poster(page).waitFor();
  expect(await opacity(page)).toBeGreaterThan(0.1);
  await expect(canvas(page)).toHaveCount(1);
  await expect.poll(() => opacity(page), { timeout: 20_000 }).toBe(0);
});

test('the bar switches load-ins, replays and pauses', async ({ page }) => {
  await page.goto(pages.eye);
  await expect(page.getByRole('radio', { name: 'Timeline' })).toBeChecked();
  await page.goto(`${pages.eye}?load=spiral`);
  await expect(canvas(page)).toHaveCount(1);
  await expect(page.getByRole('radio', { name: 'Spiral' })).toBeChecked();

  // The keyboard moves between load-ins like any radio group.
  await page.getByRole('radio', { name: 'Spiral' }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('radio', { name: 'Timeline' })).toBeChecked();
  await expect(page).toHaveURL(/load=timeline/);
  await expect(page.getByRole('link', { name: 'Orbit' })).toHaveAttribute(
    'href',
    '/lab/hero-motion/orbit/?load=timeline',
  );

  await page.getByRole('button', { name: 'Pause' }).click();
  const still = await canvas(page).screenshot();
  await page.waitForTimeout(400);
  expect((await canvas(page).screenshot()).equals(still)).toBe(true);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForTimeout(800);
  expect((await canvas(page).screenshot()).equals(still)).toBe(false);
  await page.getByRole('button', { name: 'Replay' }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
});

test('native scroll only: the wheel and the keyboard scroll the page over the canvas', async ({
  page,
}) => {
  await page.goto(pages.eye);
  await expect(canvas(page)).toHaveCount(1);
  await page.mouse.move(200, 400);
  await page.mouse.wheel(0, 200);
  const scrolled = () => page.evaluate(() => window.scrollY);
  await expect.poll(scrolled).toBe(200);
  await page.keyboard.press('PageDown');
  await expect.poll(scrolled).toBeGreaterThan(400);
});

for (const [width, height] of [
  [390, 844],
  [1440, 900],
])
  for (const [view, path] of Object.entries(pages))
    test(`${view}: nothing crosses the text mid-motion at ${width}×${height}`, async ({
      page,
    }) => {
      test.slow();
      await page.setViewportSize({ width, height });
      for (const name of loadIns) {
        await page.goto(`${path}?load=${name}`);
        await page.evaluate(() => document.fonts.ready);
        await expect(canvas(page)).toHaveCount(1);
        // Halfway, and for the spiral also around its closing pulse.
        for (const wait of {
          spiral: [4000, 4500],
          timeline: [4000],
          sort: [1500],
        }[name]!) {
          await page.waitForTimeout(wait);
          await page.getByRole('button', { name: 'Pause' }).click();
          expect(await textOverField(page.locator('.comp')), name).toEqual([]);
          await page.getByRole('button', { name: 'Play', exact: true }).click();
        }
      }
    });
