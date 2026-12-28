import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// /lab/print: one lily, printed in resin as the page scrolls. A prototype, reachable by URL only.

const layers = JSON.parse(
  readFileSync('src/assets/lab/print/layers.json', 'utf8'),
) as { total: number; layerHeight: number };
const last = String(layers.total);

const layer = (page: Page) => page.locator('[data-print-layer]');
/** Scrolls to a share of the page, the way a script may: by setting the position. */
const scrollTo = (page: Page, share: number) =>
  page.evaluate((share) => {
    const reach = document.documentElement.scrollHeight - innerHeight;
    window.scrollTo({ top: reach * share, behavior: 'instant' });
  }, share);

/** The layer the readout shows once it has held still for ten frames: it counts up to its value. */
function settledLayer(page: Page) {
  return page.evaluate(async () => {
    const readout = document.querySelector('[data-print-layer]')!;
    let last = '';
    let still = 0;
    while (still < 10) {
      await new Promise(requestAnimationFrame);
      still = readout.textContent === last ? still + 1 : 0;
      last = readout.textContent!;
    }
    return Number(last);
  });
}

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/lab/print/');
  await expect(page.locator('[data-print]')).toHaveAttribute('data-print-ready', '', { timeout: 30_000 }); // prettier-ignore
  return errors;
}

test('the page says two things and counts layers, and search engines are told to stay away', async ({
  page,
}) => {
  await page.goto('/lab/print/');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex'); // prettier-ignore
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.locator('h1')).toHaveText('Artata');
  // Everything a reader can see as text: the name, the line and the readout.
  const text = await page.locator('main').evaluate((main) => {
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    const words: string[] = [];
    while (walker.nextNode()) {
      const parent = walker.currentNode.parentElement!;
      if (parent.closest('noscript, script, style')) continue;
      const word = walker.currentNode.textContent!.trim();
      if (word) words.push(word);
    }
    return words.join(' ').replace(/\s+/g, ' ');
  });
  expect(text).toMatch(
    new RegExp(
      `^Artata Give it a spreadsheet and every row becomes one glowing particle\\. Layer \\d{4} / ${last} [\\d.]+ mm$`,
    ),
  );
  await expect(page.locator('canvas')).toHaveAttribute('aria-hidden', 'true');
});

test('scrolling prints the lily and scrolling back unprints it', async ({
  page,
}) => {
  const errors = await open(page);
  const main = page.locator('[data-print]');
  await expect(layer(page)).toHaveText('0000');
  await expect(main).toHaveAttribute('data-print-stage', 'idle');

  await scrollTo(page, 0.4);
  await expect(main).toHaveAttribute('data-print-stage', 'print');
  const middle = await settledLayer(page);
  expect(middle).toBeGreaterThan(800);
  expect(middle).toBeLessThan(1300);
  await expect(page.locator('[data-print-height]')).toHaveText(
    (middle * layers.layerHeight).toFixed(2),
  );

  await scrollTo(page, 1);
  await expect(layer(page)).toHaveText(last);
  await expect(main).toHaveAttribute('data-print-stage', 'lily');

  await scrollTo(page, 0.4);
  await expect(layer(page)).toHaveText(String(middle).padStart(4, '0'));
  await scrollTo(page, 0);
  await expect(layer(page)).toHaveText('0000');
  expect(errors).toEqual([]);
});

test('the scene draws: the printer at the top, an orange lily at the bottom', async ({
  page,
}) => {
  await open(page);
  /** The share of the screen's pixels that are clearly orange. */
  const orange = async () => {
    const { data, width, height } = await page
      .screenshot()
      .then(async (png) => {
        return page.evaluate(async (base64) => {
          const image = new Image();
          image.src = `data:image/png;base64,${base64}`;
          await image.decode();
          const canvas = new OffscreenCanvas(image.width, image.height);
          const context = canvas.getContext('2d')!;
          context.drawImage(image, 0, 0);
          const { data, width, height } = context.getImageData(0, 0, image.width, image.height); // prettier-ignore
          return {
            data: [...data.filter((_, k) => k % 16 < 4)],
            width,
            height,
          };
        }, png.toString('base64'));
      });
    let count = 0;
    for (let k = 0; k < data.length; k += 4)
      if (data[k]! > 150 && data[k + 1]! > 40 && data[k + 1]! < data[k]! * 0.8 && data[k + 2]! < data[k]! * 0.45) count++; // prettier-ignore
    return count / (width * height) * 4; // prettier-ignore
  };
  expect(await orange()).toBeLessThan(0.01);
  await scrollTo(page, 1);
  await expect(page.locator('[data-print]')).toHaveAttribute('data-print-stage', 'lily'); // prettier-ignore
  await expect.poll(orange).toBeGreaterThan(0.04);
});

