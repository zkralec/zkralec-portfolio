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
  scrolled,
  withoutWebGL,
} from './light';

// /work/cmmc-audit/, the first project page in the light's style: the finished tower, the project in about 300
// words with two screenshots, and the whole write-up behind "Full story".
const path = '/work/cmmc-audit/';
const pieces = ['cmmc', 'why', 'shot-1', 'shot-2', 'how', 'story', 'pager'];
const shots = [
  {
    name: 'shot-1',
    caption: 'Pick a device to see what’s on it, who approved it and why.',
    original: '/images/cmmc-findings-detail.png',
  },
  {
    name: 'shot-2',
    caption: 'One decision can cover a whole set of related items.',
    original: '/images/cmmc-bulk-review.png',
  },
];
const wide = { viewport: { width: 1440, height: 900 } };
const phone = {
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
};

const plain = (text: string) => text.replace(/\s+/g, ' ').trim();
/** The long write-up's own words, one paragraph, item or heading at a time. */
const writeUp = readFileSync('src/content/work/cmmc-audit.mdx', 'utf8')
  .replace(/^---\n[\s\S]*?\n---\n/, '')
  .split('\n')
  .filter((line) => line.trim() && !line.startsWith('<'))
  .map((line) => plain(line.replace(/^(#+|-) /, '').replaceAll('**', '')));

const story = (page: Page) => page.locator('details');
const button = (page: Page) => page.locator('summary');
const frame = (page: Page, name: string) =>
  piece(page, name).locator('[data-shot]');

test.describe('what’s on it', () => {
  test('at the top is the tower with the title, one sentence and the proof', async ({
    page,
  }) => {
    await page.goto(path);
    const top = piece(page, 'cmmc');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText([
      'CMMC audit program',
    ]);
    await expect(top.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(top.locator('.line')).toHaveText(
      'It checks 100+ computers in about 10 minutes of work a day.',
    );
    await expect(top.locator('.proof')).toHaveText(
      'Built it alone with Python, Power Apps and Power Automate. Replaced 20+ hours of manual review.',
    );
    await expect(top.locator('[data-tower]')).toBeVisible();
    // The other case studies have room for a poster that isn't there yet.
    await expect(page.locator('#poster, [data-poster]')).toHaveCount(0);
  });

  test('then the short version, in order and in about 300 words', async ({
    page,
  }) => {
    await page.goto(path);
    const short = page.locator('main :is(h2, figure):not(details *)');
    const order = await short.evaluateAll((all) =>
      all.map((each) =>
        each.matches('figure')
          ? each.querySelector('.line')?.textContent?.trim()
          : each.textContent?.trim(),
      ),
    );
    expect(order).toEqual([
      'The problem',
      'What I built',
      ...shots.map(({ caption }) => caption),
      'One hard decision',
      'The result',
    ]);
    const words = await page.locator('main article').evaluate((article) => {
      const copy = article.cloneNode(true) as HTMLElement;
      copy
        .querySelectorAll('details, .sr-only, [role=status], .by-touch')
        .forEach((each) => each.remove());
      return copy.textContent!.trim().split(/\s+/).length;
    });
    expect(words).toBeGreaterThan(240);
    expect(words).toBeLessThan(330);
  });

  test('the full story has the whole write-up, word for word', async ({
    page,
  }) => {
    await page.goto(path);
    expect(writeUp.length).toBeGreaterThan(25);
    const told = plain((await story(page).textContent())!);
    for (const line of writeUp) expect(told).toContain(line);
    // Its sections are in order, and so are its facts, diagram, screenshots and links.
    const headings = story(page).locator('h2');
    await expect(headings).toHaveText([
      'Problem and constraints',
      'My role',
      'Architecture',
      'Key decisions and tradeoffs',
      'Results',
      'What’s next',
      'Links',
    ]);
    await expect(story(page).locator('time')).toHaveText([
      'August 2026',
      'December 2026',
    ]);
    await expect(story(page).locator('figure.diagram')).toHaveCount(1);
    await expect(story(page).locator('.work-shot-link')).toHaveCount(4);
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
    for (const [i, name, href] of [
      [0, 'Previous: Artata', '/work/artata/'],
      [1, 'Next: Ticket Triage', '/work/ticket-triage/'],
    ] as const) {
      await expect(links.nth(i)).toHaveAccessibleName(name);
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

test.describe('screenshots', () => {
  /** The average color around a spot on the screen, as [red, green, blue]. */
  async function colorAt(page: Page, x: number, y: number) {
    const { channels } = await sharp(
      await page.screenshot({
        clip: { x: x - 45, y: y - 30, width: 30, height: 60 },
      }),
    ).stats();
    return channels.slice(0, 3).map(({ mean }) => mean);
  }
  const showsOriginal = (page: Page, name: string, shows: boolean) =>
    expect(frame(page, name)).toHaveAttribute(
      'data-does',
      shows ? 'shows the original' : 'rests',
    );
  /** Brings one to the middle of the screen, built, and gives back a spot on it without much on it. */
  async function show(page: Page, name: string, at: [number, number]) {
    await jumpTo(page, name);
    await frame(page, name).evaluate((element) =>
      element.scrollIntoView({ block: 'center', behavior: 'instant' }),
    );
    await expectBuilt(page, name);
    const { x, y, width, height } = (await frame(page, name).boundingBox())!;
    return { x: x + width * at[0], y: y + height * at[1] };
  }

  test.describe('by mouse', () => {
    test.use(wide);

    test('the light builds them in the project’s color, and shows the original where it goes', async ({
      page,
    }) => {
      test.slow();
      await open(page, path);
      for (const { name } of shots) {
        // A light part of the screenshot, which is dark here.
        const { x, y } = await show(page, name, [0.42, 0.72]);
        await showsOriginal(page, name, false);
        const [red, , blue] = await colorAt(page, x, y);
        expect(red, 'dark').toBeLessThan(110);
        expect(red, 'and pink').toBeGreaterThan(blue);

        await page.mouse.move(x, y);
        await showsOriginal(page, name, true);
        await expect
          .poll(async () => Math.min(...(await colorAt(page, x, y))))
          .toBeGreaterThan(140);
        const below = page.viewportSize()!.height - 4;
        await page.mouse.move(x, below);
        await showsOriginal(page, name, false);
        await expect
          .poll(async () => Math.max(...(await colorAt(page, x, y))))
          .toBeLessThan(110);
      }
    });

    test('they’re the large pictures', async ({ page }) => {
      await open(page, path);
      for (const { name } of shots) {
        await show(page, name, [0.5, 0.5]);
        const image = piece(page, name).locator('img');
        expect(
          await image.evaluate((each: HTMLImageElement) => each.currentSrc),
        ).toMatch(/\/work\/shots\/cmmc-[\w-]+(?<!-small)\.avif$/);
        expect(await image.getAttribute('alt')).toMatch(/.{40}/);
      }
    });
  });

  test.describe('by keyboard', () => {
    test.use(wide);

    for (const { name, caption, original } of shots)
      test(`${name} opens in full size, and back`, async ({ page }) => {
        await open(page, path);
        const link = piece(page, name).getByRole('link');
        await expect(link).toHaveAccessibleName(`Open full size (${caption})`);
        await expect(link).toHaveAttribute('href', original);
        await link.focus();
        await expect(link).toBeInViewport();
        await page.keyboard.press('Enter');
        await expect(page).toHaveURL(original);
        const [width] = await page
          .locator('img')
          .evaluate((image: HTMLImageElement) => [image.naturalWidth]);
        expect(width).toBeGreaterThan(1200);
        await page.goBack();
        await expect(page.getByRole('heading', { level: 1 })).toBeAttached();
      });
  });

  test.describe('on a phone', () => {
    test.use(phone);

    test('only the important part shows, and that from edge to edge', async ({
      page,
    }) => {
      await open(page, path);
      for (const { name } of shots) {
        await show(page, name, [0.5, 0.5]);
        const image = piece(page, name).locator('img');
        expect(
          await image.evaluate((each: HTMLImageElement) => each.currentSrc),
        ).toMatch(/-small\.avif$/);
        const { x, width } = (await frame(page, name).boundingBox())!;
        expect([Math.round(x), Math.round(width)]).toEqual([0, 390]);
      }
    });

    test('press and hold shows the original, and a short touch or a swipe doesn’t', async ({
      page,
    }) => {
      test.slow();
      await open(page, path);
      const { x, y } = await show(page, 'shot-1', [0.5, 0.5]);
      const cdp = await page.context().newCDPSession(page);
      const touch = (type: 'touchStart' | 'touchEnd') =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: type === 'touchStart' ? [{ x, y }] : [],
        });
      await touch('touchStart');
      await showsOriginal(page, 'shot-1', true);
      await touch('touchEnd');
      await showsOriginal(page, 'shot-1', false);

      // From here on it counts how often the original shows.
      const times = await frame(page, 'shot-1').evaluateHandle((element) => {
        const count = { shown: 0 };
        new MutationObserver(() => {
          if (element.getAttribute('data-does') !== 'rests') count.shown++;
        }).observe(element, { attributeFilter: ['data-does'] });
        return count;
      });
      await page.touchscreen.tap(x, y);
      await page.waitForTimeout(300);
      const at = await scrolled(page);
      await cdp.send('Input.synthesizeScrollGesture', {
        x,
        y,
        yDistance: -260,
        gestureSourceType: 'touch',
        speed: 1600,
      });
      await expect.poll(() => scrolled(page)).toBeGreaterThan(at + 200);
      expect((await times.jsonValue()).shown).toBe(0);
    });

    test('two fingers zoom in on one, and then one finger moves it sideways', async ({
      page,
    }) => {
      await open(page, path);
      const { x, y } = await show(page, 'shot-1', [0.5, 0.5]);
      const cdp = await page.context().newCDPSession(page);
      const seen = () =>
        page.evaluate(() => {
          const { scale, offsetLeft } = visualViewport!;
          return { scale, offsetLeft };
        });
      expect((await seen()).scale).toBe(1);
      await cdp.send('Input.synthesizePinchGesture', {
        x,
        y,
        scaleFactor: 2,
        gestureSourceType: 'touch',
      });
      await expect.poll(async () => (await seen()).scale).toBeGreaterThan(1.7);
      const { offsetLeft } = await seen();
      // On the picture still: half of the screen is all there is to see now.
      await cdp.send('Input.synthesizeScrollGesture', {
        x: 90,
        y: 200,
        xDistance: 80,
        gestureSourceType: 'touch',
      });
      await expect
        .poll(async () => (await seen()).offsetLeft)
        .toBeLessThan(offsetLeft - 20);
    });
  });
});

test.describe('the full story', () => {
  test.use(wide);
  const firstLine = (page: Page) =>
    story(page).getByText('For CMMC, the company has to show', {
      exact: false,
    });

  test('is closed at first, and opens and closes by click', async ({
    page,
  }) => {
    await open(page, path);
    await jumpTo(page, 'story');
    await expectBuilt(page, 'story');
    await expect(firstLine(page)).toBeHidden();
    await button(page).click();
    await expect(firstLine(page)).toBeVisible();
    // What's behind it is there as plain text, which the canvas has nothing to do with.
    await expect(firstLine(page)).not.toHaveCSS('color', 'rgba(0, 0, 0, 0)');
    await button(page).click();
    await expect(firstLine(page)).toBeHidden();
  });

  test('opens by key, and the page goes on below it', async ({ page }) => {
    await open(page, path);
    await button(page).focus();
    await expect(button(page)).toBeInViewport();
    await page.keyboard.press('Enter');
    await expect(firstLine(page)).toBeVisible();
    await expect(button(page)).toBeFocused();
    await expect(button(page)).toBeInViewport();
    await jumpTo(page, 'pager');
    await expectBuilt(page, 'pager');
  });
});

test('the whole page works by keyboard, and what has the focus is on the screen', async ({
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
    'Put the next computer to bed',
    ...shots.map(({ caption }) => `Open full size (${caption})`),
    // The browser has no name for a summary's role, so it goes by its text.
    'Full story',
    'Previous: Artata',
    'Next: Ticket Triage',
  ];
  for (const stop of stops) {
    await page.keyboard.press('Tab');
    const focused = page.locator(':focus');
    if (stop === 'Full story') await expect(focused).toHaveText(stop);
    else await expect(focused).toHaveAccessibleName(stop);
    await expect(focused).toBeInViewport();
  }
  await expectBuilt(page, 'pager');
});

test.describe('what the light builds', () => {
  test.use(wide);

  test('is the title and the tower, and all other text is there right away', async ({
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
          .filter((each) => getComputedStyle(each).color === 'rgba(0, 0, 0, 0)')
          .map((each) => each.textContent?.trim()),
      );
    expect(clear).toEqual(['CMMC audit program']);
  });

  test('the tower is finished once it’s built, and its computers go to bed here too', async ({
    page,
  }) => {
    await open(page, path);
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

test.describe('reduced motion', () => {
  test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: 'reduce' }));

  test('everything shows finished, and nothing moves', async ({ page }) => {
    await page.setViewportSize(wide.viewport);
    await open(page, path);
    for (const name of pieces)
      await expect(piece(page, name)).toHaveAttribute('data-state', 'built');
    for (const name of pieces.slice(0, 5)) {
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
  /** Expects the pictures to show too, in the project's color. */
  async function expectPictures(page: Page) {
    for (const image of await page
      .locator('[data-tower] img, .frame img')
      .all()) {
      await image.scrollIntoViewIfNeeded();
      await expect(image).toBeVisible();
      await expect(image).not.toHaveCSS('opacity', '0');
      await expect
        .poll(() =>
          image.evaluate((each: HTMLImageElement) => each.naturalWidth),
        )
        .toBeGreaterThan(0);
    }
    for (const { name } of shots)
      await expect(piece(page, name).locator('img')).toHaveCSS(
        'filter',
        /#lit/,
      );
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
        await expect(page.locator('[data-tower] img')).toBeVisible();
        const first = story(page).getByText('For CMMC, the company has to');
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
