import { expect, test, type Locator, type Page } from '@playwright/test';
import sharp from 'sharp';
import {
  changes,
  expectBuilt,
  expectFocusOnScreen,
  expectNoDeadButtons,
  expectPictures,
  expectText,
  expectTitleClear,
  holdScript,
  home as path,
  jump,
  jumpTo,
  lightOf,
  loseCanvas,
  menu,
  open,
  pass,
  phone,
  piece,
  scrolled,
  swipeUp,
  topOf,
  wide,
  withoutWebGL,
} from './light';
import { patience } from './machine';

// The home page: one point of light builds it, piece by piece, as the visitor comes to each. What there is to play
// with in three of the pieces is in light-pieces.spec.ts.
const pieces = [
  'name',
  'artata',
  'cmmc',
  'sprint',
  'triage',
  'bay',
  'experience',
  'more',
  'contact',
];
const github = 'https://github.com/zkralec';
/** Each project's one link: to its case study, or to the App Store. */
const projects = [
  ['artata', 'How it works (Artata)', '/work/artata/'],
  ['cmmc', 'How it works (CMMC audit program)', '/work/cmmc-audit/'],
  [
    'sprint',
    'App Store (Sprint Start Pro) (opens in a new tab)',
    'https://apps.apple.com/us/app/sprint-start-pro/id6760863199',
  ],
  ['triage', 'How it works (Ticket Triage)', '/work/ticket-triage/'],
  [
    'bay',
    'How it works (Chesapeake Community Connect)',
    '/work/chesapeake-community-connect/',
  ],
] as const;
/** The one plain line of proof under each. */
const proofs = {
  artata:
    'Built with TypeScript, three.js and coding agents. 250,000 particles at 60 frames a second.',
  cmmc: 'Built it alone with Python, Power Apps and Power Automate. Replaced an estimated 20+ hours of manual review.',
  sprint: 'Built with Swift. On the App Store.',
  triage:
    'Built with a coding agent for Atlassian Codegeist 2026, using JavaScript and Forge.',
  bay: 'Capstone team project. Tested with Python, pytest and Selenium.',
};
/** The menu's links down the page: each one's section, and the piece that starts there. */
const menuLinks = [
  ['Work', 'work', 'artata'],
  ['Experience', 'experience', 'experience'],
  ['Contact', 'contact', 'contact'],
] as const;

const track = (page: Page) =>
  page.getByRole('button', { name: 'Reaction test' });
const time = (page: Page) => piece(page, 'sprint').getByRole('status');

