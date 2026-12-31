import { expect, test, type Locator, type Page } from '@playwright/test';
import sharp from 'sharp';
import {
  type Entry,
  expectBuilt,
  follow,
  home,
  jumpTo,
  open,
  pass,
  phone,
  piece,
  wide,
} from './light';
import { patience } from './machine';

// The three pieces of the home page with something to play with: the CMMC audit program's tower, Ticket Triage's
// tickets, and Chessie in the Chesapeake Bay. By mouse, by touch and by keyboard.

/** Opens the page at a piece, once the light has built it. */
async function openAt(page: Page, name: string) {
  await open(page);
  await jumpTo(page, name);
  await expectBuilt(page, name);
}
const didOf = (entries: Entry[]) => entries.map(({ does }) => does);
/** On an iPhone every click says that it comes from a mouse, whatever pressed. */
const asOnAnIPhone = (page: Page) =>
  page.addInitScript(() => {
    const { prototype } = PointerEvent;
    const { get } = Object.getOwnPropertyDescriptor(prototype, 'pointerType')!;
    Object.defineProperty(prototype, 'pointerType', {
      get(this: PointerEvent) {
        return this.type === 'click' ? 'mouse' : (get!.call(this) as string);
      },
    });
  });

test.describe('the CMMC audit program’s tower', () => {
  const tower = (page: Page) => page.locator('[data-tower]');
  const button = (page: Page) =>
    page.getByRole('button', { name: 'Put the next computer to bed' });
  const said = (page: Page) => piece(page, 'cmmc').getByRole('status');
  const everyone = (page: Page, does: string) =>
    expect(tower(page)).toHaveAttribute(
      'data-does',
      Array(5).fill(does).join(' '),
      { timeout: 10_000 * patience },
    );
  /** The top computer's eyes, on the screen: the first bright white there is, from the roof down. */
  async function eyes(page: Page) {
    const box = (await button(page).boundingBox())!;
    const { data, info } = await sharp(await page.screenshot({ clip: box }))
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const first = data.findIndex(
      (_, i) =>
        i % 3 === 0 && Math.min(data[i], data[i + 1], data[i + 2]) > 225,
    );
    expect(first, 'someone’s eyes are bright').toBeGreaterThan(-1);
    const spot = first / 3;
    const scale = box.width / info.width;
    return {
      x: box.x + (spot % info.width) * scale,
      y: box.y + Math.floor(spot / info.width) * scale + 3,
    };
  }

  test.describe('by keyboard', () => {
    test.use(wide);

    test('every press puts one to bed, until everyone’s asleep', async ({
      page,
    }) => {
      test.slow();
      await openAt(page, 'cmmc');
      await everyone(page, 'watches');
      await button(page).focus();
      for (const left of ['4', '3', '2', '1']) {
        await page.keyboard.press('Enter');
        await expect(said(page)).toHaveText(`${left} still up`);
      }
      await page.keyboard.press('Space');
      await expect(said(page)).toHaveText('Everyone’s asleep');
      await everyone(page, 'sleeps');
    });
  });

  test.describe('by mouse', () => {
    test.use(wide);

    test('a click on one puts that one to bed, and nobody else', async ({
      page,
    }) => {
      await openAt(page, 'cmmc');
      await everyone(page, 'watches');
      const { x, y } = await eyes(page);
      await page.mouse.click(x, y);
      await expect(tower(page)).toHaveAttribute(
        'data-does',
        'sleeps watches watches watches watches',
      );
      await expect(said(page)).toHaveText('4 still up');
    });

    test('they hide from a light that rushes at them, and peek within half a second', async ({
      page,
    }) => {
      await openAt(page, 'cmmc');
      await everyone(page, 'watches');
      const box = (await button(page).boundingBox())!;
      const middle = box.y + box.height / 2;
      await page.mouse.move(box.x + box.width + 30, middle);
      await pass(page, 1200);
      const { read } = await follow(tower(page));
      // Right across the tower at once: the light has to hurry after it.
      await page.mouse.move(box.x + 60, middle);
      await expect(tower(page)).toHaveAttribute('data-does', /hides/);
      await everyone(page, 'watches');

      const entries = await read();
      const hid = entries[0].does
        .split(' ')
        .map((_, i) =>
          entries.map(({ does, at }) => ({ does: does.split(' ')[i], at })),
        )
        .filter((own) => own.some(({ does }) => does === 'hides'));
      expect(hid.length).toBeGreaterThan(0);
      for (const own of hid) {
        const down = own.findIndex(({ does }) => does === 'hides');
        const next = own.slice(down).find(({ does }) => does !== 'hides')!;
        expect(next.does).toBe('peeks');
        // A little more than half a second: by the clock, a frame or two late.
        expect(next.at - own[down].at).toBeLessThan(650);
      }
    });

    test('a slow light doesn’t scare them', async ({ page }) => {
      await openAt(page, 'cmmc');
      await everyone(page, 'watches');
      const box = (await button(page).boundingBox())!;
      const middle = box.y + box.height / 2;
      await page.mouse.move(box.x + box.width + 30, middle);
      await pass(page, 1200);
      const { read } = await follow(tower(page));
      const steps = 90;
      for (let i = 0; i <= steps; i++) {
        await page.mouse.move(
          box.x + box.width + 30 - (i / steps) * (box.width - 30),
          middle,
        );
        await pass(page, 18);
      }
      expect(didOf(await read()).filter((each) => /hides/.test(each))).toEqual(
        [],
      );
    });
  });

  test.describe('on a phone', () => {
    test.use(phone);

    test('a tap on one puts it to bed', async ({ page }) => {
      await openAt(page, 'cmmc');
      await everyone(page, 'watches');
      const { x, y } = await eyes(page);
      await page.touchscreen.tap(x, y);
      await expect(tower(page)).toHaveAttribute('data-does', /^sleeps/);
      await expect(said(page)).toHaveText('4 still up');
    });

    test('a tap on an empty window sends the light there, and they hide', async ({
      page,
    }) => {
      await asOnAnIPhone(page);
      await openAt(page, 'cmmc');
      await everyone(page, 'watches');
      // From where it rests, the light has to go all the way across. On a slow computer it can be past them between
      // one frame and the next, so then there's another try, once it's back.
      const box = (await button(page).boundingBox())!;
      await expect(async () => {
        await page.touchscreen.tap(
          box.x + box.width * 0.2,
          box.y + box.height * 0.5,
        );
        await expect(tower(page)).toHaveAttribute('data-does', /hides/, {
          timeout: 1500 * patience,
        });
      }).toPass();
      await everyone(page, 'watches');
    });

    test('two fingers zoom in on it', async ({ page }) => {
      await openAt(page, 'cmmc');
      const box = (await button(page).boundingBox())!;
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.synthesizePinchGesture', {
        x: box.x + box.width / 2,
        y: box.y + box.height / 2,
        scaleFactor: 2,
        gestureSourceType: 'touch',
      });
      await expect
        .poll(() => page.evaluate(() => visualViewport!.scale))
        .toBeGreaterThan(1.7);
    });
  });

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });

    test('there’s a picture of it', async ({ page }) => {
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 844 });
        await page.goto(home);
        const still = tower(page).locator('img');
        await still.scrollIntoViewIfNeeded();
        await expect(still).toBeVisible();
        await expect(still).toHaveAttribute('alt', '');
        await expect(button(page)).toBeHidden();
      }
    });
  });
});

