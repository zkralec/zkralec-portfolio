import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';
import { menu, open, phone, piece, wide } from './light';
import { patience } from './machine';
import { caseStudies } from './work';

// What holds for the whole site: what search engines and shared links get, its files, its links and the older ones
// that lead here, the page for an address without one, and that the browser owns the scroll.
const site = 'https://www.zkralec.dev';
const works = caseStudies.map((slug) => `/work/${slug}/`);
/** What anyone can find. */
const shown = ['/', ...works];
/** And what nothing leads to. */
const hidden = ['/styleguide/', '/no/such/page'];

const meta = (page: Page, name: string) =>
  page
    .locator(`meta[name="${name}"], meta[property="${name}"]`)
    .getAttribute('content');

test.describe('search engines and shared links', () => {
  test('the home page says who and what', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle('Zack Kralec, software developer');
    const about = (await meta(page, 'description'))!;
    expect(about).toMatch(/^I make useful software that’s fun to use\. .+/);
    // Longer ones get cut off in search results.
    expect(about.length).toBeLessThan(161);
    const person = JSON.parse(
      (await page
        .locator('script[type="application/ld+json"]')
        .textContent()) as string,
    ) as Record<string, unknown>;
    expect(person).toMatchObject({
      '@type': 'Person',
      name: 'Zack Kralec',
      jobTitle: 'Software developer',
      url: `${site}/`,
    });
  });

  test('every page has its own title, and the same picture for where it’s shared', async ({
    page,
    request,
  }) => {
    const titles = new Set<string>();
    for (const path of shown) {
      await page.goto(path);
      const title = await page.title();
      titles.add(title);
      if (path !== '/') expect(title).toMatch(/^.+ \| Zack Kralec$/);
      expect(await meta(page, 'og:title')).toBe(title);
      expect(await meta(page, 'og:description')).toBe(
        await meta(page, 'description'),
      );
      expect(await meta(page, 'og:url')).toBe(`${site}${path}`);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        'href',
        `${site}${path}`,
      );
      expect(await meta(page, 'og:image')).toBe(
        `${site}/images/social-preview.png`,
      );
      expect(await meta(page, 'og:image:alt')).toContain('Zack Kralec');
      expect(await meta(page, 'twitter:card')).toBe('summary_large_image');
    }
    expect(titles.size).toBe(shown.length);
    const picture = await request.get('/images/social-preview.png');
    const { width, height, format } = await sharp(
      await picture.body(),
    ).metadata();
    expect({ width, height, format }).toEqual({
      width: 1200,
      height: 630,
      format: 'png',
    });
  });

  test('they can find those pages and no others', async ({ page, request }) => {
    for (const path of shown) {
      await page.goto(path);
      await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
    }
    for (const path of hidden) {
      await page.goto(path);
      expect(await meta(page, 'robots')).toBe('noindex');
      await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
    }
    const map = await request.get('/sitemap.xml');
    expect(map.headers()['content-type']).toContain('xml');
    const listed = [...(await map.text()).matchAll(/<loc>(.*?)<\/loc>/g)].map(
      ([, address]) => address,
    );
    expect(listed).toEqual(shown.map((path) => `${site}${path}`));
    const robots = await (await request.get('/robots.txt')).text();
    expect(robots).toContain(`Sitemap: ${site}/sitemap.xml`);
    expect(robots).toMatch(/^User-agent: \*\nDisallow:$/m);
  });

  test('the prototypes are gone', async ({ request }) => {
    for (const path of ['/lab/', '/lab/light/', '/lab/takes/'])
      expect((await request.get(path)).status(), path).toBe(404);
  });
});

