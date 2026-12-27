import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { contrast, readTokens } from '../src/lib/color';
import {
  complaints,
  drag,
  drawn,
  edges,
  face,
  ground,
  html,
  off,
  open,
  path,
  phone,
  rest,
  scrollTo,
  slabs,
  swipe,
  tab,
  wide,
  type Side,
  type Slab,
} from './two-sided';

// /lab/two-sided: a portfolio that is a slab with two sides. The front says what I built, the back has
// the machinery that runs it, and the page turns over in place.
const colors = readTokens(readFileSync('src/styles/two-sided.css', 'utf8'));
const scrolled = (page: Page) => page.evaluate(() => Math.round(scrollY));
/** Expects this side to be up, for the eye, the keyboard and the address. */
async function expectSide(page: Page, side: Side) {
  await expect(html(page)).toHaveAttribute('data-side', side);
  for (const slab of slabs) {
    const other = side === 'front' ? 'back' : 'front';
    await expect(face(page, side, slab)).not.toHaveAttribute('inert');
    await expect(face(page, other, slab)).toHaveAttribute('inert');
  }
  await expect(page).toHaveURL(side === 'back' ? /\?side=back/ : /^[^?]*$/);
}

test('it stays out of search, the sitemap and the home page', async ({
  page,
  request,
}) => {
  for (const file of ['/sitemap.xml', '/'])
    expect(await (await request.get(file)).text()).not.toContain('two-sided');
  await page.goto(path);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    'content',
    'noindex',
  );
});

