import { expect, test, type Page } from '@playwright/test';

const sectionIds = [
  'top',
  'cmmc-audit',
  'professional-systems',
  'selected-work',
  'experience',
  'education',
  'skills',
  'contact',
];

/** Waits until the React island that contains `selector` has hydrated. */
async function hydrated(page: Page, selector: string) {
  await expect(
    page.locator('astro-island', { has: page.locator(selector) }),
  ).not.toHaveAttribute('ssr');
}

test('every navigation link has a labelled section', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'Systems & Automation Analyst',
    }),
  ).toBeVisible();
  const ids = await page
    .locator('main > section')
    .evaluateAll((sections) => sections.map((section) => section.id));
  expect(ids).toEqual(sectionIds);

  const navLinks = page
    .getByRole('navigation', { name: 'Primary' })
    .getByRole('link');
  for (const href of await navLinks.evaluateAll((links) =>
    links.map((link) => link.getAttribute('href') ?? ''),
  )) {
    const section = page.locator(`main > section${href}`);
    await expect(section).toHaveAttribute('aria-labelledby');
    const labelId = await section.getAttribute('aria-labelledby');
    await expect(page.locator(`#${labelId}`)).toHaveCount(1);
  }
});

test('head keeps the canonical URL, social tags and structured data', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page).toHaveTitle(
    'Zachary Kralec | Systems, Infrastructure & Automation',
  );
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    'https://www.zkralec.dev/',
  );
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    'content',
    'https://www.zkralec.dev/images/social-preview.png',
  );
  const person = JSON.parse(
    (await page
      .locator('script[type="application/ld+json"]')
      .textContent()) as string,
  );
  expect(person).toMatchObject({
    '@type': 'Person',
    name: 'Zachary Kralec',
    url: 'https://www.zkralec.dev/',
  });
});

test('resume PDF and images stay at their public URLs', async ({
  page,
  request,
}) => {
  await page.goto('/');
  const resume = await request.get('/Zachary-Kralec-Resume.pdf');
  expect(resume.status()).toBe(200);
  expect(resume.headers()['content-type']).toContain('application/pdf');
  expect((await resume.body()).subarray(0, 4).toString()).toBe('%PDF');

  const downloads = page.getByRole('link', { name: /download resume/i });
  await expect(downloads).toHaveCount(2);
  for (const link of await downloads.all()) {
    await expect(link).toHaveAttribute('href', '/Zachary-Kralec-Resume.pdf');
    await expect(link).toHaveAttribute('download', 'Zachary-Kralec-Resume.pdf');
  }

  const assets = await page.evaluate(() => [
    ...new Set([
      ...[...document.images].map((img) => img.getAttribute('src') ?? ''),
      '/images/social-preview.png',
      '/images/favicon.svg',
      '/images/logo.png',
      '/manifest.json',
      '/favicon.ico',
      '/robots.txt',
      '/sitemap.xml',
    ]),
  ]);
  expect(assets).toContain('/images/cmmc-control-overview.png');
  for (const asset of assets) {
    expect((await request.get(asset)).status(), asset).toBe(200);
  }
});

// /lab/archive is a working study: reachable by URL only.
test('the archive study stays out of the nav, the sitemap and search', async ({
  page,
  request,
}) => {
  await page.goto('/');
  const hrefs = await page
    .locator('a[href]')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
  expect(hrefs.filter((href) => href?.includes('/lab'))).toEqual([]);
  expect(await (await request.get('/sitemap.xml')).text()).not.toContain(
    '/lab',
  );

  await page.goto('/lab/archive/');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    'content',
    'noindex',
  );
});

test('the archive study draws every figure on canvas 2D without errors', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto('/lab/archive/');
  const canvases = page.locator('canvas[data-layout]');
  await expect(canvases).toHaveCount(9);
  for (const canvas of await canvases.all()) {
    await canvas.scrollIntoViewIfNeeded();
    await expect(canvas).toHaveAttribute('data-state', 'drawn');
    await expect(canvas).toHaveAttribute('aria-hidden', 'true');
  }
  expect(errors).toEqual([]);
});

test('without a current resume PDF, the resume button asks for one by email', async ({
  page,
}) => {
  // A test-only page renders the Contact section with resume.href: null; see
  // e2e/fixtures/resume-fallback.astro.
  await page.goto('/__e2e/resume-fallback/');
  await expect(
    page.getByRole('link', { name: /request resume/i }),
  ).toHaveAttribute(
    'href',
    'mailto:zkralec@icloud.com?subject=Resume%20request',
  );
  await expect(
    page.getByRole('link', { name: /download resume/i }),
  ).toHaveCount(0);
  await expect(page.locator('a[download], a[href$=".pdf"]')).toHaveCount(0);
  await expect(
    page.getByText(
      'Resume download is being updated. Please email me for a current copy.',
    ),
  ).toBeVisible();
});