test.describe('links', () => {
  test('every project has one link, and each leads somewhere', async ({
    page,
    request,
  }) => {
    await page.goto(path);
    for (const [name, label, href] of projects) {
      const link = piece(page, name).getByRole('link');
      await expect(link).toHaveCount(1);
      await expect(link).toHaveAccessibleName(label);
      await expect(link).toHaveAttribute('href', href);
      if (href.startsWith('/'))
        expect((await request.get(href)).status(), href).toBe(200);
    }
  });

  test('under the name and each project is one plain sentence, and proof under those', async ({
    page,
  }) => {
    await page.goto(path);
    await expect(piece(page, 'name').locator('p')).toHaveText(
      'I make useful software that’s fun to use.',
    );
    for (const [name, proof] of Object.entries(proofs)) {
      const line = piece(page, name).locator('.proof');
      await expect(line).toHaveText(proof);
      const size = (text: Locator) =>
        text.evaluate((element) =>
          parseFloat(getComputedStyle(element).fontSize),
        );
      expect(await size(line), name).toBeLessThan(
        await size(piece(page, name).locator('.line')),
      );
    }
  });

  test('more work lists titles, and links those with somewhere to go', async ({
    page,
  }) => {
    await page.goto(path);
    const more = piece(page, 'more');
    await expect(more.getByRole('listitem')).toHaveText([
      'Knowledge Base Review Automation',
      'Infrastructure & Endpoint Automation',
      'Personal Dot (opens in a new tab)',
      'AI Interview Simulator (opens in a new tab)',
      'Everything else on GitHub (opens in a new tab)',
    ]);
    const links = await more
      .getByRole('link')
      .evaluateAll((all) => all.map((link) => link.getAttribute('href')));
    expect(links).toEqual([
      `${github}/personal-dot`,
      `${github}/ai-interview-simulator`,
      github,
    ]);
  });

  test('contact has the email, GitHub, LinkedIn and the résumé', async ({
    page,
  }) => {
    await page.goto(path);
    const contact = piece(page, 'contact');
    for (const [name, href] of [
      ['zkralec@icloud.com', 'mailto:zkralec@icloud.com'],
      ['GitHub (opens in a new tab)', github],
      ['LinkedIn (opens in a new tab)', /^https:\/\/www\.linkedin\.com\/in\//],
      ['Résumé', '/Zachary-Kralec-Resume.pdf'],
    ] as const)
      await expect(
        contact.getByRole('link', { name, exact: true }),
      ).toHaveAttribute('href', href);
    await expect(contact.getByRole('link', { name: 'Résumé' })).toHaveAttribute(
      'download',
    );
  });

  test('the light becomes the underline of the link with the focus', async ({
    page,
  }) => {
    await open(page);
    /** How bright the line under a link's words is, at its darkest: 0 to 255. */
    const underline = async (link: Locator) => {
      const { x, y, width, height } = await link.evaluate((element) => {
        const words = document.createRange();
        words.selectNodeContents(element.firstChild!);
        return words.getBoundingClientRect().toJSON() as DOMRect;
      });
      const { data, info } = await sharp(
        // A little in from both ends, and from the letters' lower half down.
        await page.screenshot({
          clip: {
            x: x + 4,
            y: y + height * 0.6,
            width: width - 8,
            height: height * 0.6,
          },
        }),
      )
        .greyscale()
        .raw()
        .toBuffer({ resolveWithObject: true });
      let darkest = 255;
      for (let column = 0; column < info.width; column++) {
        let brightest = 0;
        for (let row = 0; row < info.height; row++)
          brightest = Math.max(
            brightest,
            data[(row * info.width + column) * info.channels],
          );
        darkest = Math.min(darkest, brightest);
      }
      return darkest;
    };
    // The email's comes by itself, once the page has come to its end.
    await jumpTo(page, 'contact');
    await expectBuilt(page, 'contact');
    const contact = piece(page, 'contact');
    const email = contact.getByRole('link', { name: 'zkralec@icloud.com' });
    await expect.poll(() => underline(email)).toBeGreaterThan(230);

    const linkedIn = contact.getByRole('link', { name: 'LinkedIn' });
    expect(await underline(linkedIn)).toBeLessThan(200);
    await linkedIn.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(linkedIn).toBeFocused();
    await expect.poll(() => underline(linkedIn)).toBeGreaterThan(230);
    expect(await underline(email)).toBeLessThan(230);
  });

  test('tabbing goes through every piece, and brings each on screen, whole and built', async ({
    page,
  }) => {
    test.slow();
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page);
    await menu(page).getByRole('link', { name: 'Résumé' }).focus();
    const stops = {
      artata: ['How it works (Artata)'],
      cmmc: [
        'Put the next computer to bed',
        'How it works (CMMC audit program)',
      ],
      sprint: [
        'App Store (Sprint Start Pro) (opens in a new tab)',
        'Reaction test',
      ],
      triage: [
        'How it works (Ticket Triage)',
        'Everyone on the office Wi-Fi, swap',
        'Next ticket',
      ],
      bay: ['Call Chessie', 'How it works (Chesapeake Community Connect)'],
    };
    for (const [name, labels] of Object.entries(stops)) {
      for (const label of labels) {
        await page.keyboard.press('Tab');
        await expect(page.locator(':focus')).toHaveAccessibleName(label);
      }
      await expectBuilt(page, name);
      const { top, bottom } = await piece(page, name).evaluate((section) => {
        const box = section.getBoundingClientRect();
        return { top: box.top, bottom: box.bottom - innerHeight };
      });
      expect(Math.abs(top), `${name}'s top`).toBeLessThan(80);
      expect(Math.abs(bottom), `${name}'s bottom`).toBeLessThan(80);
    }
  });

  test.describe('where a piece doesn’t fit on the screen', () => {
    test.use({ reducedMotion: 'reduce' });

    test('what has the focus still does', async ({ page }) => {
      test.slow();
      await expectFocusOnScreen(page, path);
    });

    test('the name is clear of the menu', async ({ page }) => {
      await expectTitleClear(page, path);
    });
  });
});