test.describe('turning it over', () => {
  test.use({ viewport: wide });

  test('it opens on the front, and has nothing to complain about', async ({
    page,
  }) => {
    test.slow();
    const said = complaints(page);
    await open(page);
    await expectSide(page, 'front');
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: 'I build and ship software with AI.',
      }),
    ).toBeVisible();
    await expect(page.locator('canvas')).toBeVisible();
    await expect(page.locator('.film')).toHaveAttribute('aria-hidden', 'true');
    for (const slab of slabs)
      for (const share of [0.2, 0.9]) await scrollTo(page, slab, share);
    await tab(page, 'contact').click();
    await rest(page);
    for (const slab of [...slabs].reverse())
      for (const share of [0.9, 0.2]) await scrollTo(page, slab, share);
    expect(said).toEqual([]);
  });

  test('“Turn over” turns it in place, there and back', async ({ page }) => {
    await open(page);
    await scrollTo(page, 'ticket-triage', 0.3);
    const at = await scrolled(page);
    const status = page.getByRole('status');
    await expect(status).toBeEmpty();
    for (const [side, says] of [
      ['back', 'Turned over. This is the back, where the machinery is.'],
      ['front', 'Turned over. This is the front.'],
    ] as const) {
      await tab(page, 'ticket-triage').click();
      await expectSide(page, side);
      await expect(status).toHaveText(says);
      await rest(page);
      const other = side === 'front' ? 'back' : 'front';
      const title = (of: Side) =>
        face(page, of, 'ticket-triage').getByRole('heading', {
          level: 2,
          includeHidden: true,
        });
      await expect(title(side)).toBeVisible();
      await expect(title(other)).toBeHidden();
      expect(await scrolled(page)).toBe(at);
    }
  });

  test('every corner turns it, and so does its tab', async ({ page }) => {
    await open(page);
    const { left, right, top, bottom } = await edges(page);
    let side: Side = 'front';
    for (const [x, y, to] of [
      [right - 20, bottom - 20, left + 200],
      [left + 20, bottom - 20, right - 200],
      [right - 20, top + 20, left + 200],
      [left + 20, top + 20, right - 200],
    ]) {
      await drag(page, [x, y], [to, y + 30]);
      side = side === 'front' ? 'back' : 'front';
      await expectSide(page, side);
    }
    const pull = (await tab(page).boundingBox())!;
    const y = pull.y + pull.height / 2;
    await drag(page, [pull.x + 40, y], [left + 200, y]);
    await expectSide(page, 'back');
    expect(await scrolled(page)).toBe(0);
  });

  test('a short drag falls back, and a flick is enough', async ({ page }) => {
    await open(page);
    const { left, right, bottom } = await edges(page);
    const y = bottom - 20;
    await drag(page, [right - 20, y], [right - 120, y], { pause: 40 });
    await expectSide(page, 'front');
    const flick = { steps: 5, pause: 8 };
    await drag(page, [right - 20, y], [right - 320, y], flick);
    await expectSide(page, 'back');
    // The other way it was already going: nothing to turn.
    await drag(page, [left + 20, y], [left + 320, y], flick);
    await expectSide(page, 'front');
  });

  test('text can be selected, and dragging it turns nothing', async ({
    page,
  }) => {
    await open(page);
    const { x, y, width, height } = (await page.locator('h1').boundingBox())!;
    const selected = () =>
      page.evaluate(() => getSelection()!.toString().trim());
    await drag(page, [x + width / 2, y + height / 2], [x + 20, y + height / 2]);
    await expectSide(page, 'front');
    expect(await selected()).not.toBe('');
    await page.mouse.click(x + width / 2, y + height + 20);
    expect(await selected()).toBe('');
  });

  test('the keyboard reaches what is up, and turns it over', async ({
    page,
  }) => {
    await open(page);
    const focused = () =>
      page.evaluate(() =>
        document.activeElement!.textContent!.trim().replace(/\s+/g, ' '),
      );
    const tabs = async (count: number) => {
      const names: string[] = [];
      for (let i = 0; i < count; i++) {
        await page.keyboard.press('Tab');
        names.push(await focused());
      }
      return names;
    };
    expect(await tabs(6)).toEqual([
      'Skip to content',
      'Turn over',
      'Contact',
      'Resume',
      'Ticket Triage',
      'Turn over',
    ]);
    await tab(page).focus();
    await page.keyboard.press('Enter');
    await rest(page);
    await expectSide(page, 'back');
    expect(await focused()).toBe('Turn over');
    expect(await tabs(9)).toEqual([
      'main.py 120',
      'jobs.py 266',
      'jobs.py 359',
      'tool_routes.py 160',
      'jobs.py 266',
      'jobs.py 380',
      'personal-dot on GitHub',
      'Approve',
      'Turn over',
    ]);
    await page.keyboard.press('Space');
    await rest(page);
    await expectSide(page, 'front');
  });

  test('the address keeps the side, and a reload the place too', async ({
    page,
  }) => {
    await open(page, `${path}?side=back`);
    await expectSide(page, 'back');
    await scrollTo(page, 'ticket-triage', 0.5);
    const at = await scrolled(page);
    await page.reload();
    await drawn(page);
    await expectSide(page, 'back');
    expect(await scrolled(page)).toBe(at);
    await expect(
      face(page, 'back', 'ticket-triage').getByRole('heading'),
    ).toBeInViewport();
  });
});

