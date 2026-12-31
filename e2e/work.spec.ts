import { gzipSync } from 'node:zlib';
import { expect, test, type Page, type Request } from '@playwright/test';
import { formatCount } from '../src/lib/work';
import { open } from './light';
import { caseStudies, statsOf } from './work';

// What a full story takes from elsewhere, how much script the pages load, and how one page gives way to the next.
// The rest of the project pages is in projects.spec.ts.

/** The value a facts list shows for `term`, or null when it has no such row. */
function fact(page: Page, term: string) {
  return page.locator('dl.facts').evaluate((list, term) => {
    const dt = [...list.querySelectorAll('dt')].find(
      (el) => el.textContent?.trim() === term,
    );
    return dt?.nextElementSibling?.textContent?.trim() ?? null;
  }, term);
}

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

test('no page loads more than 60 KB of script, or any of a framework’s', async ({
  page,
  request,
}) => {
  for (const path of ['/', ...caseStudies.map((slug) => `/work/${slug}/`)]) {
    const scripts = new Set<string>();
    const note = (asked: Request) => {
      if (asked.resourceType() === 'script') scripts.add(asked.url());
    };
    page.on('request', note);
    await open(page, path);
    page.off('request', note);
    expect(scripts.size).toBeGreaterThan(0);
    let size = 0;
    for (const script of scripts)
      size += gzipSync(await (await request.get(script)).body()).length;
    expect(size, path).toBeLessThan(60 * 1024);
    await expect(page.locator('astro-island')).toHaveCount(0);
  }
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