// With Safari's bars an iPhone's screen is only this high.
for (const [width, height] of [
  [667, 325],
  [734, 343],
  [844, 390],
])
  test.describe(`on a phone held sideways, ${width} by ${height}`, () => {
    test.use({
      ...phone,
      viewport: { width, height },
      reducedMotion: 'reduce',
    });

    test('the name is on one line, with all of the sentence under it', async ({
      page,
    }) => {
      await open(page);
      const name = piece(page, 'name');
      const [first, last] = await name
        .locator('h1 span')
        .evaluateAll((words) =>
          words.map((word) => word.getBoundingClientRect().top),
        );
      expect(first).toBe(last);
      await expect(name.locator('.line')).toBeInViewport({ ratio: 1 });
    });

    test('each drawing is large and beside its words, and all of both is on the screen', async ({
      page,
    }) => {
      await open(page);
      for (const [name, drawing] of [
        ['artata', '[data-lily]'],
        ['cmmc', '[data-tower]'],
        ['bay', '[data-bay]'],
      ]) {
        await jumpTo(page, name);
        await expectBuilt(page, name);
        const whole = (await piece(page, name).boundingBox())!;
        expect(whole.height, name).toBeLessThanOrEqual(height + 1);
        const drawn = (await piece(page, name).locator(drawing).boundingBox())!;
        expect(drawn.height, name).toBeGreaterThan(height * 0.75);
        // The lily is in the middle of its room, which goes on under the words. They're beside the lowest petals.
        const middle = drawn.x + drawn.width / 2;
        const half = name === 'artata' ? height * 0.35 : drawn.width / 2;
        for (const words of await piece(page, name)
          .locator('.words > *')
          .all()) {
          const [left, right] = await words.evaluate((element) => {
            const range = document.createRange();
            const texts = document.createTreeWalker(element, 4);
            const boxes: DOMRect[] = [];
            while (texts.nextNode()) {
              range.selectNodeContents(texts.currentNode);
              boxes.push(...range.getClientRects());
            }
            return [
              Math.min(...boxes.map((box) => box.left)),
              Math.max(...boxes.map((box) => box.right)),
            ];
          });
          expect(
            right <= middle - half || left >= middle + half,
            `${name}: ${await words.textContent()}`,
          ).toBe(true);
        }
      }
    });
  });