test.describe('with a finger', () => {
  test.use({ viewport: phone, hasTouch: true, isMobile: true });

  test('a swipe turns it either way, and a swipe up scrolls', async ({
    page,
  }) => {
    await open(page);
    let side: Side = 'front';
    for (const [from, to] of [
      [300, 90],
      [90, 300],
      [90, 300],
      [300, 90],
    ]) {
      await swipe(page, [from, 400], [to, 420]);
      side = side === 'front' ? 'back' : 'front';
      await expectSide(page, side);
    }
    await swipe(page, [200, 400], [170, 402], { pause: 40 });
    await expectSide(page, 'front');
    expect(await scrolled(page)).toBe(0);
    await swipe(page, [200, 600], [190, 300]);
    await expectSide(page, 'front');
    expect(await scrolled(page)).toBeGreaterThan(100);
  });

  test('a tap on a link is a tap on a link', async ({ page }) => {
    await open(page);
    await page.locator('.hero .next a').tap();
    await expect(page).toHaveURL(/#ticket-triage$/);
    await expectSide(page, 'front');
  });
});

/** Which step, lines and ticket a machine is at. */
const machine = (page: Page, slab: Slab) =>
  page.evaluate((id) => {
    const at = (items: string) => {
      const list = [...document.querySelectorAll(`#${id} ${items}`)];
      return list.findIndex((item) => item.matches('[aria-current=step]'));
    };
    return {
      top: () => `step ${at('[data-steps] li') + 1}`,
      'ticket-triage': () =>
        `lines ${at('[data-answer]') + 1}, ticket ${at('[data-returned]') + 1}`,
      contact: () => `code ${at('[data-group]') + 1}`,
    }[id]();
  }, slab);

test.describe('the machines', () => {
  test.use({ viewport: wide });

  for (const [slab, expected] of [
    ['top', ['step 1', 'step 2', 'step 3']],
    [
      'ticket-triage',
      // Read, sorted, three times; the last one matches two rules and is asked about.
      [
        'lines 1, ticket 0',
        'lines 3, ticket 1',
        'lines 3, ticket 2',
        'lines 3, ticket 3',
        'lines 2, ticket 4',
      ],
    ],
    ['contact', ['code 1', 'code 2']],
  ] as const)
    test(`scrolling runs the one behind #${slab} forward, and backward the same way`, async ({
      page,
    }) => {
      test.slow();
      await open(page, `${path}?side=back`);
      const shares = Array.from({ length: 13 }, (_, i) => i / 12);
      const run = async (way: number[]) => {
        const seen: string[] = [];
        for (const share of way) {
          await scrollTo(page, slab, share);
          seen.push(await machine(page, slab));
        }
        return seen;
      };
      const forward = await run(shares);
      expect(await run(shares.toReversed())).toEqual(forward.toReversed());
      // In this order, whatever else comes between them.
      let next = 0;
      for (const seen of forward) if (seen === expected[next]) next++;
      expect(expected.slice(next), forward.join('; ')).toEqual([]);
    });

  test('step 3 waits for a person, and scrolling back takes the yes back', async ({
    page,
  }) => {
    test.slow();
    await open(page, `${path}?side=back`);
    const approve = page.getByRole('button', { name: 'Approve' });
    await expect(approve).toHaveAttribute('aria-pressed', 'false');
    await scrollTo(page, 'top', 1);
    expect(await machine(page, 'top')).toBe('step 3');
    await approve.click();
    await expect(approve).toHaveAttribute('aria-pressed', 'true');
    await rest(page);
    expect(await machine(page, 'top')).toBe('step 6');
    await scrollTo(page, 'top', 0.5);
    expect(await machine(page, 'top')).not.toBe('step 6');
    await scrollTo(page, 'top', 0);
    expect(await machine(page, 'top')).toBe('step 1');
    await expect(approve).toHaveAttribute('aria-pressed', 'false');
    await scrollTo(page, 'top', 1);
    expect(await machine(page, 'top')).toBe('step 3');
    await approve.focus();
    await page.keyboard.press('Enter');
    await rest(page);
    expect(await machine(page, 'top')).toBe('step 6');
  });

  test('the strip lies on the lines that the machine is at', async ({
    page,
  }) => {
    test.slow();
    await open(page, `${path}?side=back`);
    for (const [slab, items, shares] of [
      ['top', '[data-steps] li', [0, 0.4, 0.9]],
      ['ticket-triage', '[data-answer]', [0, 0.3, 1]],
      ['contact', '[data-group]', [0, 1]],
    ] as const)
      for (const share of shares) {
        await scrollTo(page, slab, share);
        for (const item of await page.locator(`#${slab} ${items}`).all()) {
          const current = (await item.getAttribute('aria-current')) === 'step';
          const color = await ground(page, (await item.boundingBox())!);
          expect(
            off(color, colors[current ? '--lit-mark' : '--lit-cotton']),
            `${slab} at ${share}: ${(await item.innerText()).slice(0, 24)} on ${color}`,
          ).toBeLessThan(24);
        }
      }
  });
});

type Printed = Map<
  HTMLCanvasElement,
  { letters: string; left: number; right: number; y: number }[]
>;
/** The words of the backs that are printed somewhere else than the page has them. */
function misprints() {
  const { sheets } = window as unknown as { sheets: Printed };
  const wrong: string[] = [];
  const range = document.createRange();
  for (const words of document.querySelectorAll('[data-words]')) {
    const { left, top } = words.getBoundingClientRect();
    const places: { letter: string; box: DOMRect }[] = [];
    const texts = document.createTreeWalker(words, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const text = texts.currentNode as Text;
      const parent = text.parentElement!;
      const shown = getComputedStyle(parent).getPropertyValue('--shown');
      if (shown.trim() === '0' || parent.closest('[data-moves]')) continue;
      for (const { index, 0: letter } of text.data.matchAll(/\S/g)) {
        range.setStart(text, index);
        range.setEnd(text, index + 1);
        const [box] = range.getClientRects();
        if (box) places.push({ letter, box });
      }
    }
    const all = places.map(({ letter }) => letter).join('');
    const print = [...sheets.values()].findLast(
      (sheet) => sheet.map(({ letters }) => letters).join('') === all,
    );
    if (!print) wrong.push(`${all.slice(0, 24)}… has no print`);
    let at = 0;
    for (const { letters, left: from, right: to, y } of print ?? []) {
      const { box: first } = places[at];
      const { box: last } = places[(at += letters.length) - 1];
      if (
        Math.abs(first.left - left - from) > 1 ||
        Math.abs(last.right - left - to) > 1.5 ||
        y < last.top - top ||
        y > last.bottom - top
      )
        wrong.push(letters);
    }
  }
  return wrong;
}

for (const [width, height] of [
  [1440, 900],
  [1024, 768],
  [390, 844],
  [320, 568],
])
  test.describe(`at ${width} by ${height} px`, () => {
    test.use({ viewport: { width, height } });

    // While it turns, parts can stand in front of the words: then they are a print on the solid.
    test('a back is printed with its words where the page has them', async ({
      page,
    }) => {
      test.slow();
      await page.addInitScript(() => {
        const sheets: Printed = new Map();
        Object.assign(window, { sheets });
        const { prototype } = CanvasRenderingContext2D;
        const write = prototype.fillText;
        prototype.fillText = function (text, x, y) {
          const words = sheets.get(this.canvas) ?? [];
          const { width: lead } = this.measureText(text.match(/^\s*/)![0]);
          sheets.set(this.canvas, [
            ...words,
            {
              letters: text.replace(/\s/g, ''),
              left: x + lead,
              right: x + this.measureText(text).width,
              y,
            },
          ]);
          write.call(this, text, x, y);
        };
      });
      await open(page, `${path}?side=back`);
      for (const slab of slabs)
        for (const share of [0.1, 0.6, 1]) {
          await scrollTo(page, slab, share);
          await expect
            .poll(() => page.evaluate(misprints), {
              message: `${slab} at ${share}`,
            })
            .toEqual([]);
        }
    });
  });

/**
 * What there is to see of words on a part, if that is a third of them or more. Where another part lies over
 * them they are cut: on up to three sides, or along its outline.
 */
function visiblePart(element: Element) {
  const { opacity, clipPath } = getComputedStyle(element);
  if (opacity !== '1' || clipPath.startsWith('polygon')) return null;
  const box = element.getBoundingClientRect();
  const [top, right = top, bottom = top, left = right] =
    clipPath === 'none'
      ? [0]
      : clipPath.slice('inset('.length, -1).split(' ').map(parseFloat);
  const part = {
    x: Math.max(0, box.left + left),
    y: Math.max(0, box.top + top),
    right: Math.min(innerWidth, box.right - right),
    bottom: Math.min(innerHeight, box.bottom - bottom),
  };
  const [width, height] = [part.right - part.x, part.bottom - part.y];
  if (width <= 0 || height <= 0) return null;
  if (width * height < (box.width * box.height) / 3) return null;
  return { x: part.x, y: part.y, width, height };
}

for (const viewport of [wide, phone])
  test.describe(`at ${viewport.width} px`, () => {
    test.use({ viewport });

    test('words on moving parts stay on their parts', async ({ page }) => {
      test.slow();
      await open(page, `${path}?side=back`);
      const parts: Record<string, string> = {
        approve: '--paper-pine',
        pointer: '--lit-cotton',
        ticket: '--lit-cotton',
        team: '--paper-clay',
        question: '--lit-mark',
        letter: '--lit-cotton',
        box: '--paper-clay',
      };
      const seen = new Set<string>();
      for (const slab of slabs)
        for (const share of [0, 0.25, 0.5, 0.7, 1]) {
          await scrollTo(page, slab, share);
          for (const label of await page
            .locator(`#${slab} [data-label]`)
            .all()) {
            const name = (await label.getAttribute('data-label'))!;
            const shown = await label.evaluate(visiblePart);
            if (!shown) continue;
            const kind = name.split('-')[0];
            seen.add(kind);
            const color = await ground(page, shown);
            expect(
              off(color, colors[parts[kind]]),
              `${name} at ${share} of ${slab}: on ${color}`,
            ).toBeLessThan(40);
          }
        }
      expect([...seen].sort()).toEqual(Object.keys(parts).sort());
    });

    test('“Turn over” stands out in the light of either side', async ({
      page,
    }) => {
      await open(page);
      for (const side of ['front', 'back'] as const) {
        await expectSide(page, side);
        const color = await ground(page, (await tab(page).boundingBox())!);
        expect(
          contrast(colors['--paper-ink'], color),
          `${side}: ${color}`,
        ).toBeGreaterThanOrEqual(4.5);
        await tab(page).click();
        await rest(page);
      }
    });
  });

// ---- without a scene ----

/** Expects the page as CSS draws it: whole, with its pictures, and with nothing that waits for a scene. */
async function expectDrawn(page: Page, side: Side) {
  await expect(html(page)).not.toHaveAttribute('data-canvas');
  await expect(html(page)).not.toHaveAttribute('data-live');
  for (const slab of slabs) {
    const up = face(page, side, slab);
    await up.scrollIntoViewIfNeeded();
    await expect(
      up.getByRole('heading', {
        level: slab === 'top' && side === 'front' ? 1 : 2,
      }),
    ).toBeVisible();
    const picture = up.locator('picture img').first();
    await expect(picture).toBeVisible();
    await expect
      .poll(() =>
        picture.evaluate((image) => (image as HTMLImageElement).naturalWidth),
      )
      .toBeGreaterThan(0);
  }
}
const scene = /\/_astro\/Scene\.astro_\w+\.[\w-]+\.js/;

for (const viewport of [wide, phone])
  test.describe(`without a scene at ${viewport.width} px`, () => {
    test.use({ viewport });

    test('without JavaScript both sides are there', async ({ browser }) => {
      const context = await browser.newContext({
        viewport,
        javaScriptEnabled: false,
      });
      const page = await context.newPage();
      await page.goto(path);
      for (const side of ['front', 'back'] as const)
        await expectDrawn(page, side);
      // There is nothing to press that would do nothing.
      await expect(tab(page)).toBeHidden();
      await expect(page.locator('[data-approve]')).toBeDisabled();
      await expect(
        page.getByText('Anything that writes stops at step 3'),
      ).toBeVisible();
      await expect(page.getByText('Scrolling turns the wheel')).toBeHidden();
      await context.close();
    });

    test('with reduced motion one side takes the place of the other, and no scene is fetched', async ({
      page,
    }) => {
      const fetched: string[] = [];
      page.on('request', (request) => {
        if (scene.test(request.url())) fetched.push(request.url());
      });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(path);
      await expectDrawn(page, 'front');
      await page
        .locator('#ticket-triage .stage')
        .evaluate((stage) =>
          stage.scrollIntoView({ block: 'start', behavior: 'instant' }),
        );
      await tab(page, 'ticket-triage').click();
      await expectSide(page, 'back');
      await expect(
        face(page, 'back', 'ticket-triage').getByRole('heading'),
      ).toBeInViewport();
      await expectDrawn(page, 'back');
      // Only a short fade, and nothing goes anywhere.
      const change = await face(page, 'back').evaluate((element) => {
        const { transitionProperty, transitionDuration, transform } =
          getComputedStyle(element);
        return { transitionProperty, transitionDuration, transform };
      });
      expect(change.transitionProperty).toMatch(/^opacity/);
      expect(parseFloat(change.transitionDuration)).toBeLessThanOrEqual(0.2);
      expect(change.transform).toBe('none');
      expect(fetched).toEqual([]);

      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await drawn(page);
      await expectSide(page, 'back');
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await expectDrawn(page, 'back');
    });

    for (const [without, before] of [
      [
        'WebGL',
        (page: Page) =>
          page.addInitScript(() => {
            HTMLCanvasElement.prototype.getContext = () => null;
          }),
      ],
      [
        'the script of the scene',
        (page: Page) => page.route(scene, (route) => route.abort()),
      ],
    ] as const)
      test(`without ${without} it is complete and still turns over`, async ({
        page,
      }) => {
        await before(page);
        await page.goto(path);
        await expect(html(page)).not.toHaveAttribute('data-live');
        await expectDrawn(page, 'front');
        await tab(page, 'contact').click();
        await expectSide(page, 'back');
        await expectDrawn(page, 'back');
      });
  });

/**
 * Lines of text that leave their slab, their card or the part they are on, and lines that run into another
 * one. Each line counts as high as its small letters, whatever its line height is.
 */
const misplaced = (page: Page) =>
  page.evaluate(() => {
    interface Line {
      text: string;
      element: Element;
      left: number;
      right: number;
      top: number;
      bottom: number;
    }
    const wrong: string[] = [];
    // These take turns in one place. The others do on a phone, as long as a machine goes through them.
    const turns = `[data-returned]${innerWidth < 962 ? ', [data-steps] li, [data-answer], [data-group]' : ''}`;
    const range = document.createRange();
    for (const side of document.querySelectorAll('[data-face]')) {
      if (getComputedStyle(side).visibility === 'hidden') continue;
      const slab = side.getBoundingClientRect();
      const lines: Line[] = [];
      const walker = document.createTreeWalker(side, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const element = node.parentElement!;
        if (!node.textContent!.trim()) continue;
        if (element.closest('.sr-only')) continue;
        const { fontSize, display } = getComputedStyle(element);
        if (display === 'none') continue;
        range.selectNodeContents(node);
        for (const box of range.getClientRects()) {
          if (box.width < 1) continue;
          const middle = (box.top + box.bottom) / 2;
          const half = parseFloat(fontSize) * 0.27;
          lines.push({
            text: node.textContent!.trim().slice(0, 24),
            element,
            left: box.left,
            right: box.right,
            top: middle - half,
            bottom: middle + half,
          });
        }
      }
      const size = `${innerWidth} x ${innerHeight}`;
      const still: Line[] = [];
      for (const line of lines) {
        const { element } = line;
        // Parts pass over each other and over the slab's edge, but words stay on their part.
        const part = element.closest('[data-moves], .card, .asked, .stop');
        if (!part) still.push(line);
        const card = element.closest('.steps, .code, .parts');
        const { left, right } = (part ?? card ?? side).getBoundingClientRect();
        const { top, bottom } = part?.getBoundingClientRect() ?? slab;
        if (
          line.left < left - 1 ||
          line.right > right + 1 ||
          line.top < top ||
          line.bottom > bottom
        )
          wrong.push(`${size}: “${line.text}” leaves its place`);
      }
      still.forEach((a, i) => {
        for (const b of still.slice(i + 1)) {
          if (a.element === b.element) continue;
          const [one, other] = [a, b].map(({ element }) =>
            element.closest(turns),
          );
          if (one && other && one !== other) continue;
          if (
            a.left < b.right - 1 &&
            b.left < a.right - 1 &&
            a.top < b.bottom &&
            b.top < a.bottom
          )
            wrong.push(`${size}: “${a.text}” runs into “${b.text}”`);
        }
      });
    }
    return wrong;
  });

for (const still of [true, false])
  test(`text keeps to its place in every window, ${still ? 'where nothing moves' : 'as it is laid out for a scene'}`, async ({
    page,
  }) => {
    test.slow();
    if (still) await page.emulateMedia({ reducedMotion: 'reduce' });
    // Never comes, so everything stays where the stylesheet puts it.
    else await page.route(scene, () => {});
    for (const side of ['front', 'back'] as const) {
      await page.goto(side === 'back' ? `${path}?side=back` : path);
      await page.evaluate(() => document.fonts.ready);
      for (const [width, height] of [
        [320, 568],
        [360, 640],
        [390, 664],
        [390, 844],
        [430, 932],
        [768, 1024],
        [961, 700],
        [962, 622],
        [1024, 768],
        [1180, 700],
        [1280, 720],
        [1440, 900],
        [1920, 1080],
        [2560, 1300],
      ]) {
        await page.setViewportSize({ width, height });
        await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth - innerWidth,
          ),
        ).toBeLessThanOrEqual(0);
        expect.soft(await misplaced(page), side).toEqual([]);
      }
    }
  });

