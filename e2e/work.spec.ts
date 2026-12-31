import { gzipSync } from 'node:zlib';
import { expect, test, type Page, type Response } from '@playwright/test';
import { formatCount } from '../src/lib/work';
import { caseStudies, statsOf } from './work';

// The home-page cards that lead to the case studies, and what a case study's full story takes from elsewhere. The
// rest of those pages is in projects.spec.ts.

/** The value a facts list shows for `term`, or null when it has no such row. */
function fact(page: Page, term: string) {
  return page.locator('dl.facts').evaluate((list, term) => {
    const dt = [...list.querySelectorAll('dt')].find(
      (el) => el.textContent?.trim() === term,
    );
    return dt?.nextElementSibling?.textContent?.trim() ?? null;
  }, term);
}

test('the home cards lead to the case studies, in order', async ({ page }) => {
  await page.goto('/');
  const cards = page.locator('#work .work-card');
  await expect(cards).toHaveCount(caseStudies.length);
  for (const [i, slug] of caseStudies.entries()) {
    const card = cards.nth(i);
    await expect(
      card.getByRole('heading', { level: 3 }).getByRole('link'),
    ).toHaveAttribute('href', `/work/${slug}/`);
  }
});

for (const slug of caseStudies)
  test.describe(`/work/${slug}/`, () => {
    test('takes its counts from the commit dataset', async ({ page }) => {
      await page.goto(`/work/${slug}/`);
      const stats = statsOf(slug);
      if (!stats) {
        expect(await fact(page, 'Commits')).toBeNull();
        return;
      }
      expect(await fact(page, 'Commits')).toBe(formatCount(stats.commits));
      expect(await fact(page, 'Lines added')).toBe(formatCount(stats.added));
      expect(await fact(page, 'Lines deleted')).toBe(
        formatCount(stats.deleted),
      );
    });

    test('describes its diagram in text', async ({ page }) => {
      await page.goto(`/work/${slug}/`);
      await page.locator('summary').click();
      const diagram = page.locator('figure.diagram');
      await expect(diagram).toHaveCount(1);
      for (const svg of await diagram.locator('svg').all())
        await expect(svg).toHaveAttribute('aria-hidden', 'true');
      // One drawing shows at a time; the list says the same for screen readers.
      await expect(
        diagram.locator(':is(.diagram-wide, .diagram-narrow):visible'),
      ).toHaveCount(1);
      expect(await diagram.locator('ol.sr-only li').count()).toBeGreaterThan(1);
      await expect(diagram.locator('figcaption')).not.toBeEmpty();
    });
  });

test('home loads only its hero’s script files', async ({ page }) => {
  const scripts: Response[] = [];
  page.on('response', (response) => {
    if (response.request().resourceType() === 'script') scripts.push(response);
  });
  await page.goto('/');
  await expect(page.locator('#top canvas')).toBeVisible();
  await expect(page.locator('astro-island')).toHaveCount(0);
  const names = scripts.map((script) => script.url().split('/').at(-1)!);
  expect(names.length).toBeGreaterThan(0);
  expect(
    names.filter((name) => !/^(Hero\.astro|player\.|worker-)/.test(name)),
  ).toEqual([]);
  // CLAUDE.md's budget: 250 KB gzipped, worker included.
  let size = 0;
  for (const script of scripts) size += gzipSync(await script.body()).length;
  expect(size).toBeLessThan(250 * 1024);
});

test('view transitions run only without reduced motion', async ({ page }) => {
  await page.goto(`/work/${caseStudies[0]}/`);
  // The @view-transition rule sits inside a media query; report that query's condition.
  const condition = await page.evaluate(() => {
    for (const sheet of document.styleSheets)
      for (const rule of sheet.cssRules)
        if (
          rule instanceof CSSMediaRule &&
          [...rule.cssRules].some((inner) =>
            inner.cssText.startsWith('@view-transition'),
          )
        )
          return rule.conditionText;
    return null;
  });
  expect(condition).toBe('(prefers-reduced-motion: no-preference)');
  const matches = () =>
    page.evaluate((query) => matchMedia(query).matches, condition!);
  expect(await matches()).toBe(true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await matches()).toBe(false);
});

test('home has every section that links lead to', async ({ page }) => {
  await page.goto('/');
  for (const id of ['work', 'other-work', 'experience', 'skills', 'contact'])
    await expect(page.locator(`main > section#${id}`)).toHaveCount(1);
});

test('the other work list gives each project a heading', async ({ page }) => {
  await page.goto('/');
  const items = page.locator('#other-work .other-item');
  expect(await items.count()).toBeGreaterThan(0);
  for (const item of await items.all())
    await expect(item.getByRole('heading', { level: 3 })).toHaveCount(1);
});