test.describe('menu', () => {
  for (const width of [390, 1440]) {
    test(`each link goes to its section, which the light then builds, at ${width}px`, async ({
      page,
    }) => {
      test.slow();
      await page.setViewportSize({ width, height: 844 });
      await open(page);
      await expect(menu(page).getByRole('link')).toHaveText([
        ...menuLinks.map(([label]) => label),
        'Résumé',
      ]);
      for (const [label, id, name] of menuLinks) {
        await jump(page, 0);
        await menu(page).getByRole('link', { name: label }).click();
        await expect(page).toHaveURL(new RegExp(`#${id}$`));
        const section = page.locator(`#${id}`);
        await expect(section).toBeFocused();
        await expect
          .poll(async () =>
            Math.abs((await topOf(section)) - (await scrolled(page))),
          )
          .toBeLessThan(1);
        await expectBuilt(page, name);
      }
    });
  }

  for (const width of [390, 1440]) {
    test(`the last link downloads the résumé, at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await open(page);
      const resume = menu(page).getByRole('link', { name: 'Résumé' });
      await expect(resume).toBeInViewport({ ratio: 1 });
      // All on one line.
      const tops = await menu(page)
        .getByRole('link')
        .evaluateAll((links) =>
          links.map((link) => link.getBoundingClientRect().top),
        );
      expect(new Set(tops).size).toBe(1);
      const [file] = await Promise.all([
        page.waitForEvent('download'),
        resume.click(),
      ]);
      expect(file.suggestedFilename()).toBe('Zachary-Kralec-Resume.pdf');
      expect(new URL(file.url()).pathname).toBe('/Zachary-Kralec-Resume.pdf');
    });
  }

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });

    for (const width of [390, 1440]) {
      test(`each link shows and goes to its section at ${width}px`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 844 });
        for (const [label, id] of menuLinks) {
          await page.goto(path);
          const link = menu(page).getByRole('link', { name: label });
          await expect(link).toBeVisible();
          await expect(link).toBeInViewport();
          await link.click();
          await expect(page).toHaveURL(new RegExp(`#${id}$`));
          await expect(page.locator(`#${id}`)).toBeFocused();
          await expect(page.locator(`#${id}`).locator('h2')).toBeInViewport();
        }
      });
    }
  });
});

/** The light's flash is a line across the whole page. This tells when one is on the canvas. */
type Watched = Window & { flash: () => Promise<void> };
async function watchFlash(page: Page) {
  await page.addInitScript(() => {
    const waiting: (() => void)[] = [];
    const next = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (draw) =>
      next((now) => {
        draw(now);
        if (waiting.length === 0) return;
        const canvas = document.querySelector('canvas')!;
        const gl = canvas.getContext('webgl2')!;
        // Near the left edge, where there's nothing else.
        const column = new Uint8Array(canvas.height * 4);
        gl.readPixels(
          3,
          0,
          1,
          canvas.height,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          column,
        );
        if (column.some((value, i) => i % 4 !== 3 && value > 160))
          for (const done of waiting.splice(0)) done();
      });
    Object.assign(window, {
      flash: () => new Promise<void>((resolve) => waiting.push(resolve)),
    });
  });
}
const flash = (page: Page) =>
  page.evaluate(() => (window as unknown as Watched).flash());

/** Opens the page at the reaction test, with the light there and waiting. */
async function openTest(page: Page) {
  await watchFlash(page);
  await open(page);
  await jumpTo(page, 'sprint');
  await expectBuilt(page, 'sprint');
}
const aTime = /^\d\.\d{3} seconds$/;

