import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';
import { formatYearMonth } from '../src/lib/dates';
import {
  expectBuilt,
  expectFocusOnScreen,
  expectTitleClear,
  expectNoDeadButtons,
  expectText,
  follow,
  hiddenWords,
  holdScript,
  home,
  jumpTo,
  lightOf,
  loseCanvas,
  menu,
  open,
  pass,
  piece,
  wide,
  withoutWebGL,
} from './light';
import { caseStudies, statsOf } from './work';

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
  /** How the write-up begins, and how many screenshots it has. */
  begins: string;
  screens: number;
  /** Its dates, where they aren't the commit dataset's. */
  dates?: string[];
  previous: [name: string, href: string];
  next: [name: string, href: string];
}
const projects: Project[] = [
  {
    slug: 'artata',
    title: 'Artata',
    line: 'Give it a spreadsheet and every row becomes one glowing particle.',
    proof:
      'Built with TypeScript, three.js and coding agents. 250,000 particles at 60 frames a second.',
    top: '.own .frame',
    order: [
      'The problem',
      'What I built',
      'The galaxy, one of the three forms. The same seed always gives the same picture.',
      'One hard decision',
      'The result',
    ],
    stops: ['Open full size (Lily plant)', 'Open full size (Galaxy)'],
    begins: 'Artata is a study in how far a browser can go',
    screens: 0,
    previous: [
      'Chesapeake Community Connect',
      '/work/chesapeake-community-connect/',
    ],
    next: ['CMMC audit program', '/work/cmmc-audit/'],
  },
  {
    slug: 'cmmc-audit',
    title: 'CMMC audit program',
    line: 'It checked 100+ computers in about 10 minutes of work a day.',
    proof:
      'Built it alone with Python, Power Apps and Power Automate. Replaced an estimated 20+ hours of manual review.',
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
    begins: 'For CMMC, the company had to show',
    screens: 4,
    dates: ['August 2026', 'December 2026'],
    previous: ['Artata', '/work/artata/'],
    next: ['Ticket Triage', '/work/ticket-triage/'],
  },
  {
    slug: 'ticket-triage',
    title: 'Ticket Triage',
    line: 'It reads a support ticket and shows the sentence that decided who gets it.',
    proof:
      'Built with a coding agent for Atlassian Codegeist 2026, using JavaScript and Forge.',
    top: '.frame[data-shot]',
    order: [
      'The problem',
      'What I built',
      'Two teams, each with evidence',
      'It asks instead of guessing',
      'One hard decision',
      'The result',
    ],
    stops: [
      'GitHub (Ticket Triage) (opens in a new tab)',
      'Demo video (Ticket Triage) (opens in a new tab)',
      'The sentence that decided it',
      'The team that should get it',
      'The reason, in one line',
      'Open full size (A recommended team)',
      'Two teams, each with evidence',
      'The question that would settle it',
      'Open full size (Conflicting evidence)',
      'It asks instead of guessing',
      'This ticket has no description',
      'Open full size (Not enough evidence)',
    ],
    begins: 'On a service desk, the first analyst to see a ticket',
    screens: 0,
    previous: ['CMMC audit program', '/work/cmmc-audit/'],
    next: [
      'Chesapeake Community Connect',
      '/work/chesapeake-community-connect/',
    ],
  },
  {
    slug: 'chesapeake-community-connect',
    title: 'Chesapeake Community Connect',
    line: 'A story map of the Bay. I led QA and automated its tests.',
    proof: 'Capstone team project. Tested with Python, pytest and Selenium.',
    top: '[data-bay]',
    // What the team did and what I did are apart.
    order: [
      'The problem',
      'What the team built',
      'What I did',
      'One hard decision',
      'The result',
    ],
    stops: [],
    begins: 'Chesapeake Community Connect is a map where people',
    screens: 0,
    previous: ['Ticket Triage', '/work/ticket-triage/'],
    next: ['Artata', '/work/artata/'],
  },
];

test('every case study has a page like that', () => {
  expect(projects.map(({ slug }) => slug).sort()).toEqual(
    [...caseStudies].sort(),
  );
});

/** Text without what the page sets differently: line breaks and curled quotes. */
const plain = (text: string) =>
  text.replace(/\s+/g, ' ').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').trim();
