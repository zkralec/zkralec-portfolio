import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { expect, test, type Page, type Response } from '@playwright/test';
import { formatCount, statsFor, type StatsDataset } from '../src/lib/work';
import { caseStudies, caseStudyData } from './work';

// The case studies under /work/ and the home-page cards that lead to them. Those in the light's style have their
// own tests, such as cmmc.spec.ts.

const dataset = JSON.parse(
  readFileSync('src/data/commits.json', 'utf8'),
) as StatsDataset;

const plain = caseStudyData.filter(({ short }) => !short);

const sections = [
  'Problem and constraints',
  'My role',
  'Architecture',
  'Key decisions and tradeoffs',
  'Results',
  'What’s next',
  'Links',
];

/** The value a facts list shows for `term`, or null when it has no such row. */
function fact(page: Page, term: string) {
  return page.locator('.work-header dl').evaluate((list, term) => {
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
    // The card's poster and the case study's share a name, so the slot morphs between them.
    await expect(card.locator('[data-poster]')).toHaveCSS(
      'view-transition-name',
      `poster-${slug}`,
    );
  }
});

for (const { slug, repos } of plain) {
  test.describe(`/work/${slug}/`, () => {
    test('has one title and the sections in order', async ({ page }) => {
      await page.goto(`/work/${slug}/`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      const h2s = await page
        .locator('main h2')
        .evaluateAll((headings) =>
          headings.map((heading) => heading.textContent?.trim()),
        );
      expect(h2s).toEqual(sections);
    });

    test('reserves the poster slot at its token size', async ({ page }) => {
      const tokens = readFileSync('src/styles/tokens.css', 'utf8');
      const width = Number(/--poster-width:\s*(\d+)/.exec(tokens)?.[1]);
      const height = Number(/--poster-height:\s*(\d+)/.exec(tokens)?.[1]);
      for (const viewport of [390, 1440]) {
        await page.setViewportSize({ width: viewport, height: 900 });
        await page.goto(`/work/${slug}/`);
        const poster = page.locator('#poster');
        await expect(poster).toHaveAttribute('aria-hidden', 'true');
        await expect(poster).toHaveCSS(
          'view-transition-name',
          `poster-${slug}`,
        );
        const box = (await poster.boundingBox())!;
        expect(box.width).toBeGreaterThan(0);
        expect(
          Math.abs(box.height - (box.width * height) / width),
        ).toBeLessThan(1);
        // At the top: nothing in main starts above it.
        const top = await page
          .locator('main')
          .evaluate((main) => main.getBoundingClientRect().top);
        expect(box.y - top).toBeLessThan(80);
      }
    });

    test('takes its counts from the commit dataset', async ({ page }) => {
      await page.goto(`/work/${slug}/`);
      const stats = statsFor(repos, dataset);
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
}

test('case studies show the content without JavaScript', async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  for (const { slug } of plain) {
    await page.goto(`/work/${slug}/`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(
      page.locator(
        'figure.diagram :is(.diagram-wide, .diagram-narrow):visible',
      ),
    ).toHaveCount(1);
    await expect(page.getByRole('heading', { name: 'Links' })).toBeVisible();
  }
  await context.close();
});

test('case studies load no script files, and home only its hero’s', async ({
  page,
}) => {
  const scripts: Response[] = [];
  page.on('response', (response) => {
    if (response.request().resourceType() === 'script') scripts.push(response);
  });
  for (const { slug } of plain) {
    await page.goto(`/work/${slug}/`);
    await page.waitForLoadState('networkidle');
    expect(
      scripts.map((script) => script.url()),
      slug,
    ).toEqual([]);
    await expect(page.locator('astro-island')).toHaveCount(0);
  }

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

test('a case study links home, to its neighbors and off the site safely', async ({
  page,
  request,
}) => {
  for (const { slug } of plain) {
    const i = caseStudies.indexOf(slug);
    await page.goto(`/work/${slug}/`);
    const nav = page.getByRole('navigation', { name: 'Primary' });
    const hrefs = await nav
      .getByRole('link')
      .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) expect(href).toMatch(/^\/(#[\w-]+)?$/);

    const pager = page.getByRole('navigation', { name: 'Case studies' });
    const pagerHrefs = await pager
      .getByRole('link')
      .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
    expect(pagerHrefs).toEqual(
      [
        caseStudies[i - 1] && `/work/${caseStudies[i - 1]}/`,
        '/#work',
        caseStudies[i + 1] && `/work/${caseStudies[i + 1]}/`,
      ].filter(Boolean),
    );

    for (const link of await page.locator('main a[target="_blank"]').all()) {
      await expect(link).toHaveAttribute('rel', 'noreferrer');
      await expect(link).toHaveAttribute('href', /^https:\/\//);
    }
    for (const img of await page.locator('main img').all()) {
      await expect(img).toHaveAttribute('width', /\d+/);
      await expect(img).toHaveAttribute('height', /\d+/);
      const src = (await img.getAttribute('src'))!;
      expect((await request.get(src)).status(), src).toBe(200);
    }
  }
  // Every home section the nav names exists.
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