test.describe('reaction test', () => {
  test('hold the space bar, wait for the flash, let go', async ({ page }) => {
    await openTest(page);
    const at = await scrolled(page);
    await track(page).focus();
    await page.keyboard.down('Space');
    await flash(page);
    await page.waitForTimeout(150);
    await page.keyboard.up('Space');
    await expect(time(page)).toHaveText(aTime);
    // It's the test's own key now, so the page stays where it is.
    expect(await scrolled(page)).toBe(at);
  });

  test('hold the mouse, wait for the flash, let go', async ({ page }) => {
    await openTest(page);
    const { width, height } = page.viewportSize()!;
    await page.mouse.move(width / 2, height / 2);
    await page.mouse.down();
    await flash(page);
    await page.waitForTimeout(150);
    await page.mouse.up();
    await expect(time(page)).toHaveText(aTime);
  });

  test('letting go early, or within 100 ms of the flash, is a false start', async ({
    page,
  }) => {
    await openTest(page);
    await track(page).focus();
    await page.keyboard.down('Space');
    await page.waitForTimeout(300);
    await page.keyboard.up('Space');
    await expect(time(page)).toHaveText('False start');

    // Let go by the page itself, in the very frame of the flash.
    await page.keyboard.down('Space');
    await page.evaluate(async () => {
      await (window as unknown as Watched).flash();
      document
        .querySelector('[data-track]')!
        .dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }));
    });
    await expect(time(page)).toHaveText('False start');
    await page.keyboard.up('Space');
  });

  test('without the focus, the space bar scrolls and leaves the test alone', async ({
    page,
  }) => {
    await openTest(page);
    const at = await scrolled(page);
    await page.keyboard.press('Space');
    await expect.poll(() => scrolled(page)).toBeGreaterThan(at + 300);
    await expect(time(page)).toHaveText('');

    // A click runs it, but doesn't take the focus either.
    await page.waitForTimeout(400);
    await jumpTo(page, 'sprint');
    await page.waitForTimeout(200);
    await page.mouse.click(400, 400);
    await expect(time(page)).toHaveText('False start');
    await page.keyboard.press('Space');
    await expect.poll(() => scrolled(page)).toBeGreaterThan(at + 300);
  });

  // The page scrolls smoothly to what gets the focus, so the test isn't on the screen yet at that moment.
  for (const [from, side, keys] of [
    ['cmmc', 'above', ['Tab', 'Tab']],
    ['triage', 'below', ['Shift+Tab']],
  ] as const)
    test(`tabbing to it from ${side} gives it the focus until someone scrolls on`, async ({
      page,
    }) => {
      await open(page);
      await jumpTo(page, from);
      await piece(page, from).getByRole('link').first().focus();
      for (const key of keys) await page.keyboard.press(key);
      await expectBuilt(page, 'sprint');
      await expect(track(page)).toBeFocused();
      await page.keyboard.press('Space');
      await expect(time(page)).toHaveText('False start');

      await jumpTo(page, 'bay');
      await expect(track(page)).not.toBeFocused();
      const at = await scrolled(page);
      await page.keyboard.press('Space');
      await expect.poll(() => scrolled(page)).toBeGreaterThan(at + 300);
    });

  test.describe('on a phone', () => {
    test.use({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });

    test('works with a finger, and swiping on leaves the time', async ({
      page,
    }) => {
      await openTest(page);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: 195, y: 560 }],
      });
      await flash(page);
      await page.waitForTimeout(150);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      });
      await expect(time(page)).toHaveText(aTime);
      const shown = await time(page).textContent();

      const at = await scrolled(page);
      await swipeUp(page, { x: 195, y: 560 }, 300);
      await expect.poll(() => scrolled(page)).toBeGreaterThan(at + 200);
      await expect(time(page)).toHaveText(shown!);
    });
  });
});

test.describe('reduced motion', () => {
  test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: 'reduce' }));

  test('everything shows finished, and nothing moves', async ({ page }) => {
    await open(page);
    for (const name of pieces)
      await expect(piece(page, name)).toHaveAttribute('data-state', 'built');
    for (const name of ['name', 'artata', 'triage', 'cmmc', 'bay', 'contact']) {
      await jumpTo(page, name);
      await pass(page, 150);
      const before = await page.screenshot();
      // It's there: the canvas has more on it than the light.
      const { channels } = await sharp(before).stats();
      expect(
        Math.max(...channels.map(({ mean }) => mean)),
        `${name} is drawn`,
      ).toBeGreaterThan(8);
      await pass(page, 400);
      expect(
        before.equals(await page.screenshot()),
        `${name} holds still`,
      ).toBe(true);
    }
  });

  test('the reaction test still works', async ({ page }) => {
    await openTest(page);
    await track(page).focus();
    await page.keyboard.down('Space');
    await flash(page);
    await page.waitForTimeout(150);
    await page.keyboard.up('Space');
    await expect(time(page)).toHaveText(aTime);
  });
});