/** A long write-up's own words, one paragraph, item or heading at a time. */
const writeUpOf = (slug: string) =>
  readFileSync(`src/content/work/${slug}.mdx`, 'utf8')
    .replace(/^---\n[\s\S]*?\n---\n/, '')
    .split('\n')
    .filter((line) => line.trim() && !line.startsWith('<'))
    .map((line) =>
      plain(
        line
          .replace(/^(#+|-|\d+\.) /, '')
          .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
          .replace(/\*\*|`/g, ''),
      ),
    );

/** The months that a project's commits go from and to. */
function monthsOf(slug: string) {
  const { first, last } = statsOf(slug)!;
  return [...new Set([first, last])].map(formatYearMonth);
}

const top = (page: Page) => page.locator('[data-piece]').first();
const story = (page: Page) => page.locator('details');
const button = (page: Page) => page.locator('summary');
const meta = (page: Page) =>
  page.locator('meta[name="description"]').getAttribute('content');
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
        // The canvas draws the map, so its HTML only holds its place.
        const { width, height } = (await top(page)
          .locator(project.top)
          .boundingBox())!;
        expect(Math.min(width, height)).toBeGreaterThan(150);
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
        await expect(story(page).locator('time')).toHaveText(
          project.dates ?? monthsOf(project.slug),
        );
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

    test.describe('where the page is tighter', () => {
      test.use({ reducedMotion: 'reduce' });

      test('all of what has the focus is on the screen', async ({ page }) => {
        test.slow();
        await expectFocusOnScreen(page, path);
      });

      test('the title is clear of the menu', async ({ page }) => {
        await expectTitleClear(page, path);
      });
    });

    test('the light builds the title and the pictures, and all other text is there right away', async ({
      page,
    }) => {
      // Its script never comes, so this is what there is before. The page waits for it on a clock that stands still.
      await page.clock.install({ time: 0 });
      await page.clock.pauseAt(1000);
      await holdScript(page);
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('html')).toHaveClass(/lit/);
      expect(await hiddenWords(page)).toEqual([project.title]);
      await page.clock.runFor(1600);
      expect(await hiddenWords(page)).toEqual([]);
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
          await pass(page, 300);
          const before = await page.screenshot();
          const { channels } = await sharp(before).stats();
          expect(
            Math.max(...channels.map(({ mean }) => mean)),
            `${name} is drawn`,
          ).toBeGreaterThan(9);
          await pass(page, 400);
          expect(
            before.equals(await page.screenshot()),
            `${name} holds still`,
          ).toBe(true);
        }
      });
    });

    test.describe('the page is its HTML', () => {
      /** The page's pictures: images, and the map, which is drawn right there. */
      const drawn = ':is(img, [data-bay])';
      /** Expects them to show too. */
      async function expectPictures(page: Page) {
        const all = page.locator(`main article ${drawn}:not(details *)`);
        expect(await all.count()).toBeGreaterThan(0);
        for (const each of await all.all()) {
          await each.scrollIntoViewIfNeeded();
          await expect(each).toBeVisible();
          await expect(each).not.toHaveCSS('opacity', '0');
          await expect
            .poll(() =>
              each.evaluate((it) =>
                it instanceof HTMLImageElement ? it.naturalWidth : 1,
              ),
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
        await loseCanvas(page);
        await expectText(page);
        await expectPictures(page);
        await expectNoDeadButtons(page);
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
            await expect(top(page).locator(drawn)).toBeVisible();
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

test.describe('Artata’s pictures', () => {
  test.use(wide);

  test('keep their own colors, and nothing in them is pointed out', async ({
    page,
  }) => {
    await open(page, '/work/artata/');
    await expect(page.locator('.spot, .mark')).toHaveCount(0);
    for (const [name, file] of [
      ['artata', 'artata-plant'],
      ['shot-1', 'artata-galaxy'],
    ]) {
      const frame = piece(page, name).locator('.frame');
      await jumpTo(page, name);
      await frame.evaluate((element) =>
        element.scrollIntoView({ block: 'center', behavior: 'instant' }),
      );
      await expectBuilt(page, name);
      // Its last rows are still cooling.
      await pass(page, 900);
      const { color } = await lightOf(page, frame);
      const { channels } = await sharp(
        await sharp(`public/images/${file}.webp`)
          .flatten({ background: '#060709' })
          .toBuffer(),
      ).stats();
      for (const [i, seen] of color.entries()) {
        const share = seen / channels[i].mean;
        // A little darker, for its rows.
        expect(share, `${file}, channel ${i}`).toBeGreaterThan(0.75);
        expect(share, `${file}, channel ${i}`).toBeLessThan(1.05);
      }
    }
  });
});

test.describe('the map of the Bay', () => {
  test.use(wide);

  test('is finished once it’s built, without Chessie', async ({ page }) => {
    await open(page, '/work/chesapeake-community-connect/');
    const map = piece(page, 'bay');
    const { read } = await follow(map);
    await expectBuilt(page, 'bay');
    // On the home page it comes up about now.
    await pass(page, 3000);
    await expect(map).toHaveAttribute('data-does', '5 passed');
    for (const { does: did } of await read())
      expect(did).toMatch(/^(\d passed)?$/);
    await expect(map.getByRole('button')).toHaveCount(0);
    expect(await page.locator('main').textContent()).not.toContain('Chessie');
  });
});

test('CMMC’s page says when it ran, not that it does', async ({ page }) => {
  await page.goto('/work/cmmc-audit/');
  const ran = 'running every weekday when I left in December 2026';
  await expect(page.locator('#result + p')).toContainText(ran);
  await expect(story(page)).toContainText(ran);
  // Nothing on it, or about it on the home page, is in the present anymore.
  const now = /\b(runs|checks|now|currently|is running)\b/i;
  for (const text of [
    await page.locator('main article').textContent(),
    await meta(page),
  ])
    expect(text).not.toMatch(now);
  await page.goto(home);
  expect(await piece(page, 'cmmc').textContent()).not.toMatch(now);
});

test('Ticket Triage links to its code and its video, before the full story', async ({
  page,
}) => {
  await page.goto('/work/ticket-triage/');
  for (const [name, href] of [
    ['GitHub', 'https://github.com/zkralec/ticket-triage'],
    ['Demo video', 'https://youtu.be/IiqhwunFOqo'],
  ])
    await expect(
      top(page).getByRole('link', { name: `${name} (Ticket Triage)` }),
    ).toHaveAttribute('href', href);
});

test('the menu takes two lines on any phone, also where letters are wider', async ({
  page,
}) => {
  await page.goto('/work/artata/');
  await page.evaluate(() => document.fonts.ready);
  const links = menu(page).getByRole('link');
  // Linux draws them about as much wider as that by itself.
  const spacings = [
    'normal',
    ...(process.platform === 'darwin' ? ['0.05em'] : []),
  ];
  for (const spacing of spacings) {
    await menu(page).evaluate((nav, spacing) => {
      nav.style.letterSpacing = spacing;
    }, spacing);
    for (const width of [320, 344, 360, 375, 390, 412, 430]) {
      await page.setViewportSize({ width, height: 700 });
      const boxes = await links.evaluateAll((all) =>
        all.map((link) => {
          const { top, right } = link.getBoundingClientRect();
          return { top: Math.round(top), right };
        }),
      );
      const at = `${width}px, ${spacing}`;
      expect(new Set(boxes.map(({ top }) => top)).size, at).toBe(2);
      expect(boxes.at(-1)!.right, at).toBeLessThan(width - 4);
    }
  }
});

test.describe('CMMC’s tower', () => {
  test.use(wide);

  test('is finished once it’s built, and its computers go to bed here too', async ({
    page,
  }) => {
    await open(page, '/work/cmmc-audit/');
    const tower = page.locator('[data-tower]');
    const { read } = await follow(tower);
    await expectBuilt(page, 'cmmc');
    await expect(tower).toHaveAttribute('data-does', /^(watches ?){5}$/);
    // They come out by themselves, where the home page has the light go round and find them.
    expect((await read()).length).toBeLessThan(8);
    await page
      .getByRole('button', { name: 'Put the next computer to bed' })
      .focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-status]')).toHaveText('4 still up');
  });
});