test.describe('when the scene goes', () => {
  test.use({ viewport: wide });

  test('a lost context leaves the drawing, and it comes back', async ({
    page,
  }) => {
    await open(page, `${path}?side=back`);
    await scrollTo(page, 'ticket-triage', 0.5);
    const lose = await page.evaluateHandle(() =>
      document
        .querySelector('canvas')!
        .getContext('webgl2')!
        .getExtension('WEBGL_lose_context')!,
    );
    await lose.evaluate((extension) => extension.loseContext());
    await expect(html(page)).not.toHaveAttribute('data-canvas');
    await expect(
      face(page, 'back', 'ticket-triage').getByRole('heading'),
    ).toBeInViewport();
    await expectSide(page, 'back');
    await lose.evaluate((extension) => extension.restoreContext());
    await drawn(page);
    await expect(
      face(page, 'back', 'ticket-triage').getByRole('heading'),
    ).toBeInViewport();
  });

  /** Lets the page draw only every `interval` milliseconds or so. */
  const slowFrames = (page: Page, interval: number) =>
    page.addInitScript((least) => {
      const next = window.requestAnimationFrame.bind(window);
      let last = 0;
      window.requestAnimationFrame = (callback) =>
        next(function frame(now) {
          if (now - last < least) return void next(frame);
          last = now;
          callback(now);
        });
    }, interval);
  const turnAgainAndAgain = async (page: Page, times: number) => {
    for (let i = 0; i < times; i++) {
      await tab(page).evaluate((button) => (button as HTMLElement).click());
      await page.waitForTimeout(700);
    }
  };

  test('a device too slow for it keeps the drawing', async ({ page }) => {
    await slowFrames(page, 95);
    await page.goto(path);
    await drawn(page);
    await turnAgainAndAgain(page, 10);
    await expect(html(page)).not.toHaveAttribute('data-live');
    const side = (await html(page).getAttribute('data-side')) as Side;
    await expectDrawn(page, side);
  });

  test('a phone held to 30 frames a second keeps it, as sharp as it was', async ({
    page,
  }) => {
    await slowFrames(page, 28);
    await page.goto(path);
    await drawn(page);
    const canvas = page.locator('canvas');
    const width = () =>
      canvas.evaluate((element) => (element as HTMLCanvasElement).width);
    const first = await width();
    await turnAgainAndAgain(page, 5);
    await expect(html(page)).toHaveAttribute('data-canvas', '');
    expect(await width()).toBe(first);
  });

  test('another shape of window gets another slab', async ({ page }) => {
    const said = complaints(page);
    await open(page);
    for (const size of [phone, wide, { width: 1024, height: 768 }]) {
      await page.setViewportSize(size);
      await expect(html(page)).toHaveAttribute('data-canvas', '');
      await rest(page);
      await drawn(page);
      await expect(page.locator('canvas')).toHaveCount(1);
    }
    expect(said).toEqual([]);
  });
});

