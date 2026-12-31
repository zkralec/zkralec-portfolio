import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';
import {
  expectBuilt,
  expectText,
  follow,
  home,
  jumpTo,
  menu,
  open,
  piece,
  reads,
  wide,
  withoutWebGL,
} from './light';

// The project pages: the title with one sentence, the proof and a picture, the project in about 300 words, and
// the whole write-up behind "Full story". What the light does with screenshots is in shots.spec.ts.
interface Project {
  slug: string;
  title: string;
  line: string;
  proof: string;
  /** What's at the top beside the title. */
  top: string;
  /** What comes after it, by its headings, and pictures by their first caption. */
  order: string[];
  /** What Tab gets to between the menu and the full story. */
  stops: string[];
  /** How the write-up begins, its dates, and how many screenshots it has. */
  begins: string;
  dates: string[];
  screens: number;
  previous: [name: string, href: string];
  next: [name: string, href: string];
}
const projects: Project[] = [
  {
    slug: 'cmmc-audit',
    title: 'CMMC audit program',
    line: 'It checks 100+ computers in about 10 minutes of work a day.',
    proof:
      'Built it alone with Python, Power Apps and Power Automate. Replaced 20+ hours of manual review.',
    top: '[data-tower]',
    order: [
      'The problem',
      'What I built',
      '342 programs and services on one computer',
      'Windows services waiting for a decision, Xbox included',
      'One hard decision',
      'The result',
    ],
    stops: [
      'Put the next computer to bed',
      '342 programs and services on one computer',
      'Why each one is allowed',
      'An exception for just this computer',
      'Open full size (Findings screen)',
      'Windows services waiting for a decision, Xbox included',
      'Filter to find the ones that match',
      'One decision covers them all',
      'Open full size (Bulk review screen)',
    ],
    begins: 'For CMMC, the company has to show',
    dates: ['August 2026', 'December 2026'],
    screens: 4,
    previous: ['Artata', '/work/artata/'],
    next: ['Ticket Triage', '/work/ticket-triage/'],
  },
];