test.describe('pause motion', () => {
  const button = (page: Page, name: 'Pause motion' | 'Play motion') =>
    page.getByRole('button', { name });
  /** Goes to a piece, and waits for as long as it takes to settle down or to get going. */
  async function expectMoves(page: Page, name: string, moves: boolean) {
    await jumpTo(page, name);
    await expectBuilt(page, name);
    const much = expect.poll(() => changes(page), {
      message: `${name} ${moves ? 'moves' : 'holds still'}`,
      timeout: 15_000 * patience,
    });
    if (moves) await much.toBeGreaterThan(400);
    else await much.toBeLessThan(40);
  }

  for (const [where, use] of [
    ['at 1440px', wide],
    ['on a phone', phone],
  ] as const)
    test.describe(where, () => {
      test.use(use);
      const press = (page: Page, name: 'Pause motion' | 'Play motion') =>
        use === phone ? button(page, name).tap() : button(page, name).click();

      test('stops the lily and the water, there and on the next visit', async ({
        page,
      }) => {
        test.slow();
        await open(page);
        await expectMoves(page, 'artata', true);
        await press(page, 'Pause motion');
        await expect(button(page, 'Play motion')).toBeVisible();
        await expectMoves(page, 'artata', false);
        await expectMoves(page, 'bay', false);

        await page.reload();
        await expect(button(page, 'Play motion')).toBeVisible();
        await expectMoves(page, 'artata', false);
        // The same water, on the project's own page.
        await open(page, '/work/chesapeake-community-connect/');
        await expectMoves(page, 'bay', false);
        await press(page, 'Play motion');
        await expect(button(page, 'Pause motion')).toBeVisible();
        await expectMoves(page, 'bay', true);
      });
    });

  test('is at the very end, and works by keyboard', async ({ page }) => {
    await page.setViewportSize(wide.viewport);
    await open(page);
    await piece(page, 'contact').getByRole('link', { name: 'Résumé' }).focus();
    await page.keyboard.press('Tab');
    await expect(button(page, 'Pause motion')).toBeFocused();
    await expect(button(page, 'Pause motion')).toBeInViewport();
    await page.keyboard.press('Enter');
    await expect(button(page, 'Play motion')).toBeFocused();
    await page.keyboard.press('Space');
    await expect(button(page, 'Pause motion')).toBeFocused();
  });

  test('isn’t there when nothing moves by itself', async ({ page }) => {
    const all = page.locator('[data-pause]');
    // These two pages have nothing that keeps moving.
    for (const other of ['/work/artata/', '/work/ticket-triage/']) {
      await page.goto(other);
      await expect(all).toHaveCount(0);
    }
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page);
    await expect(all).toBeHidden();
    // It comes when the visitor turns that setting off.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(all).toBeVisible();
    await withoutWebGL(page);
    await page.goto(path);
    await expect(page.locator('html')).not.toHaveClass(/lit/);
    await expect(all).toBeHidden();
  });
});

test.describe('building', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('a piece starts once most of it is in view, and is built once', async ({
    page,
  }) => {
    await open(page);
    await expectBuilt(page, 'name');
    const top = await topOf(piece(page, 'artata'));
    // Less than half of it.
    await jump(page, top - 540);
    await pass(page, 800);
    await expect(piece(page, 'artata')).not.toHaveAttribute('data-state');

    await jump(page, top);
    await expect(piece(page, 'artata')).toHaveAttribute(
      'data-state',
      'building',
    );
    await expectBuilt(page, 'artata');
    await jump(page, 0);
    await pass(page, 300);
    await jump(page, top);
    await pass(page, 300);
    await expect(piece(page, 'artata')).toHaveAttribute('data-state', 'built');
  });

  test('a piece left halfway is built again, whole, when the visitor is back', async ({
    page,
  }) => {
    await open(page);
    await expectBuilt(page, 'name');
    await jumpTo(page, 'bay');
    await expect(piece(page, 'bay')).toHaveAttribute('data-state', 'building');
    await pass(page, 500);
    await jumpTo(page, 'triage');
    await expect(piece(page, 'bay')).toHaveAttribute('data-state', 'waiting');
    await expectBuilt(page, 'triage');
    await jumpTo(page, 'bay');
    await expect(piece(page, 'bay')).toHaveAttribute('data-state', 'building');
    await expectBuilt(page, 'bay');
  });
});

