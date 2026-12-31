import { expect, test, type Locator, type Page } from '@playwright/test';
import sharp from 'sharp';
import {
  expectBuilt,
  follow,
  jumpTo,
  lightOf,
  open,
  phone,
  scrolled,
  wide,
  withoutWebGL,
} from './light';

// The screenshots on the project pages. The light builds each, draws a line around one part of it and lights up
// that part's caption. It goes to another when the visitor points at that, taps it or gets to its caption.
interface Shot {
  /** The piece it's in. */
  name: string;
  title: string;
  captions: string[];
  original: string;
  /** What color it's in here: whether red or blue is the strongest. */
  tone: 'red' | 'blue';
}
const pages: Record<string, Shot[]> = {
  '/work/cmmc-audit/': [
    {
      name: 'shot-1',
      title: 'Findings screen',
      captions: [
        '342 programs and services on one computer',
        'Why each one is allowed',
        'An exception for just this computer',
      ],
      original: '/images/cmmc-findings-detail.png',
      tone: 'red',
    },
    {
      name: 'shot-2',
      title: 'Bulk review screen',
      captions: [
        'Windows services waiting for a decision, Xbox included',
        'Filter to find the ones that match',
        'One decision covers them all',
      ],
      original: '/images/cmmc-bulk-review.png',
      tone: 'red',
    },
  ],
  '/work/ticket-triage/': [
    {
      // With the title, at the top.
      name: 'triage',
      title: 'A recommended team',
      captions: [
        'The sentence that decided it',
        'The team that should get it',
        'The reason, in one line',
      ],
      original: '/images/ticket-triage-team.webp',
      tone: 'blue',
    },
    {
      name: 'shot-1',
      title: 'Conflicting evidence',
      captions: [
        'Two teams, each with evidence',
        'The question that would settle it',
      ],
      original: '/images/ticket-triage-conflict.webp',
      tone: 'blue',
    },
    {
      name: 'shot-2',
      title: 'Not enough evidence',
      captions: [
        'It asks instead of guessing',
        'This ticket has no description',
      ],
      original: '/images/ticket-triage-question.webp',
      tone: 'blue',
    },
  ],
};

const shotIn = (page: Page, name: string) => {
  // The one at the top of a page is in the same piece as the title.
  const figure = page.locator(
    `[data-piece='${name}']:is(.shot), [data-piece='${name}'] .shot`,
  );
  return {
    figure,
    frame: figure.locator('.frame'),
    marks: figure.locator('.mark'),
    captions: figure.locator('.spot'),
  };
};
type Parts = ReturnType<typeof shotIn>;

const does = (frame: Locator, what: string | RegExp, timeout?: number) =>
  expect(frame).toHaveAttribute('data-does', what, { timeout });
/** Brings one to the middle of the screen, built, with the light at the first thing it points out. */
async function show(page: Page, { name }: Shot) {
  const parts = shotIn(page, name);
  await jumpTo(page, name);
  await parts.frame.evaluate((element) =>
    element.scrollIntoView({ block: 'center', behavior: 'instant' }),
  );
  await expectBuilt(page, name);
  await does(parts.frame, /^(points|rests) at 1$/);
  return parts;
}
const middleOf = async (element: Locator) => {
  const { x, y, width, height } = (await element.boundingBox())!;
  return { x: x + width / 2, y: y + height / 2 };
};
/** Somewhere on the page that's nothing to do with a picture. */
const aside = async (page: Page) => {
  const { width, height } = page.viewportSize()!;
  await page.mouse.move(width - 4, height - 4);
};
/** Expects one of the captions to be the current one, for the eye and for assistive technology. */
async function expectCurrent({ captions }: Parts, i: number) {
  for (const [k, caption] of (await captions.all()).entries())
    if (k === i) {
      await expect(caption).toHaveAttribute('aria-current', 'true');
      await expect(caption).toHaveCSS('text-decoration-line', 'none');
    } else {
      await expect(caption).not.toHaveAttribute('aria-current');
      // It's one that can be used, and looks like it.
      await expect(caption).toHaveCSS('text-decoration-line', 'underline');
    }
}

