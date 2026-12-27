import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  checkPairs,
  composite,
  readTokens,
  studyPairs,
  twoSidedPairs,
} from '../src/lib/color';
import { caseStudies } from './work';

// The design system's rules, checked in the built pages. See src/styles/tokens.css and
// /styleguide. Add each new page to `pages` as it ships; case studies join on their own.
const pages = [
  '/',
  ...caseStudies.map((slug) => `/work/${slug}/`),
  '/styleguide/',
  '/lab/archive/',
  '/lab/hero/',
  '/lab/hero-motion/',
  '/lab/hero-depth/',
  '/lab/direction/',
  '/lab/direction/instrument/',
  '/lab/direction/long-exposure/',
  '/lab/two-sided/',
];
const tokensCss = readFileSync('src/styles/tokens.css', 'utf8');
// Only /lab/direction uses these.
const studyCss = readFileSync('src/styles/direction.css', 'utf8');
// And only /lab/two-sided uses these.
const twoSidedCss = readFileSync('src/styles/two-sided.css', 'utf8');
const tokens = readTokens(tokensCss);

test('every allowed text and background pair meets WCAG AA', () => {
  const failures = [
    ...checkPairs(tokens),
    ...checkPairs({ ...tokens, ...readTokens(studyCss) }, studyPairs),
    ...checkPairs({ ...tokens, ...readTokens(twoSidedCss) }, twoSidedPairs),
  ]
    .filter((pair) => !pair.passes)
    .map(
      (pair) =>
        `${pair.text} on ${pair.background}: ${pair.ratio.toFixed(2)}:1, needs ${pair.minimum}:1`,
    );
  expect(failures).toEqual([]);
});

test('line particles are each ramp stop at the line alpha over graphite', () => {
  const alpha = Number(
    /--particle-line-alpha:\s*([\d.]+)/.exec(tokensCss)?.[1],
  );
  expect(alpha).toBeGreaterThan(0);
  for (const stop of [0, 25, 50, 75, 100])
    expect(tokens[`--color-particle-line-${stop}`], `stop ${stop}`).toBe(
      composite(
        tokens[`--color-ramp-${stop}`],
        tokens['--color-graphite'],
        alpha,
      ),
    );
});

test('the styleguide shows every token', async ({ page }) => {
  const declared = new Set(
    [
      ...`${tokensCss}\n${studyCss}\n${twoSidedCss}`.matchAll(
        /^\s*(--[\w-]+)\s*:/gm,
      ),
    ]
      .map(([, name]) => name)
      // Skip Tailwind's resets and plumbing, and --text-*--line-height sub-properties.
      .filter(
        (name) =>
          !name.includes('--', 2) &&
          !name.startsWith('--default-') &&
          name !== '--spacing',
      ),
  );
  await page.goto('/styleguide/');
  const text = (await page.locator('main').textContent()) ?? '';
  expect([...declared].filter((name) => !text.includes(name))).toEqual([]);
});

test('reduced motion zeroes travel and shortens transitions to fades', async ({
  page,
}) => {
  // Computed values come back minified (".64s"), so compare them as milliseconds and pixels.
  const read = () =>
    page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      return [
        '--travel-medium',
        '--travel-large',
        '--duration-slow',
        '--duration-settle',
      ].map((name) => {
        const value = style.getPropertyValue(name).trim();
        const number = parseFloat(value);
        return value.endsWith('ms') || value.endsWith('px')
          ? number
          : value.endsWith('s')
            ? number * 1000
            : number;
      });
    });
  await page.goto('/styleguide/');
  expect(await read()).toEqual([16, 48, 640, 2400]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await read()).toEqual([0, 0, 160, 0]);
});

test('keyboard focus shows the pale-ice ring', async ({ page }) => {
  await page.goto('/styleguide/');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await expect(skip).toHaveCSS('outline-style', 'solid');
  await expect(skip).toHaveCSS('outline-width', '2px');
  await expect(skip).toHaveCSS('outline-color', 'rgb(182, 194, 236)');
});

/** Text nodes rendered below 12 px, as "size: text". */
function tinyText(page: Page) {
  return page.evaluate(() => {
    const found: string[] = [];
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
    );
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!parent || !node.textContent?.trim()) continue;
      if (parent.closest('script, style, template, .sr-only, [hidden]'))
        continue;
      const style = getComputedStyle(parent);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const size = parseFloat(style.fontSize);
      if (size < 12)
        found.push(`${size}px: ${node.textContent.trim().slice(0, 40)}`);
    }
    return found;
  });
}

/** Characters on each full line (every line but the last) of each running-text element. */
function lineLengths(page: Page, selector: string) {
  return page.evaluate((selector) => {
    const range = document.createRange();
    const linesOf = (element: Element) => {
      const rows: { top: number; count: number }[] = [];
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (let i = 0; i < (node.textContent?.length ?? 0); i++) {
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const rect = range.getClientRects()[0];
          if (!rect) continue;
          const row = rows.find((r) => Math.abs(r.top - rect.top) < 4);
          if (row) row.count++;
          else rows.push({ top: rect.top, count: 1 });
        }
      }
      return rows
        .sort((a, b) => a.top - b.top)
        .map((r) => r.count)
        .slice(0, -1);
    };
    return (
      [...document.querySelectorAll(selector)]
        // Leaf blocks only: a block holding others (a two-column figcaption) would merge rows.
        .filter(
          (element) =>
            !element.closest('table, nav, pre, .sg-scale') &&
            !element.querySelector(
              'p, li, dd, figcaption, blockquote, div, ul, ol',
            ),
        )
        .map((element) => ({
          text: element.textContent?.trim().slice(0, 40) ?? '',
          lines: linesOf(element),
          fontSize: parseFloat(getComputedStyle(element).fontSize),
        }))
        .filter((item) => item.lines.length > 0)
    );
  }, selector);
}