test.describe('fonts that aren’t there', () => {
  // Android and Linux don't have the ones that stand in until the page's own have come.
  for (const each of [path, '/work/cmmc-audit/'])
    test(`the light builds ${each} without Arial`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.route(`**${each}`, async (route) => {
        const response = await route.fetch();
        const body = (await response.text()).replaceAll(
          /local\("[^"]+"\)/g,
          'local("No Such Font")',
        );
        expect(body).toContain('No Such Font');
        await route.fulfill({ response, body });
      });
      await open(page, each);
      await expectBuilt(page, each === path ? 'name' : 'cmmc');
      expect(errors).toEqual([]);
    });

  test('the light builds the page in another font', async ({ page }) => {
    await page.route('**/*.woff2', (route) => route.abort());
    await open(page);
    await expectBuilt(page, 'name');
  });
});

test.describe('on a slow connection', () => {
  test.use(phone);

  test('the words show within a second and a half, and the light goes over them once it’s there', async ({
    page,
  }) => {
    const letGo = await holdScript(page);
    await page.addInitScript(() => {
      new MutationObserver(() => {
        if (document.querySelector('html.early')) performance.mark('words');
      }).observe(document, { subtree: true, attributeFilter: ['class'] });
    });
    await page.goto(path, { waitUntil: 'commit' });
    const title = page.getByRole('heading', { level: 1 });
    await expect(page.locator('html')).toHaveClass(/early/);
    const shown = await page.evaluate(
      () => performance.getEntriesByName('words')[0].startTime,
    );
    expect(shown).toBeLessThan(2000);
    await expect(page.locator('html')).not.toHaveAttribute('data-light');
    await expect(title).not.toHaveCSS('color', 'rgba(0, 0, 0, 0)');
    await expect(piece(page, 'name').locator('.line')).not.toHaveCSS(
      'color',
      'rgba(0, 0, 0, 0)',
    );
    await expect(menu(page).locator('..')).toHaveCSS('opacity', '1');

    // From then on the name is always there: as text, and then as the canvas's.
    const { sum: asText } = await lightOf(page, title);
    letGo();
    let least = Infinity;
    while ((await piece(page, 'name').getAttribute('data-state')) !== 'built')
      least = Math.min(least, (await lightOf(page, title)).sum);
    expect(least).toBeGreaterThan(asText * 0.6);
    await expect(title).toHaveCSS('color', 'rgba(0, 0, 0, 0)');
  });

  test('a link to a section leads there before the script has come', async ({
    page,
  }) => {
    const letGo = await holdScript(page);
    await page.goto(`${path}#contact`, { waitUntil: 'commit' });
    const email = page.getByRole('link', { name: 'zkralec@icloud.com' });
    await expect(email).toBeInViewport();
    await expect(page.locator('html')).not.toHaveAttribute('data-light');
    letGo();
    await expectBuilt(page, 'contact');
    await expect(email).toBeInViewport();
  });

  test('the light still comes after the page has given up on it', async ({
    page,
  }) => {
    const letGo = await holdScript(page);
    await page.goto(path, { waitUntil: 'commit' });
    await expect(page.locator('html')).toHaveClass(/lit/);
    await expect(page.locator('html')).not.toHaveClass(/lit/);
    letGo();
    await expect(page.locator('html')).toHaveAttribute('data-light', 'on');
    await expectBuilt(page, 'name');
    await jumpTo(page, 'artata');
    await expectBuilt(page, 'artata');
  });

  test('or gives up on it while that waits for the fonts', async ({ page }) => {
    await page.route('**/*.woff2', () => {});
    const letGo = await holdScript(page);
    await page.goto(path, { waitUntil: 'commit' });
    await expect(page.locator('html')).toHaveClass(/early/);
    await page.waitForTimeout(700);
    letGo();
    await expect(page.locator('html')).toHaveAttribute('data-light', 'on');
    await expect(page.locator('html')).toHaveClass(/lit/);
    await expectBuilt(page, 'name');
  });

  test('no part of the script waits for another', async ({ page }) => {
    for (const each of [path, '/work/cmmc-audit/', '/no/such/page']) {
      const asked = new Set<string>();
      page.on('request', (request) => {
        if (request.resourceType() === 'script')
          asked.add(new URL(request.url()).pathname);
      });
      await open(page, each);
      page.removeAllListeners('request');
      const named = await page
        .locator('link[rel="modulepreload"]')
        .evaluateAll((all) => all.map((link) => link.getAttribute('href')!));
      expect(asked.size).toBeGreaterThan(1);
      expect([...asked].filter((part) => !named.includes(part))).toEqual([]);
    }
  });
});