test('native scroll only: the wheel and the keyboard scroll the page, and nothing listens for the wheel', async ({
  page,
}) => {
  await open(page);
  await page.mouse.move(400, 300);
  await page.mouse.wheel(0, 500);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(500);
  await page.keyboard.press('PageDown');
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(900);

  const cdp = await page.context().newCDPSession(page);
  for (const expression of ['window', 'document']) {
    const { result } = await cdp.send('Runtime.evaluate', { expression });
    const { listeners } = await cdp.send('DOMDebugger.getEventListeners', {
      objectId: result.objectId!,
      depth: -1,
      pierce: true,
    });
    expect(
      listeners.filter(({ type }) =>
        ['wheel', 'mousewheel', 'DOMMouseScroll', 'touchmove'].includes(type),
      ),
    ).toEqual([]);
  }
  const fixed = await page.evaluate(() => ({
    html: getComputedStyle(document.documentElement).overflowY,
    body: getComputedStyle(document.body).overflowY,
    snap: getComputedStyle(document.documentElement).scrollSnapType,
  }));
  expect(fixed.html).not.toBe('hidden');
  expect(fixed.body).not.toBe('hidden');
  expect(fixed.snap).toBe('none');
});

test('the finished lily turns with a drag and from the keyboard', async ({
  page,
}) => {
  await open(page);
  await scrollTo(page, 1);
  await expect(page.locator('[data-print]')).toHaveAttribute('data-print-stage', 'lily'); // prettier-ignore
  const turn = page.getByRole('slider', { name: 'Turn the lily' });
  await expect(turn).toHaveValue('0');
  await page.mouse.move(700, 400);
  await page.mouse.down();
  await page.mouse.move(900, 400, { steps: 8 });
  await page.mouse.up();
  expect(Number(await turn.inputValue())).toBeGreaterThan(60);
  // A drag turns the lily and leaves the page where it was.
  const at = await page.evaluate(() => scrollY);
  await turn.focus();
  await page.keyboard.press('ArrowLeft');
  expect(Number(await turn.inputValue())).toBeLessThan(92);
  expect(await page.evaluate(() => scrollY)).toBe(at);
});

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('the finished lily is shown, and two buttons step through the print', async ({
    page,
  }) => {
    await open(page);
    const main = page.locator('[data-print]');
    await expect(main).toHaveAttribute('data-print-stage', 'lily');
    await expect(layer(page)).toHaveText(last);
    // No track to scroll through: the print does not play.
    expect(
      await page.evaluate(
        () => document.documentElement.scrollHeight - innerHeight,
      ),
    ).toBe(0);

    const earlier = page.getByRole('button', { name: 'Earlier in the print' });
    const later = page.getByRole('button', { name: 'Later in the print' });
    await expect(later).toBeDisabled();
    const seen: number[] = [];
    while (await earlier.isEnabled()) {
      await earlier.click();
      // The still frame is drawn, and the readout written, on the next frame.
      await page.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(done)),
          ),
      );
      seen.push(Number(await layer(page).textContent()));
    }
    // From the finished print back to the empty machine, never forwards.
    expect(seen.length).toBeGreaterThan(8);
    expect(seen.at(-1)).toBe(0);
    expect(seen).toEqual([...seen].sort((a, b) => b - a));
    await expect(main).toHaveAttribute('data-print-stage', 'idle');
    await later.click();
    await expect(main).toHaveAttribute('data-print-stage', 'print');
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the words and a picture of the lily are there, and nothing to scroll through', async ({
    page,
  }) => {
    await page.goto('/lab/print/');
    await expect(page.locator('h1')).toHaveText('Artata');
    await expect(page.locator('.print-poster')).toBeVisible();
    await expect(layer(page)).toHaveText(last);
    await expect(page.locator('.print-track')).toBeHidden();
    await expect(page.locator('.print-controls')).toBeHidden();
  });
});