test('icons, the manifest and the résumé are where they’ve always been', async ({
  page,
  request,
}) => {
  await page.goto('/');
  const icons = await page
    .locator('link[rel~="icon"], link[rel="apple-touch-icon"]')
    .evaluateAll((all) => all.map((each) => each.getAttribute('href')!));
  const manifest = (await (await request.get('/manifest.json')).json()) as {
    name: string;
    icons: { src: string; sizes: string }[];
  };
  expect(manifest.name).toBe(await page.title());
  for (const { src, sizes } of manifest.icons) {
    const { width, height } = await sharp(
      await (await request.get(src)).body(),
    ).metadata();
    expect(`${width}x${height}`, src).toBe(sizes);
  }
  for (const file of [...icons, '/logo192.png', '/logo512.png', '/favicon.ico'])
    expect((await request.get(file)).status(), file).toBe(200);
  const resume = await request.get('/Zachary-Kralec-Resume.pdf');
  expect(resume.headers()['content-type']).toContain('application/pdf');
  expect((await resume.body()).subarray(0, 4).toString()).toBe('%PDF');
});

test.describe('links', () => {
  test('each one on the site leads to a page, a file or a section that’s there', async ({
    page,
    request,
  }) => {
    const seen = new Map<string, string[]>();
    for (const path of [...shown, ...hidden]) {
      await page.goto(path);
      const hrefs = await page
        .locator('a[href]')
        .evaluateAll((all) =>
          (all as HTMLAnchorElement[])
            .filter(({ origin }) => origin === location.origin)
            .map(({ pathname, hash }) => pathname + hash),
        );
      expect(hrefs.length).toBeGreaterThan(0);
      for (const href of hrefs) seen.set(href, [path]);
    }
    for (const href of seen.keys()) {
      const [path, id] = href.split('#');
      if (hidden.includes(path)) continue;
      const answer = await request.get(path);
      expect(answer.status(), href).toBe(200);
      if (id) expect(await answer.text(), href).toContain(`id="${id}"`);
    }
  });

  test('those off the site open a new tab and are protected', async ({
    page,
  }) => {
    for (const path of shown) {
      await page.goto(path);
      for (const link of await page.locator('a[href^="https:"]').all()) {
        await expect(link).toHaveAttribute('target', '_blank');
        await expect(link).toHaveAttribute('rel', 'noreferrer');
      }
    }
  });

  // The names that sections had on the sites before this one, and the piece that each leads to now.
  const older = {
    top: 'name',
    'main-content': 'name',
    work: 'artata',
    'selected-work': 'artata',
    'cmmc-audit': 'cmmc',
    'sprint-start-pro': 'sprint',
    experience: 'experience',
    education: 'experience',
    skills: 'experience',
    'other-work': 'more',
    'professional-systems': 'more',
    'mission-control': 'more',
    contact: 'contact',
  };
  for (const [where, use] of [
    ['at 1440px', wide],
    ['on a phone', phone],
  ] as const)
    test.describe(where, () => {
      test.use({ ...use, reducedMotion: 'reduce' });

      test('older ones to a section still lead to what they’re about', async ({
        page,
      }) => {
        test.slow();
        for (const [id, name] of Object.entries(older)) {
          await page.goto('about:blank');
          await open(page, `/#${id}`);
          const target = ['education', 'skills'].includes(id)
            ? page.locator(`#${id}`)
            : piece(page, name).locator('h1, h2').first();
          await expect(target, `#${id}`).toBeInViewport({ ratio: 0.9 });
          // What's before it isn't what the visitor sees first.
          const above = await piece(page, name).evaluate(
            (section) => section.getBoundingClientRect().top / innerHeight,
          );
          expect(above, `#${id}`).toBeLessThan(0.5);
        }
      });
    });
});