test.describe('Ticket Triage’s tickets', () => {
  /** The first ticket's three ways, and what the project's own rules make of each. */
  const ways = [
    ['Everyone on the office Wi-Fi', 'Network Operations'],
    ['Only my managed laptop', 'Endpoint Support'],
    ['My cat', 'Are other users on the same network affected?'],
  ] as const;
  const scene = (page: Page) => page.locator('[data-scene][data-on]');
  const swap = (page: Page) =>
    scene(page).getByRole('button', { name: /swap/ });
  const next = (page: Page) =>
    page.getByRole('button', { name: 'Next ticket' });
  const heard = (page: Page) => piece(page, 'triage').getByRole('status');
  const answer = (page: Page) =>
    scene(page).locator('[data-team], [data-asks]');

  /** Expects one way to be all there is to see, with its answer. */
  async function expectWay(page: Page, i: number) {
    const [who, result] = ways[i];
    await expect(scene(page)).toHaveCount(1);
    await expect(swap(page)).toHaveAccessibleName(`${who}, swap`);
    await expect(scene(page).locator('[data-says]').first()).toHaveText(
      new RegExp(`^${who}.*can’t connect to the VPN\\.$`),
    );
    await expect(answer(page)).toHaveCount(1);
    await expect(answer(page)).toContainText(result);
  }

  test.describe('by keyboard', () => {
    test.use(wide);

    test('the first ticket’s opening words swap, and with them who gets it', async ({
      page,
    }) => {
      test.slow();
      await openAt(page, 'triage');
      await expectWay(page, 0);
      await swap(page).focus();
      for (const i of [1, 2, 0]) {
        await page.keyboard.press('Enter');
        await expectWay(page, i);
        // Whatever the words are now, someone with a keyboard is still on them.
        await expect(swap(page)).toBeFocused();
        const [who, result] = ways[i];
        await expect(heard(page)).toHaveText(
          new RegExp(
            `^${who} can’t connect to the VPN\\..* ${
              i === 2
                ? `It asks: ${result.replace('?', '\\?')}`
                : `That goes to ${result}\\.`
            }$`,
          ),
        );
      }
    });

    test('“Next ticket” goes through all four and back to the office Wi-Fi', async ({
      page,
    }) => {
      test.slow();
      await openAt(page, 'triage');
      await next(page).focus();
      for (const result of [
        'That goes to Endpoint Support.',
        'It asks: Are other users on the same network affected?',
        'That goes to Identity & Access.',
        'That goes to Network Operations.',
      ]) {
        await page.keyboard.press('Enter');
        await expect(heard(page)).toContainText(result);
        await expect(next(page)).toBeFocused();
      }
      await expectWay(page, 0);
    });
  });

  test.describe('by mouse', () => {
    test.use(wide);

    test('a click swaps the words, and they look like it', async ({ page }) => {
      test.slow();
      await openAt(page, 'triage');
      await expect(swap(page)).toHaveCSS('cursor', 'pointer');
      await expect(swap(page).locator('svg')).toBeVisible();
      // The light rests there, as the line under them.
      const under = await swap(page).evaluate((element) => {
        const { left, right, bottom } = element.getBoundingClientRect();
        return { x: left, y: bottom - 8, width: right - left, height: 20 };
      });
      const brightness = async () => {
        const { channels } = await sharp(
          await page.screenshot({ clip: under }),
        ).stats();
        return Math.min(...channels.slice(0, 3).map(({ max }) => max));
      };
      await expect.poll(brightness).toBeGreaterThan(230);

      for (const i of [1, 2, 0]) {
        await swap(page).click();
        await expectWay(page, i);
        await expect(heard(page)).toContainText(ways[i][1]);
      }
    });
  });

  test.describe('on a phone', () => {
    test.use(phone);

    test('a tap swaps the words, and there’s room for a finger', async ({
      page,
    }) => {
      test.slow();
      await openAt(page, 'triage');
      for (const i of [1, 2, 0]) {
        const { x, y, width, height } = (await swap(page).boundingBox())!;
        // A little under the words still counts.
        await page.touchscreen.tap(x + width / 2, y + height / 2 + 19);
        await expectWay(page, i);
        await expect(heard(page)).toContainText(ways[i][1]);
      }
    });
  });

  for (const [width, height] of [
    [844, 390],
    [667, 375],
  ])
    test.describe(`on a phone held sideways, ${width} by ${height}`, () => {
      test.use({ ...phone, viewport: { width, height } });

      test('all of it fits on the screen, whatever the ticket says', async ({
        page,
      }) => {
        test.slow();
        await openAt(page, 'triage');
        const box = (await piece(page, 'triage').boundingBox())!;
        expect(Math.abs(box.y)).toBeLessThan(1);
        expect(box.height).toBeLessThanOrEqual(height);
        for (let i = 0; i < 4; i++) {
          if (i > 0) {
            await next(page).tap();
            await expect(heard(page)).toContainText(/That goes to|It asks/);
          }
          const parts = scene(page).locator(
            '[data-says], [data-team], [data-asks]',
          );
          expect(await parts.count()).toBe(4);
          for (const part of [...(await parts.all()), next(page)])
            await expect(part).toBeInViewport({ ratio: 1 });
        }
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBe(width);
      });
    });

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });

    test('the first ticket is there, with nothing to tap', async ({ page }) => {
      await page.goto(home);
      await expect(scene(page)).toHaveCount(1);
      await expect(scene(page)).toContainText(ways[0][0]);
      await expect(answer(page)).toContainText(ways[0][1]);
      const words = scene(page).getByRole('button', { name: ways[0][0] });
      await expect(words).toBeDisabled();
      await expect(words.locator('svg')).toBeHidden();
      await expect(next(page)).toBeHidden();
      for (const other of await page
        .locator('[data-scene]:not([data-on])')
        .all())
        await expect(other).toBeHidden();
    });
  });
});

