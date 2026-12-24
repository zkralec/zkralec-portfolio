import { expect, test } from '@playwright/test';
import { cropPixels, views, type ViewName } from '../src/lib/hero-views';
import { textOverField } from './clear-field';

// /lab/hero, the static hero study: reachable by URL only, readable with JavaScript off, and no
// text over the particle field at any window size.
const names = Object.keys(views) as ViewName[];

test('the hero study stays out of the nav, the sitemap and search', async ({
  page,
  request,
}) => {
  await page.goto('/');
  await expect(page.locator('a[href*="/lab"]')).toHaveCount(0);
  expect(await (await request.get('/sitemap.xml')).text()).not.toContain(
    '/lab',
  );
  await page.goto('/lab/hero/');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    'content',
    'noindex',
  );
});

test('each composition has a sized poster and the home page’s headline and links', async ({
  page,
}) => {
  await page.goto('/lab/hero/');
  await expect(page.locator('canvas, astro-island')).toHaveCount(0);
  for (const name of names) {
    const composition = page.locator(`[data-view="${name}"]`);
    const phone = cropPixels(views[name].phone);
    const img = composition.locator('img');
    await expect(img).toHaveAttribute('width', String(phone.width));
    await expect(img).toHaveAttribute('height', String(phone.height));
    await expect(img).toHaveAttribute('alt', '');
    const types = await composition
      .locator('source')
      .evaluateAll((sources) => sources.map((s) => s.getAttribute('type')));
    expect(types).toEqual(['image/avif', 'image/webp', 'image/avif']);

    await expect(
      composition.getByRole('heading', {
        name: 'Systems & Automation Analyst',
      }),
    ).toBeVisible();
    for (const link of [
      'View selected work',
      'Download resume',
      /GitHub/,
      /LinkedIn/,
      'Contact',
    ])
      await expect(composition.getByRole('link', { name: link })).toBeVisible();
  }
  // The first poster stands in for the hero's LCP image.
  const first = page.locator('.comp img').first();
  await expect(first).toHaveAttribute('fetchpriority', 'high');
  await expect(first).toHaveAttribute('loading', 'eager');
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
])
  test(`text sits over clear field only at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/lab/hero/');
    await page.evaluate(() => document.fonts.ready);
    for (const name of names)
      expect(
        await textOverField(page.locator(`[data-view="${name}"]`)),
        name,
      ).toEqual([]);
  });