test.describe('an address without a page', () => {
  const lost = '/no/such/page';

  for (const [where, use] of [
    ['at 1440px', wide],
    ['on a phone', phone],
  ] as const)
    test.describe(where, () => {
      test.use(use);

      test('says so, and the light ends up under the way home', async ({
        page,
      }) => {
        const answer = await page.goto(lost);
        expect(answer!.status()).toBe(404);
        await expect(page).toHaveTitle('Page not found | Zack Kralec');
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(
          'Not found',
        );
        await expect(piece(page, 'lost')).toHaveAttribute(
          'data-state',
          'built',
          { timeout: 15_000 * patience },
        );
        await expect(page.locator('.line')).toBeInViewport({ ratio: 1 });
        await expect(menu(page).getByRole('link')).toHaveText([
          'Zack Kralec',
          'Work',
          'Experience',
          'Contact',
          'Résumé',
        ]);
        const way = page.getByRole('link', { name: 'Go to the home page' });
        await expect(way).toBeInViewport({ ratio: 1 });
        await way.click();
        await expect(page).toHaveURL('/');
      });
    });

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });

    test('says the same', async ({ page }) => {
      await page.goto(lost);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.getByRole('link', { name: 'Go to the home page' }).click();
      await expect(page).toHaveURL('/');
    });
  });
});

/** Pages whose scrolling is tried from end to end: all of them. */
const scrollPages = [...shown, ...hidden];

for (const path of scrollPages)
  test(`native scroll only: no scroll-snap, and nothing on ${path} can intercept the wheel`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.goto(path);
    await page.evaluate(() =>
      scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }),
    );
    const snapping = await page.evaluate(() =>
      [document.documentElement, ...document.querySelectorAll('*')]
        .filter((el) => getComputedStyle(el).scrollSnapType !== 'none')
        .map((el) => el.tagName),
    );
    expect(snapping).toEqual([]);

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
          ['wheel', 'mousewheel', 'DOMMouseScroll'].includes(type),
        ),
      ).toEqual([]);
    }
    // The browser itself reports the page that isn't there.
    expect(errors.filter((each) => !/404/.test(each))).toEqual([]);
  });

/** The scroll position once it has held still for five frames (scrolling may animate). */
function settledScroll(page: Page) {
  return page.evaluate(async () => {
    let last = { x: -1, y: -1 };
    let still = 0;
    while (still < 5) {
      await new Promise(requestAnimationFrame);
      const now = { x: window.scrollX, y: window.scrollY };
      still = now.x === last.x && now.y === last.y ? still + 1 : 0;
      last = now;
    }
    return last;
  });
}

/** Expects the page to settle further down than `from`, never sideways; returns that spot. */
async function expectScrolledDown(page: Page, from: { x: number; y: number }) {
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(from.y);
  const to = await settledScroll(page);
  expect(to.y).toBeGreaterThan(from.y);
  expect(to.x).toBe(0);
  return to;
}

/** Those of them that are higher than the screen. */
const longPages = scrollPages.filter((path) => path !== '/no/such/page');

for (const path of longPages)
  test(`native scroll only: wheel, PageDown and Space each scroll ${path} down`, async ({
    page,
  }) => {
    await page.goto(path);
    const { width, height } = page.viewportSize()!;
    await page.mouse.move(width / 2, height / 2);
    let at = await settledScroll(page);
    expect(at).toEqual({ x: 0, y: 0 });

    await page.mouse.wheel(0, 500);
    at = await expectScrolledDown(page, at);
    await page.keyboard.press('PageDown');
    at = await expectScrolledDown(page, at);
    await page.keyboard.press('Space');
    await expectScrolledDown(page, at);
  });

test.describe('native scroll on a touch screen', () => {
  test.use(phone);

  for (const path of longPages)
    test(`native scroll only: touch swipes scroll ${path} down`, async ({
      page,
    }) => {
      await page.goto(path);
      let at = await settledScroll(page);
      expect(at).toEqual({ x: 0, y: 0 });

      // Chrome's synthetic touch gesture goes through the real input pipeline, so a touchmove listener that
      // cancels it would stop the scroll.
      const cdp = await page.context().newCDPSession(page);
      for (let swipe = 0; swipe < 2; swipe++) {
        // A finger dragged 300 px up the screen; a negative yDistance scrolls down.
        await cdp.send('Input.synthesizeScrollGesture', {
          x: 195,
          y: 450,
          yDistance: -300,
          gestureSourceType: 'touch',
        });
        at = await expectScrolledDown(page, at);
      }
    });
});