const average = (values: number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

for (const width of [390, 1440]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const path of pages) {
      test(`nothing on ${path} renders below 12px`, async ({ page }) => {
        await page.goto(path);
        expect(await tinyText(page)).toEqual([]);
      });

      // Wide content scrolls inside its own region; the page never pans sideways.
      test(`${path} fits the viewport width`, async ({ page }) => {
        await page.goto(path);
        await page.evaluate(() => document.fonts.ready);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth - innerWidth,
          ),
        ).toBeLessThanOrEqual(0);
      });
    }
  });
}

// Body text keeps to 60–75 characters a line. The sample is real body copy; any other
// element at body size may average at most 75. Smaller caption text sets more short words and
// digits in the same measure, so it gets a ceiling of 80. The old site ran 88–99.
for (const width of [768, 1440]) {
  test(`running text keeps to 60–75 characters a line at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/styleguide/');
    await page.evaluate(() => document.fonts.ready);
    const [sample] = await lineLengths(page, '[data-measure-sample]');
    expect(average(sample.lines)).toBeGreaterThanOrEqual(60);
    expect(average(sample.lines)).toBeLessThanOrEqual(75);

    for (const path of pages) {
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      const body = await page.evaluate(() =>
        parseFloat(getComputedStyle(document.body).fontSize),
      );
      const long = (
        await lineLengths(page, 'main :is(p, li, dd, figcaption, blockquote)')
      )
        .filter(
          (item) => average(item.lines) > (item.fontSize >= body ? 75 : 80),
        )
        .map(
          (item) =>
            `${path} ${average(item.lines).toFixed(0)} at ${item.fontSize}px: ${item.text}`,
        );
      expect(long).toEqual([]);
    }
  });
}

/** The page's text, without code samples and scripts. */
function prose(page: Page) {
  return page.evaluate(() => {
    const body = document.body.cloneNode(true) as HTMLElement;
    body
      .querySelectorAll('script, style, code, pre, kbd, samp')
      .forEach((element) => element.remove());
    return body.textContent ?? '';
  });
}

for (const path of pages) {
  test(`${path} uses curly quotes and SVG arrows`, async ({ page }) => {
    await page.goto(path);
    const text = await prose(page);
    expect(text.match(/.{0,20}['"].{0,20}/g) ?? []).toEqual([]);
    // No font in the system has these glyphs; Arrow.astro draws them.
    expect(text.match(/.{0,20}[←→↑↓↗↘].{0,20}/g) ?? []).toEqual([]);
  });

  // These show no dates.
  if (['/lab/hero-motion/', '/lab/two-sided/'].includes(path)) continue;
  test(`${path} formats every date from its data`, async ({ page }) => {
    await page.goto(path);
    const dates = await page.locator('time[datetime]').evaluateAll((times) =>
      times.map((time) => ({
        datetime: time.getAttribute('datetime') ?? '',
        text: time.textContent?.trim() ?? '',
      })),
    );
    expect(dates.length).toBeGreaterThan(0);
    const format = new Intl.DateTimeFormat('en-US', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
    for (const { datetime, text } of dates) {
      const [year, month] = datetime.split('-').map(Number);
      expect(text, datetime).toBe(
        format.format(new Date(Date.UTC(year, month - 1, 1))),
      );
    }
  });
}

for (const path of pages.filter((path) => path !== '/styleguide/'))
  test(`${path} avoids the template patterns from the design review`, async ({
    page,
  }) => {
    await page.goto(path);
    // Numbered labels such as "04 / Experience"; the audit workflow is a real sequence.
    const numbered = await page
      .locator(':is(.eyebrow, .label, .small-label, p, span)')
      .evaluateAll((elements) =>
        elements
          .filter((element) => !element.closest('ol'))
          .map((element) => element.textContent?.trim() ?? '')
          .filter((text) => /^\d{2}\s*\//.test(text)),
      );
    expect(numbered).toEqual([]);

    // A headline in one color: no child set in another.
    const accented = await page
      .locator('h1, h2, h3')
      .evaluateAll((headings) =>
        headings
          .filter((heading) =>
            [...heading.querySelectorAll('*')].some(
              (child) =>
                getComputedStyle(child).color !==
                getComputedStyle(heading).color,
            ),
          )
          .map((heading) => heading.textContent?.trim()),
      );
    expect(accented).toEqual([]);

    expect((await prose(page)).match(/.{0,20} · .{0,20}/g) ?? []).toEqual([]);
  });

// Tailwind ships its own `container`; components.css extends it with the token widths.
// Measured inside the column's parent, not the viewport: scrollbar-gutter: stable narrows the
// page wherever scrollbars take space. On CI's macOS runner (no trackpad, scrollbars hidden by
// headless Chromium) the gutter is reserved while clientWidth still reports the full viewport.
test('the page column keeps its gutter and its token width', async ({
  page,
}) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/styleguide/');
    const column = await page
      .locator('main .container')
      .first()
      .evaluate((element) => {
        const box = element.getBoundingClientRect();
        const parent = element.parentElement!.getBoundingClientRect();
        return {
          left: Math.round(box.left - parent.left),
          right: Math.round(parent.right - box.right),
          width: Math.round(box.width),
        };
      });
    expect(column.right, `${width}px: centered`).toBe(column.left);
    if (width === 390) expect(column.left, '--spacing-gutter').toBe(20);
    else expect(column.width, '--container-page').toBe(1248);
  }
});