// ---- what it costs ----

test('the scene is fetched after the first picture has painted', async ({
  page,
}) => {
  let released = 0;
  const early: string[] = [];
  page.on('request', (request) => {
    if (!released && scene.test(request.url())) early.push(request.url());
  });
  await page.route(/loop-front-[wt]\.[\w-]+\.avif/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    released = Date.now();
    await route.continue();
  });
  await page.goto(path, { waitUntil: 'commit' });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await drawn(page);
  expect(released).toBeGreaterThan(0);
  expect(early).toEqual([]);
  const { painted, started } = await page.evaluate((source) => {
    const file = new RegExp(source);
    return {
      painted: performance.getEntriesByName('first-contentful-paint')[0]
        .startTime,
      started: performance
        .getEntriesByType('resource')
        .find(({ name }) => file.test(name))!.startTime,
    };
  }, scene.source);
  expect(started).toBeGreaterThan(painted);
});

test('nothing shifts, on either side, from the first paint to the last slab and back', async ({
  page,
}) => {
  test.slow();
  await page.addInitScript(() => {
    const kept = window as unknown as { shifted: number };
    kept.shifted = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const { value, hadRecentInput } = entry as PerformanceEntry & {
          value: number;
          hadRecentInput: boolean;
        };
        if (!hadRecentInput) kept.shifted += value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await open(page);
  for (const side of ['front', 'back'] as const) {
    if (side === 'back') await tab(page).click();
    await rest(page);
    for (const slab of [...slabs, ...slabs.toReversed()])
      await scrollTo(page, slab, 0.5);
  }
  // CLAUDE.md's budget.
  expect(
    await page.evaluate(
      () => (window as unknown as { shifted: number }).shifted,
    ),
  ).toBeLessThan(0.05);
});

test('its scripts are 250 KB or less, and it has no models', async ({
  page,
}) => {
  const files = new Map<string, string>();
  page.on('request', (request) =>
    files.set(request.url(), request.resourceType()),
  );
  await open(page);
  for (const slab of slabs) await scrollTo(page, slab, 0.5);
  const scripts = [...files.keys()].filter((url) => url.endsWith('.js'));
  // The page, the scene, and the worker that makes the paper's grain.
  expect(scripts.some((url) => scene.test(url))).toBe(true);
  expect(scripts.some((url) => url.includes('worker'))).toBe(true);
  let size = 0;
  for (const url of scripts)
    size += gzipSync(await (await page.request.get(url)).body()).length;
  expect(size).toBeLessThan(250_000);
  expect([...new Set(files.values())].sort()).toEqual([
    'document',
    'font',
    'image',
    'script',
    'stylesheet',
  ]);
});

test('it draws nothing while nothing moves', async ({ page }) => {
  await open(page, `${path}?side=back`);
  await page.evaluate(() => {
    const counted = window as unknown as { frames: number };
    counted.frames = 0;
    const { clear } = WebGL2RenderingContext.prototype;
    WebGL2RenderingContext.prototype.clear = function (mask) {
      counted.frames++;
      clear.call(this, mask);
    };
  });
  const frames = () =>
    page.evaluate(() => (window as unknown as { frames: number }).frames);
  await page.waitForTimeout(800);
  expect(await frames()).toBe(0);
  // Nor for a mouse, as long as there is nothing to take under it.
  await page.mouse.move(600, 300);
  await page.mouse.move(700, 420, { steps: 5 });
  await page.waitForTimeout(200);
  expect(await frames()).toBe(0);
  await page.mouse.wheel(0, 120);
  await expect.poll(frames).toBeGreaterThan(3);
  await rest(page);
  const before = await frames();
  await page.waitForTimeout(600);
  expect(await frames()).toBe(before);
});