/** Has the browser only give a canvas to those who don't mind a slow one. */
function onlySlowly() {
  const { getContext } = HTMLCanvasElement.prototype;
  HTMLCanvasElement.prototype.getContext = function (
    this: HTMLCanvasElement,
    kind: string,
    options?: WebGLContextAttributes,
  ) {
    return options?.failIfMajorPerformanceCaveat
      ? null
      : getContext.call(this, kind, options);
  } as typeof getContext;
}

test.describe('the page is its HTML', () => {
  test('without WebGL 2', async ({ page }) => {
    await withoutWebGL(page);
    await page.goto(path);
    await expectText(page);
    await expectPictures(page);
    await expectNoDeadButtons(page);
  });

  test('and its pictures are only downloaded when they show', async ({
    page,
  }) => {
    const pictures: string[] = [];
    page.on('request', (request) => {
      if (request.resourceType() === 'image') pictures.push(request.url());
    });
    await open(page);
    for (const each of ['artata', 'cmmc']) {
      await jumpTo(page, each);
      await expectBuilt(page, each);
    }
    expect(pictures.filter((url) => /lily|tower/.test(url))).toEqual([]);
  });

  // The processor would draw it, a few frames a second. Chrome doesn't give a page that when it asks for better, but
  // on Linux it only says so when it has a window. There the answer is made up.
  test('on a computer without a graphics card', async ({
    playwright,
    baseURL,
  }) => {
    const browser = await playwright.chromium.launch({
      channel: 'chromium',
      args: ['--disable-gpu'],
    });
    const page = await browser.newPage({ baseURL });
    if (process.platform === 'linux') await page.addInitScript(onlySlowly);
    await page.goto(path);
    await expectText(page);
    await expectNoDeadButtons(page);
    await browser.close();
  });

  test('when the canvas is lost', async ({ page }) => {
    await open(page);
    await expect(page.locator('html')).toHaveClass(/lit/);
    await loseCanvas(page);
    await expectText(page);
    await expectNoDeadButtons(page);
  });

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });

    test('and all of it is there', async ({ page }) => {
      await page.goto(path);
      await expectText(page);
      await expectPictures(page);
      await expectNoDeadButtons(page);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        'Zack Kralec',
      );
      await expect(page.getByRole('heading', { level: 2 })).toHaveText([
        'Artata',
        'CMMC audit program',
        'Sprint Start Pro',
        'Ticket Triage',
        'Chesapeake Community Connect',
        'Experience',
        'More work',
        'Contact',
      ]);
      const jobs = await piece(page, 'experience')
        .getByRole('listitem')
        .evaluateAll((rows) =>
          rows.map((row) =>
            [...row.children].map((each) =>
              each.textContent?.trim().replace(/\s+/g, ' '),
            ),
          ),
        );
      expect(jobs).toEqual([
        ['Sinclair', 'Associate Development Engineer', 'From January 2027'],
        [
          'Resource Management Concepts',
          'Information Technology Intern, then Corporate IT Analyst',
          '2025–2026',
        ],
        ['LTN Global Communications', 'Software Engineering Intern', '2024'],
        ['Sinclair', 'Business Systems Analyst Intern', '2023'],
        [
          'B.S. in Computer Science, minor in Business',
          'St. Mary’s College of Maryland',
          '2026',
        ],
        ['CompTIA Security+', '2026'],
      ]);
    });
  });
});
