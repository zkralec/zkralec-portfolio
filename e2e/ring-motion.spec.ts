import { expect, test, type Page } from '@playwright/test';
import {
  polar,
  probeParticles,
  readParticles,
  ringOfLine,
  rings,
  watchedParticles,
  watchParticles,
  type Snapshot,
} from './particles';

// How the rings move, read from the shader itself: they stay circles, they only ever turn forward,
// and each turns as one piece. The pointer's push is the one thing that may bend them.
const pages = {
  'the home page': '/',
  'the Unroll study': '/lab/hero-depth/?version=unroll',
};
/** CSS pixels. The canvas has whole pixels, so on a hero 690.3 tall everything is off by up to 0.3. */
const HAIR = 0.5;

const canvas = (page: Page) => page.locator('#top canvas');
const TAU = Math.PI * 2;
/** An angle's difference from another, the short way around. */
const turn = (from: number, to: number) => {
  const by = (to - from) % TAU;
  return by > Math.PI ? by - TAU : by < -Math.PI ? by + TAU : by;
};

/** Opens a page with its load-in done: after a lost context it starts from the finished picture. */
async function openFinished(page: Page, path: string) {
  await probeParticles(page);
  await page.goto(path);
  await page.evaluate(() => document.fonts.ready);
  await expect(canvas(page)).toBeVisible();
  const context = await canvas(page).evaluateHandle((element) =>
    (element as HTMLCanvasElement)
      .getContext('webgl2')!
      .getExtension('WEBGL_lose_context')!,
  );
  await context.evaluate((extension) => extension.loseContext());
  await expect(canvas(page).and(page.locator(':visible'))).toHaveCount(0);
  await context.evaluate((extension) => extension.restoreContext());
  await expect(canvas(page)).toBeVisible();
}

/** How far each line and star is from the circle it belongs on, in CSS pixels. */
const offCircle = (seen: Snapshot) =>
  (['lines', 'stars'] as const).flatMap((set) =>
    Array.from({ length: polar[set].count }, (_, i) =>
      Math.abs(seen[set][i * 2] - polar[set].rest[i * 2] * seen.radius),
    ),
  );
const most = (values: number[]) =>
  values.reduce((max, value) => Math.max(max, value), 0);

for (const [name, path] of Object.entries(pages)) {
  test.describe(name, () => {
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [768, 1024],
      [1440, 900],
    ])
      test(`the rings are circles at rest and stay circles at ${width}×${height}`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height });
        await openFinished(page, path);
        expect(most(offCircle(await readParticles(page)))).toBeLessThan(HAIR);
        await page.waitForTimeout(3000);
        expect(most(offCircle(await readParticles(page)))).toBeLessThan(HAIR);
      });

    test('nothing goes backwards, in the load-in or after it', async ({
      page,
    }) => {
      test.slow();
      await probeParticles(page);
      await page.goto(path, { waitUntil: 'commit' });
      await watchParticles(page);
      await expect(canvas(page)).toBeVisible();
      // The load-in takes nine seconds, and the rings four more to reach full speed.
      await page.waitForTimeout(14_000);
      const { frames, backward, worst } = await watchedParticles(page);
      expect(frames).toBeGreaterThan(100);
      expect(worst).toBeLessThan(0.05);
      expect(backward).toBe(0);
    });

    test('each ring turns as one piece, so the spacing along it stays', async ({
      page,
    }) => {
      await openFinished(page, path);
      await page.waitForTimeout(1000);
      const one = await readParticles(page);
      await page.waitForTimeout(4000);
      const two = await readParticles(page);
      const least = rings.map(() => Infinity);
      const largest = rings.map(() => -Infinity);
      const note = (ring: number, by: number) => {
        least[ring] = Math.min(least[ring], by);
        largest[ring] = Math.max(largest[ring], by);
      };
      for (let i = 0; i < polar.lines.count; i++)
        note(ringOfLine[i], turn(one.lines[i * 2 + 1], two.lines[i * 2 + 1]));
      for (let i = 0; i < polar.stars.count; i++)
        note(polar.ring[i], turn(one.stars[i * 2 + 1], two.stars[i * 2 + 1]));
      rings.forEach(({ outer }, ring) => {
        expect(least[ring], `ring ${ring} turns`).toBeGreaterThan(0);
        const strayed = (largest[ring] - least[ring]) * outer * one.radius;
        expect(strayed, `ring ${ring} holds its spacing`).toBeLessThan(0.1);
      });
    });

    test('the pointer bends the rings only near it, and they close again', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openFinished(page, path);
      const box = (await canvas(page).boundingBox())!;
      const middle = rings[0].inner;
      const { radius } = await readParticles(page);
      // On the innermost ring, straight to the right of the disc's center.
      const at = {
        x: box.x + box.width / 2 + (middle + 0.03) * radius,
        y: box.y + box.height / 2,
      };
      await page.mouse.move(at.x - 40, at.y);
      await page.mouse.move(at.x, at.y, { steps: 5 });
      await page.waitForTimeout(500);
      const pushed = await readParticles(page);
      const off = offCircle(pushed);
      expect(most(off)).toBeGreaterThan(5);
      const far = off.filter((_, i) => {
        const [set, k] =
          i < polar.lines.count
            ? [polar.lines, i]
            : [polar.stars, i - polar.lines.count];
        const [r, angle] = set.rest.subarray(k * 2, k * 2 + 2);
        return (
          Math.hypot(r * Math.sin(angle) - middle - 0.03, r * Math.cos(angle)) *
            radius >
          400
        );
      });
      expect(far.length).toBeGreaterThan(100_000);
      expect(most(far)).toBeLessThan(HAIR);

      await page.waitForTimeout(8000);
      expect(most(offCircle(await readParticles(page)))).toBeLessThan(HAIR);
    });
  });
}