for (const [path, shots] of Object.entries(pages))
  test.describe(path, () => {
    test.describe('by mouse', () => {
      test.use(wide);

      for (const shot of shots) {
        test(`${shot.title}: the light draws it, points out one spot, and goes to another when the visitor points there`, async ({
          page,
        }) => {
          test.slow();
          await open(page, path);
          const parts = await show(page, shot);
          await expect(parts.captions).toHaveText(shot.captions);
          await expect(parts.marks).toHaveCount(shot.captions.length);
          await expectCurrent(parts, 0);
          // Once nobody needs it dim, all of it is there: dark, whatever the screen was, and in one color.
          await does(parts.frame, 'rests at 1');
          await page.waitForTimeout(900);
          const whole = await lightOf(page, parts.frame);
          expect(whole.sum / 3).toBeLessThan(110);
          const [red, , blue] = whole.color;
          expect(shot.tone === 'red' ? red - blue : blue - red).toBeGreaterThan(
            4,
          );

          const last = shot.captions.length - 1;
          const to = await middleOf(parts.marks.nth(last));
          await page.mouse.move(to.x, to.y);
          await does(parts.frame, `points at ${last + 1}`);
          await expectCurrent(parts, last);
          await expect
            .poll(async () => (await lightOf(page, parts.frame)).sum)
            .toBeLessThan(whole.sum * 0.86);
          const spot = await lightOf(page, parts.marks.nth(last));

          await aside(page);
          await does(parts.frame, `rests at ${last + 1}`);
          await expect
            .poll(async () => (await lightOf(page, parts.frame)).sum)
            .toBeGreaterThan(whole.sum * 0.95);
          // What it was about was as bright the whole time.
          const after = await lightOf(page, parts.marks.nth(last));
          expect(Math.abs(after.sum - spot.sum)).toBeLessThan(spot.sum * 0.06);
        });

        test(`${shot.title}: a caption brings it there too, and it never goes on by itself`, async ({
          page,
        }) => {
          await open(page, path);
          const parts = await show(page, shot);
          const to = await middleOf(parts.captions.nth(1));
          await page.mouse.move(to.x, to.y);
          await does(parts.frame, 'points at 2');
          await expectCurrent(parts, 1);
          await aside(page);
          await does(parts.frame, 'rests at 2');

          const diary = await follow(parts.frame);
          // A mouse that's only passing over one doesn't count.
          const by = await middleOf(parts.marks.nth(0));
          await page.mouse.move(by.x, by.y);
          await aside(page);
          await page.waitForTimeout(3000);
          expect((await diary()).map(({ does }) => does)).toEqual([
            'rests at 2',
          ]);
        });
      }
    });

    test.describe('by keyboard', () => {
      test.use(wide);

      for (const shot of shots)
        test(`${shot.title}: the captions lead the light, and it opens in full size`, async ({
          page,
        }) => {
          await open(page, path);
          const parts = shotIn(page, shot.name);
          await parts.captions.first().focus();
          await expectBuilt(page, shot.name);
          for (const [i, caption] of shot.captions.entries()) {
            const focused = page.locator(':focus');
            await expect(focused).toHaveAccessibleName(caption);
            await expect(focused).toBeInViewport();
            await does(parts.frame, `points at ${i + 1}`);
            await expectCurrent(parts, i);
            await page.keyboard.press('Tab');
          }
          const link = page.locator(':focus');
          await expect(link).toHaveAccessibleName(
            `Open full size (${shot.title})`,
          );
          await expect(link).toHaveAttribute('href', shot.original);
          await does(parts.frame, `rests at ${shot.captions.length}`);

          await page.keyboard.press('Enter');
          await expect(page).toHaveURL(shot.original);
          const width = await page
            .locator('img')
            .evaluate((image: HTMLImageElement) => image.naturalWidth);
          expect(width).toBeGreaterThan(1200);
          await page.goBack();
          await expect(page.getByRole('heading', { level: 1 })).toBeAttached();
        });
    });

    test.describe('on a phone', () => {
      test.use(phone);

      for (const shot of shots)
        test(`${shot.title}: a tap on a spot or a caption sends it there, and it stays`, async ({
          page,
        }) => {
          test.slow();
          await open(page, path);
          const parts = await show(page, shot);
          const { frame, marks, captions } = parts;
          // It has its own, narrower picture, from edge to edge and with every spot in it.
          const image = frame.locator('img');
          const [src, natural] = await image.evaluate(
            (each: HTMLImageElement) => [each.currentSrc, each.naturalWidth],
          );
          expect(src).toMatch(/-small\.avif$/);
          const { x, width } = (await frame.boundingBox())!;
          expect([Math.round(x), Math.round(width)]).toEqual([0, 390]);
          // One px here is less than two of the original's, so its text is large enough to read.
          expect(natural).toBeLessThan(2 * width);
          for (const mark of await marks.all()) {
            const box = (await mark.boundingBox())!;
            expect(box.width).toBeGreaterThan(80);
            expect(box.height).toBeGreaterThan(12);
          }

          await marks.nth(1).tap();
          await does(frame, 'points at 2');
          await expectCurrent(parts, 1);
          // A while later all of it is bright again, and the light is where it was.
          await does(frame, 'rests at 2', 8000);
          await captions.first().tap();
          await does(frame, 'points at 1');
          await expectCurrent(parts, 0);
        });

      test('a swipe over one only scrolls, and two fingers zoom in on it', async ({
        page,
      }) => {
        test.slow();
        await open(page, path);
        const { frame, marks } = await show(page, shots[0]);
        await does(frame, 'rests at 1');
        const diary = await follow(frame);
        const { x, y } = await middleOf(marks.nth(1));
        const cdp = await page.context().newCDPSession(page);
        const at = await scrolled(page);
        await cdp.send('Input.synthesizeScrollGesture', {
          x,
          y,
          yDistance: -120,
          gestureSourceType: 'touch',
          speed: 1600,
        });
        await expect.poll(() => scrolled(page)).toBeGreaterThan(at + 80);
        expect((await diary()).map(({ does }) => does)).toEqual(['rests at 1']);

        await cdp.send('Input.synthesizePinchGesture', {
          x: 195,
          y: 400,
          scaleFactor: 2,
          gestureSourceType: 'touch',
        });
        await expect
          .poll(() => page.evaluate(() => visualViewport!.scale))
          .toBeGreaterThan(1.7);
      });
    });

    test.describe('on a phone held sideways', () => {
      test.use({ ...phone, viewport: { width: 844, height: 390 } });

      test('each is beside its captions, so both are on the screen', async ({
        page,
      }) => {
        await open(page, path);
        for (const shot of shots) {
          const { frame, captions } = shotIn(page, shot.name);
          const { x, width } = (await frame.boundingBox())!;
          expect(width).toBeGreaterThan(300);
          expect(x + width).toBeLessThanOrEqual(844);
          for (const caption of await captions.all()) {
            await caption.scrollIntoViewIfNeeded();
            const box = (await caption.boundingBox())!;
            expect(box.x + box.width).toBeLessThan(x);
            await expect(frame).toBeInViewport({ ratio: 0.5 });
          }
        }
      });
    });

    test.describe('with reduced motion', () => {
      test.use({ ...wide, reducedMotion: 'reduce' });

      test('the first spot has its line from the start, and another gets it at once', async ({
        page,
      }) => {
        await open(page, path);
        for (const shot of shots) {
          const parts = shotIn(page, shot.name);
          await does(parts.frame, 'rests at 1');
          // Away from where the last one was, which can be on this one once the page has scrolled.
          await aside(page);
          await parts.frame.scrollIntoViewIfNeeded();
          const diary = await follow(parts.frame);
          await parts.captions.nth(1).click();
          await does(parts.frame, 'points at 2');
          // It never draws, it's just there.
          expect((await diary()).map(({ does }) => does)).toEqual([
            'rests at 1',
            'points at 2',
          ]);
        }
      });

      test('there’s no line around anything before its picture is there', async ({
        page,
      }) => {
        let arrive = () => {};
        const arrives = new Promise<void>((resolve) => {
          arrive = resolve;
        });
        await page.route(/\/work\/shots\/.*\.avif$/, async (route) => {
          await arrives;
          await route.continue();
        });
        await page.goto(path, { waitUntil: 'commit' });
        await expect(page.locator('html')).toHaveAttribute('data-light', 'on');
        const { frame, marks } = shotIn(page, shots[0].name);
        await frame.scrollIntoViewIfNeeded();
        await does(frame, 'rests at 1');
        /** The brightest there is on the left side of the first spot's line, which the light isn't near. */
        const line = async () => {
          const { x, y, height } = (await marks.first().boundingBox())!;
          const clip = {
            x: x - 11,
            y: y + height / 2 - 4,
            width: 6,
            height: 8,
          };
          const { channels } = await sharp(
            await page.screenshot({ clip }),
          ).stats();
          return Math.max(...channels.map(({ max }) => max));
        };
        await page.waitForTimeout(300);
        expect(await line()).toBeLessThan(60);
        arrive();
        await expect.poll(line).toBeGreaterThan(150);
      });
    });

    test.describe('without the canvas', () => {
      test.use(wide);

      async function expectStill(page: Page) {
        for (const shot of shots) {
          const { figure, frame, marks, captions } = shotIn(page, shot.name);
          await expect(captions).toHaveText(shot.captions);
          for (const caption of await captions.all())
            await expect(caption).toBeDisabled();
          // Everything they're about has a line around it.
          for (const mark of await marks.all())
            await expect(mark).toHaveCSS('outline-style', 'solid');
          await expect(frame.locator('img')).toHaveCSS('filter', /url/);
          await expect(figure.getByRole('link')).toHaveAttribute(
            'href',
            shot.original,
          );
        }
      }
      test('each shows whole in the project’s color, with all its spots outlined', async ({
        page,
      }) => {
        await withoutWebGL(page);
        await page.goto(path);
        await expect(page.locator('html')).not.toHaveClass(/lit/);
        await expectStill(page);
      });

      test.describe('or JavaScript', () => {
        test.use({ javaScriptEnabled: false });

        test('the same', async ({ page }) => {
          await page.goto(path);
          await expectStill(page);
        });
      });
    });
  });