test.describe('Chessie', () => {
  const bay = (page: Page) => piece(page, 'bay');
  const water = (page: Page) =>
    page.getByRole('button', { name: 'Call Chessie' });
  const said = (page: Page) => bay(page).getByRole('status');
  /** Open water in the middle of the Bay, on the screen. */
  async function middle(water: Locator) {
    const { x, y, width, height } = (await water.boundingBox())!;
    return { x: x + width * 0.69, y: y + height * 0.6 };
  }
  const expectDoes = (page: Page, does: string) =>
    expect(bay(page)).toHaveAttribute('data-does', does, {
      timeout: 15_000 * patience,
    });

  test.describe('first', () => {
    test.use(wide);

    test('five places pass, one by one and in under three seconds, and then it comes up', async ({
      page,
    }) => {
      await open(page);
      const { read, now } = await follow(bay(page));
      await jumpTo(page, 'bay');
      await expectBuilt(page, 'bay');
      await expectDoes(page, 'up');
      const entries = await read();
      const did = didOf(entries).filter(Boolean);
      expect(did).toEqual([
        '0 passed',
        '1 passed',
        '2 passed',
        '3 passed',
        '4 passed',
        'under',
        'up',
      ]);
      const at = (does: string) =>
        entries.find((entry) => entry.does === does)!.at;
      expect(at('under') - at('0 passed')).toBeLessThan(3000);
      // And it stays up for at least five seconds.
      await pass(page, at('up') + 5000 - (await now()));
      expect(await bay(page).getAttribute('data-does')).toBe('up');
    });
  });

  test.describe('by keyboard', () => {
    test.use(wide);

    test('a press calls it, and it balances the light and flips it back', async ({
      page,
    }) => {
      test.slow();
      await openAt(page, 'bay');
      await expectDoes(page, 'up');
      const { read } = await follow(bay(page));
      await water(page).focus();
      await page.keyboard.press('Enter');
      await expect(said(page)).toHaveText('Here comes Chessie');
      await expect(said(page)).toHaveText(
        'Chessie balances the light on its nose',
        { timeout: 15_000 * patience },
      );
      await expect(said(page)).toHaveText('and flips it back to you', {
        timeout: 15_000 * patience,
      });
      const did = didOf(await read());
      expect(did.indexOf('leaps')).toBeGreaterThan(-1);
      expect(did.indexOf('balances')).toBeGreaterThan(did.indexOf('leaps'));
    });
  });

  test.describe('by mouse', () => {
    test.use(wide);

    test('it chases the light, leaps, and balances it once that holds still', async ({
      page,
    }) => {
      test.slow();
      await openAt(page, 'bay');
      await expectDoes(page, 'up');
      const { x, y } = await middle(water(page));
      // Round and round until it does.
      const does = () => bay(page).getAttribute('data-does');
      for (let i = 0; (await does()) !== 'leaps'; i++) {
        expect(i).toBeLessThan(600);
        await page.mouse.move(
          x + Math.cos(i / 9) * 26,
          y + Math.sin(i / 9) * 60,
        );
        await pass(page, 16);
      }
      await page.mouse.move(x, y);
      await expectDoes(page, 'balances');
      await expectDoes(page, 'up');
    });
  });

  test.describe('on a phone', () => {
    test.use(phone);

    test('a tap on the water does the same', async ({ page }) => {
      test.slow();
      await asOnAnIPhone(page);
      await openAt(page, 'bay');
      await expectDoes(page, 'up');
      const { x, y } = await middle(water(page));
      await page.touchscreen.tap(x, y);
      await expectDoes(page, 'leaps');
      await expectDoes(page, 'balances');
      await expectDoes(page, 'up');
      await expect(said(page)).toHaveText('and flips it back to you');
    });

    // Held sideways the Bay is less high, and Chessie is just as large.
    for (const { held, viewport, most } of [
      { held: 'upright', viewport: phone.viewport, most: 0.33 },
      { held: 'sideways', viewport: { width: 844, height: 390 }, most: 0.45 },
    ])
      test.describe(`held ${held}`, () => {
        test.use({ viewport });

        test('most of the Bay shows while it’s up', async ({ page }) => {
          await openAt(page, 'bay');
          await expectDoes(page, 'up');
          const clip = (await bay(page).locator('[data-bay]').boundingBox())!;
          /** What's nearly white: Chessie, and the check marks, which stay. The Bay is purple. */
          const pale = async () => {
            const { data, info } = await sharp(await page.screenshot({ clip }))
              .removeAlpha()
              .raw()
              .toBuffer({ resolveWithObject: true });
            return Array.from({ length: info.height }, (_, y) =>
              Array.from({ length: info.width }, (_, x) => {
                const from = 3 * (y * info.width + x);
                const color = [...data.subarray(from, from + 3)];
                const [low, high] = [Math.min(...color), Math.max(...color)];
                return high > 130 && high - low < 0.2 * high;
              }),
            );
          };
          await pass(page, 2500);
          const up = await pale();
          await expectDoes(page, 'under');
          await pass(page, 700);
          const gone = await pale();
          const rows = [...up.keys()].filter(
            (y) => up[y].filter((is, x) => is && !gone[y][x]).length > 3,
          );
          const share = (rows[rows.length - 1] - rows[0]) / up.length;
          expect(share).toBeGreaterThan(0.12);
          expect(share).toBeLessThan(most);
        });
      });
  });

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });

    test('the Bay is there, with all five places passed', async ({ page }) => {
      await page.goto(home);
      await expect(bay(page).locator('[data-check]')).toHaveCount(5);
      for (const check of await bay(page).locator('[data-check]').all())
        await expect(check).toBeVisible();
      await expect(water(page)).toBeHidden();
    });
  });
});

test.describe('with reduced motion', () => {
  test.use({ ...wide, contextOptions: { reducedMotion: 'reduce' } });

  test('each of them still answers, at once', async ({ page }) => {
    await open(page);
    const press = async (name: string, label: string | RegExp) => {
      await jumpTo(page, name);
      await piece(page, name).getByRole('button', { name: label }).focus();
      await page.keyboard.press('Enter');
    };
    const said = (name: string) => piece(page, name).getByRole('status');

    await press('cmmc', 'Put the next computer to bed');
    await expect(said('cmmc')).toHaveText('4 still up');
    await press('triage', /swap/);
    await expect(said('triage')).toContainText('Endpoint Support');

    await jumpTo(page, 'bay');
    const before = await page.screenshot();
    await press('bay', 'Call Chessie');
    await pass(page, 200);
    const after = await page.screenshot();
    expect(before.equals(after), 'Chessie is somewhere else').toBe(false);
    await pass(page, 300);
    expect(after.equals(await page.screenshot()), 'and holds still').toBe(true);
  });
});