test('contact links work and links that open a new tab are protected', async ({
  page,
}) => {
  await page.goto('/');
  await expect(
    page.getByRole('link', { name: /email zkralec@icloud.com/i }),
  ).toHaveAttribute('href', 'mailto:zkralec@icloud.com');
  const newTabLinks = page.locator('a[target="_blank"]');
  expect(await newTabLinks.count()).toBeGreaterThan(0);
  for (const link of await newTabLinks.all()) {
    await expect(link).toHaveAttribute('rel', 'noreferrer');
    await expect(link).toHaveAttribute('href', /^https:\/\//);
  }
});

// The nav is plain HTML and CSS (src/components/ui/SiteNav.astro): no island to hydrate.
test.describe('navigation without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  for (const width of [390, 768, 1440]) {
    test(`every link shows and moves focus to its section at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/');
      const nav = page.getByRole('navigation', { name: 'Primary' });
      const links = await nav.getByRole('link').all();
      expect(links.length).toBeGreaterThan(0);
      for (const link of links) await expect(link).toBeVisible();

      await nav.getByRole('link', { name: 'Experience' }).click();
      await expect(page).toHaveURL(/#experience$/);
      const section = page.getByRole('region', {
        name: 'A foundation in real operations.',
      });
      await expect(section).toBeFocused();
      await expect(section).toBeInViewport();
    });
  }

  test('the header sticks only where it fits on one row', async ({ page }) => {
    const header = page.locator('header.site-header');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(header).toHaveCSS('position', 'sticky');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(header).not.toHaveCSS('position', 'sticky');
  });
});

test('gallery supports keyboard browsing, wraparound, zoom, and closing back to the trigger', async ({
  page,
}) => {
  await page.goto('/');
  const trigger = page.getByRole('button', { name: 'Enlarge Control review' });
  await trigger.scrollIntoViewIfNeeded();
  await hydrated(page, '.case-gallery');
  await trigger.click();

  let dialog = page.getByRole('dialog', { name: 'Control review' });
  await expect(
    dialog.getByRole('button', { name: 'Close enlarged screenshot' }),
  ).toBeFocused();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe(
    'hidden',
  );

  await page.keyboard.press('ArrowRight');
  dialog = page.getByRole('dialog', {
    name: 'Device, Software, & Service Findings',
  });
  await expect(dialog.getByRole('img')).toHaveAttribute(
    'src',
    '/images/cmmc-findings-detail.png',
  );
  await dialog.getByRole('button', { name: 'Previous screenshot' }).click();
  await page.keyboard.press('ArrowLeft');
  dialog = page.getByRole('dialog', { name: 'Audit history' });
  await expect(dialog).toBeVisible();

  await dialog.getByRole('button', { name: 'Actual size' }).click();
  await expect(
    dialog.getByRole('button', { name: 'Fit image' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(dialog).toBeVisible();

  await dialog
    .getByRole('button', { name: 'Close enlarged screenshot' })
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('');
  await expect(trigger).toBeFocused();
});

test('all content is in the HTML without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/');
  for (const id of sectionIds) {
    const labelId = await page
      .locator(`#${id}`)
      .getAttribute('aria-labelledby');
    await expect(page.locator(`#${labelId}`)).toBeVisible();
  }
  await expect(page.getByRole('button', { name: /^Enlarge / })).toHaveCount(4);
  await expect(
    page.getByRole('link', { name: /download resume/i }).first(),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: /github/i }).first(),
  ).toBeVisible();
  await context.close();
});

test('reveal runs once per block and stays off with reduced motion', async ({
  page,
}) => {
  await page.goto('/');
  const heroBlocks = page.locator('#top [data-reveal]');
  await expect(heroBlocks.first()).toHaveClass(/is-revealed/);
  const contactBlock = page.locator('#contact [data-reveal]').first();
  await expect(contactBlock).not.toHaveClass(/is-revealed/);
  await contactBlock.scrollIntoViewIfNeeded();
  await expect(contactBlock).toHaveClass(/is-revealed/);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await page.waitForLoadState('load');
  await expect(page.locator('[data-reveal].is-revealed')).toHaveCount(0);
});

test('native scroll only: no scroll-snap and nothing can intercept the wheel', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/');
  // Hydrate the gallery island (it waits until it is visible), then reach the bottom.
  await page.locator('.case-gallery').scrollIntoViewIfNeeded();
  await hydrated(page, '.case-gallery');
  await page
    .locator('#contact')
    .evaluate((el) => el.scrollIntoView({ behavior: 'instant' }));

  const snapping = await page.evaluate(() =>
    [document.documentElement, ...document.querySelectorAll('*')]
      .filter((el) => getComputedStyle(el).scrollSnapType !== 'none')
      .map((el) => el.tagName),
  );
  expect(snapping).toEqual([]);

  const cdp = await page.context().newCDPSession(page);
  const listenersOf = async (expression: string) => {
    const { result } = await cdp.send('Runtime.evaluate', { expression });
    const { listeners } = await cdp.send('DOMDebugger.getEventListeners', {
      objectId: result.objectId!,
      depth: -1,
      pierce: true,
    });
    return listeners.filter((listener) =>
      ['wheel', 'mousewheel', 'DOMMouseScroll'].includes(listener.type),
    );
  };
  expect(await listenersOf('window')).toEqual([]);
  // React delegates every event type to its island roots; those listeners are passive,
  // so they can never cancel a scroll. Anything non-passive would be a violation.
  const wheel = await listenersOf('document');
  expect(wheel.filter((listener) => !listener.passive)).toEqual([]);

  expect(errors).toEqual([]);
});

// Pages whose scrolling is tested end to end. Add each case-study page here as it ships.
const scrollPages = ['/', '/styleguide/', '/lab/archive/'];

/** Opens `path` once its client:load islands have hydrated and attached their listeners. */
async function openHydrated(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator('astro-island[client="load"][ssr]')).toHaveCount(0);
}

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

for (const path of scrollPages) {
  test(`native scroll only: wheel, PageDown and Space each scroll ${path} down`, async ({
    page,
  }) => {
    await openHydrated(page, path);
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
}

test.describe('native scroll on a touch screen', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });

  for (const path of scrollPages) {
    test(`native scroll only: touch swipes scroll ${path} down`, async ({
      page,
    }) => {
      await openHydrated(page, path);
      let at = await settledScroll(page);
      expect(at).toEqual({ x: 0, y: 0 });

      // Chrome's synthetic touch gesture goes through the real input pipeline, so a
      // touchmove listener that cancels it would stop the scroll. It works in headless
      // Chromium on macOS but never scrolls on Linux (cause unknown), so CI runs on macOS.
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
  }
});