const plain = (text: string) => text.replace(/\s+/g, ' ').trim();
/** A long write-up's own words, one paragraph, item or heading at a time. */
const writeUpOf = (slug: string) =>
  readFileSync(`src/content/work/${slug}.mdx`, 'utf8')
    .replace(/^---\n[\s\S]*?\n---\n/, '')
    .split('\n')
    .filter((line) => line.trim() && !line.startsWith('<'))
    .map((line) => plain(line.replace(/^(#+|-) /, '').replaceAll('**', '')));

const top = (page: Page) => page.locator('[data-piece]').first();
const story = (page: Page) => page.locator('details');
const button = (page: Page) => page.locator('summary');
const nameOf = async (page: Page, i: number) =>
  (await page
    .locator('[data-piece]')
    .nth(i)
    .getAttribute('data-piece')) as string;

for (const project of projects) {
  const path = `/work/${project.slug}/`;

  test.describe(path, () => {
    test.describe('what’s on it', () => {
      test('at the top is a picture with the title, one sentence and the proof', async ({
        page,
      }) => {
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1 })).toHaveText([
          project.title,
        ]);
        await expect(top(page).getByRole('heading', { level: 1 })).toHaveCount(
          1,
        );
        await expect(top(page).locator('.line')).toHaveText(project.line);
        await expect(top(page).locator('.proof')).toHaveText(project.proof);
        await expect(top(page).locator(project.top)).toBeVisible();
        // The old pages had room for a poster that never came.
        await expect(page.locator('#poster, [data-poster]')).toHaveCount(0);
      });

      test('then the short version, in order and in about 300 words', async ({
        page,
      }) => {
        await page.goto(path);
        const order = await page
          .locator('main :is(h2, figure):not(details *, header *)')
          .evaluateAll((all) =>
            all.map((each) =>
              (each.matches('figure')
                ? each.querySelector('.spot, .line')
                : each
              )?.textContent?.trim(),
            ),
          );
        expect(order).toEqual(project.order);
        const words = await page.locator('main article').evaluate((article) => {
          const copy = article.cloneNode(true) as HTMLElement;
          copy
            .querySelectorAll('details, .sr-only, [role=status]')
            .forEach((each) => each.remove());
          return copy.textContent!.trim().split(/\s+/).length;
        });
        expect(words).toBeGreaterThan(240);
        expect(words).toBeLessThan(340);
      });

      test('the full story has the whole write-up, word for word', async ({
        page,
      }) => {
        await page.goto(path);
        const writeUp = writeUpOf(project.slug);
        expect(writeUp.length).toBeGreaterThan(20);
        const told = plain((await story(page).textContent())!);
        for (const line of writeUp) expect(told).toContain(line);
        // Its sections are in order, and so are its facts, diagram, screenshots and links.
        await expect(story(page).locator('h2')).toHaveText([
          'Problem and constraints',
          'My role',
          'Architecture',
          'Key decisions and tradeoffs',
          'Results',
          'What’s next',
          'Links',
        ]);
        await expect(story(page).locator('time')).toHaveText(project.dates);
        await expect(story(page).locator('figure.diagram')).toHaveCount(1);
        await expect(story(page).locator('.work-shot-link')).toHaveCount(
          project.screens,
        );
      });

      test('previous and next projects are at the end, and the menu leads home', async ({
        page,
        request,
      }) => {
        await page.goto(path);
        const links = page
          .getByRole('navigation', { name: 'Projects' })
          .getByRole('link');
        await expect(links).toHaveCount(2);
        for (const [i, [word, [name, href]]] of [
          ['Previous', project.previous] as const,
          ['Next', project.next] as const,
        ].entries()) {
          await expect(links.nth(i)).toHaveAccessibleName(`${word}: ${name}`);
          await expect(links.nth(i)).toHaveAttribute('href', href);
          expect((await request.get(href)).status(), href).toBe(200);
        }
        const hrefs = await menu(page)
          .getByRole('link')
          .evaluateAll((all) =>
            all.map((link) => [
              link.textContent?.trim(),
              link.getAttribute('href'),
            ]),
          );
        expect(hrefs).toEqual([
          ['Zack Kralec', home],
          ['Work', `${home}#work`],
          ['Experience', `${home}#experience`],
          ['Contact', `${home}#contact`],
          ['Résumé', '/Zachary-Kralec-Resume.pdf'],
        ]);
        await menu(page).getByRole('link', { name: 'Experience' }).click();
        await expect(page.locator('#experience')).toBeInViewport();
      });

      test('every id is there once, pictures have their sizes, and nothing goes wrong', async ({
        page,
        request,
      }) => {
        const problems: string[] = [];
        page.on('console', (message) => {
          if (['error', 'warning'].includes(message.type()))
            problems.push(message.text());
        });
        page.on('pageerror', (error) => problems.push(error.message));
        await open(page, path);
        const ids = await page
          .locator('[id]')
          .evaluateAll((all) => all.map(({ id }) => id));
        expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
        for (const image of await page.locator('main img').all()) {
          await expect(image).toHaveAttribute('width', /^\d+$/);
          await expect(image).toHaveAttribute('height', /^\d+$/);
          const src = (await image.getAttribute('src'))!;
          expect((await request.get(src)).status(), src).toBe(200);
        }
        for (const link of await page.locator('main a[href^="https:"]').all())
          await expect(link).toHaveAttribute('rel', /noreferrer/);
        await expect(page.locator('astro-island')).toHaveCount(0);
        expect(problems).toEqual([]);
      });
    });

    test.describe('the full story', () => {
      test.use(wide);
      const first = (page: Page) =>
        story(page).getByText(project.begins, { exact: false });

      test('is closed at first, and opens and closes by click', async ({
        page,
      }) => {
        await open(page, path);
        await jumpTo(page, 'story');
        await expect(first(page)).toBeHidden();
        await button(page).click();
        await expect(first(page)).toBeVisible();
        // What's behind it is there as plain text, which the canvas has nothing to do with.
        await expect(first(page)).not.toHaveCSS('color', 'rgba(0, 0, 0, 0)');
        await button(page).click();
        await expect(first(page)).toBeHidden();
      });

      test('opens by key, and the page goes on below it', async ({ page }) => {
        await open(page, path);
        await button(page).focus();
        await expect(button(page)).toBeInViewport();
        await page.keyboard.press('Enter');
        await expect(first(page)).toBeVisible();
        await expect(button(page)).toBeFocused();
        await expect(button(page)).toBeInViewport();
        await jumpTo(page, 'pager');
        await expect(
          page.getByRole('link', { name: `Next: ${project.next[0]}` }),
        ).toBeInViewport();
      });
    });

    test('all of it works by keyboard, and what has the focus is on the screen', async ({
      page,
    }) => {
      test.slow();
      await page.setViewportSize(wide.viewport);
      await open(page, path);
      const stops = [
        'Skip to content',
        'Zack Kralec',
        'Work',
        'Experience',
        'Contact',
        'Résumé',
        ...project.stops,
        // The browser has no name for a summary's role, so it goes by its text.
        'Full story',
        `Previous: ${project.previous[0]}`,
        `Next: ${project.next[0]}`,
      ];
      for (const stop of stops) {
        await page.keyboard.press('Tab');
        const focused = page.locator(':focus');
        if (stop === 'Full story') await expect(focused).toHaveText(stop);
        else await expect(focused).toHaveAccessibleName(stop);
        await expect(focused).toBeInViewport();
      }
    });

    test('the light builds the title and the pictures, and all other text is there right away', async ({
      page,
    }) => {
      // Its script never arrives. Until the page gives up on it, this is what there is.
      await page.route(/\/_astro\/.*\.js/, (route) => route.abort());
      await page.goto(path);
      await expect(page.locator('html')).toHaveClass(/lit/);
      const clear = await page
        .locator(reads)
        .evaluateAll((all) =>
          all
            .filter(
              (each) => getComputedStyle(each).color === 'rgba(0, 0, 0, 0)',
            )
            .map((each) => each.textContent?.trim()),
        );
      expect(clear).toEqual([project.title]);
    });

    test.describe('reduced motion', () => {
      test.use({ ...wide, reducedMotion: 'reduce' });

      test('everything shows finished, and nothing moves', async ({ page }) => {
        test.slow();
        await open(page, path);
        const pieces = page.locator('[data-piece]');
        for (const each of await pieces.all())
          await expect(each).toHaveAttribute('data-state', 'built');
        for (let i = 0; i < (await pieces.count()) - 2; i++) {
          const name = await nameOf(page, i);
          await jumpTo(page, name);
          const image = piece(page, name).locator('.frame img');
          if (await image.count())
            await expect
              .poll(() =>
                image.evaluate(
                  (each: HTMLImageElement) =>
                    each.complete && each.naturalWidth > 0,
                ),
              )
              .toBe(true);
          await page.waitForTimeout(300);
          const before = await page.screenshot();
          const { channels } = await sharp(before).stats();
          expect(
            Math.max(...channels.map(({ mean }) => mean)),
            `${name} is drawn`,
          ).toBeGreaterThan(9);
          await page.waitForTimeout(400);
          expect(
            before.equals(await page.screenshot()),
            `${name} holds still`,
          ).toBe(true);
        }
      });
    });

    test.describe('the page is its HTML', () => {
      /** Expects the pictures to show too. */
      async function expectPictures(page: Page) {
        const images = page.locator('main article img:not(details *)');
        expect(await images.count()).toBeGreaterThan(0);
        for (const image of await images.all()) {
          await image.scrollIntoViewIfNeeded();
          await expect(image).toBeVisible();
          await expect(image).not.toHaveCSS('opacity', '0');
          await expect
            .poll(() =>
              image.evaluate((each: HTMLImageElement) => each.naturalWidth),
            )
            .toBeGreaterThan(0);
        }
      }

      test('without WebGL 2', async ({ page }) => {
        await withoutWebGL(page);
        await page.goto(path);
        await expectText(page);
        await expectPictures(page);
      });

      test('when the canvas is lost', async ({ page }) => {
        await open(page, path);
        await page
          .locator('canvas')
          .evaluate((canvas: HTMLCanvasElement) =>
            canvas
              .getContext('webgl2')!
              .getExtension('WEBGL_lose_context')!
              .loseContext(),
          );
        await expectText(page);
        await expectPictures(page);
      });

      for (const width of [390, 1440])
        test.describe(`without JavaScript at ${width}px`, () => {
          test.use({
            javaScriptEnabled: false,
            viewport: { width, height: 844 },
          });

          test('it’s all there, and the full story still opens', async ({
            page,
          }) => {
            await page.goto(path);
            await expectText(page);
            // Playwright can't wait for a picture here, but it can ask whether it's there.
            await expect(top(page).locator('img')).toBeVisible();
            const first = story(page).getByText(project.begins);
            await expect(first).toBeHidden();
            await button(page).click();
            await expect(first).toBeVisible();
            await expect(
              story(page).locator(
                'figure.diagram :is(.diagram-wide, .diagram-narrow):visible',
              ),
            ).toHaveCount(1);
            await button(page).press('Enter');
            await expect(first).toBeHidden();
          });
        });
    });
  });
}

test.describe('CMMC’s tower', () => {
  test.use(wide);

  test('is finished once it’s built, and its computers go to bed here too', async ({
    page,
  }) => {
    await open(page, '/work/cmmc-audit/');
    const tower = page.locator('[data-tower]');
    const does = await follow(tower);
    await expectBuilt(page, 'cmmc');
    await expect(tower).toHaveAttribute('data-does', /^(watches ?){5}$/);
    // They come out by themselves, where the home page has the light go round and find them.
    expect((await does()).length).toBeLessThan(8);
    await page
      .getByRole('button', { name: 'Put the next computer to bed' })
      .focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-status]')).toHaveText('4 still up');
  });
});
