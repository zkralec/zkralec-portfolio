import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { styleNames, styles } from '../src/lib/ribbon-styles';

// /lab/ribbon: the home page with a ribbon down its whole length, in seven styles and with two
// switches. Where the ribbon goes is tested in src/lib/ribbon.test.ts.
const path = '/lab/ribbon/';
const canvas = (page: Page) => page.locator('[data-ribbon] canvas');
const lab = (page: Page) => page.locator('[data-lab]');
const requests = (page: Page, part: string) => {
  const urls: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes(part)) urls.push(request.url());
  });
  return urls;
};
const scrollTo = (page: Page, selector: string) =>
  page.evaluate((to) => {
    const { top, height } = document.querySelector(to)!.getBoundingClientRect();
    window.scrollBy({
      top: top - (window.innerHeight - height) / 2,
      behavior: 'instant',
    });
  }, selector);
/** Two pictures of the canvas's place on the screen, some time apart: are they the same? */
async function moves(page: Page) {
  const first = await page.screenshot();
  await page.waitForTimeout(400);
  return !first.equals(await page.screenshot());
}

test('the lab stays out of search, the sitemap and the home page', async ({
  page,
  request,
}) => {
  expect(await (await request.get('/sitemap.xml')).text()).not.toContain(
    '/lab',
  );
  expect(await (await request.get('/')).text()).not.toContain('/lab');
  await page.goto(path);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    'content',
    'noindex',
  );
});

test('it runs in every style with both switches on, and the address keeps them', async ({
  page,
}) => {
  const problems: string[] = [];
  page.on('pageerror', ({ message }) => problems.push(message));
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type()))
      problems.push(message.text());
  });
  await page.goto(path);
  await expect(canvas(page)).toBeVisible();
  await lab(page).locator('summary').click();
  await lab(page).getByLabel('Private repos').check();
  await lab(page).getByLabel('Lily').check();
  for (const name of styleNames) {
    await lab(page).getByLabel(styles[name].name).check();
    await expect(lab(page).locator('[data-chosen]')).toHaveText(
      styles[name].name,
    );
    await expect(page).toHaveURL(new RegExp(`style=${name}&private&lily`));
    await page.waitForTimeout(400);
    await expect(canvas(page)).toBeVisible();
  }
  await page.reload();
  await expect(canvas(page)).toBeVisible();
  await expect(lab(page).locator('[data-chosen]')).toHaveText(
    styles[styleNames.at(-1)!].name,
  );
  await expect(lab(page).getByLabel('Lily')).toBeChecked();
  expect(problems).toEqual([]);
});

test('no private repo is named', async ({ page }) => {
  await page.goto(`${path}?private`);
  await expect(canvas(page)).toBeVisible();
  const { asides } = await page
    .locator('[data-repos]')
    .evaluate((element) => JSON.parse((element as HTMLElement).dataset.repos!));
  expect(asides.length).toBeGreaterThan(0);
  const { repos } = JSON.parse(readFileSync('src/data/commits.json', 'utf8'));
  // All the page knows of them is where they are in the dataset, which has no names for them.
  for (const index of asides) {
    const repo: { private?: boolean; name?: string; label?: string } =
      repos[index];
    expect(repo.private).toBe(true);
    expect(repo.name ?? repo.label).toBeUndefined();
  }
});

test('the lily is fetched once its card is near, and only if asked for', async ({
  page,
}) => {
  const lily = requests(page, 'artata-lily');
  await page.goto(path);
  await expect(canvas(page)).toBeVisible();
  await scrollTo(page, '[data-poster="artata"]');
  await page.waitForTimeout(500);
  expect(lily).toEqual([]);

  await page.goto(`${path}?lily`);
  await expect(canvas(page)).toBeVisible();
  await page.evaluate(() =>
    window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }),
  );
  await page.waitForTimeout(500);
  expect(lily).toEqual([]);
  await scrollTo(page, '[data-poster="artata"]');
  await expect.poll(() => lily.length).toBe(1);
});

test('Pause holds everything still anywhere on the page, in the busiest style', async ({
  page,
}) => {
  await page.goto(`${path}?style=river&private&lily`);
  await expect(canvas(page)).toBeVisible();
  await scrollTo(page, '#other-work');
  await page.waitForTimeout(1200);
  expect(await moves(page)).toBe(true);
  const pause = page.locator('[data-pause]');
  await pause.click();
  await expect(pause).toHaveText('Play motion');
  // What the pointer pushed aside swings back first, within a second or so.
  await expect.poll(() => moves(page)).toBe(false);
  // The pointer doesn't push anything while it's paused.
  await page.mouse.move(640, 300);
  await page.waitForTimeout(400); // the button's own hover color fades
  const before = await page.screenshot();
  await page.mouse.move(700, 360, { steps: 5 });
  expect(before.equals(await page.screenshot())).toBe(true);
  // It still follows the scroll, and is still again after it.
  await scrollTo(page, '#skills');
  await expect.poll(() => moves(page)).toBe(false);
  await pause.click();
  await page.waitForTimeout(300);
  expect(await moves(page)).toBe(true);
});

test('without motion every ring is a picture, which nobody else fetches', async ({
  browser,
}) => {
  for (const options of [
    { reducedMotion: 'reduce' as const },
    { javaScriptEnabled: false },
  ]) {
    const context = await browser.newContext(options);
    const page = await context.newPage();
    const stills = requests(page, '/still-');
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    expect(new Set(stills).size).toBe(4);
    await expect(canvas(page)).toHaveCount(0);
    await expect(page.locator('[data-pause]')).toBeHidden();
    await expect(lab(page)).toBeHidden();
    const links = page.locator('[data-closing] a');
    await expect(links).toHaveCount(3);
    for (const link of await links.all()) await expect(link).toBeVisible();
    await context.close();
  }
  const page = await browser.newPage();
  const stills = requests(page, '/still-');
  await page.goto(path);
  await expect(canvas(page)).toBeVisible();
  await scrollTo(page, '#contact');
  await page.waitForTimeout(500);
  expect(stills).toEqual([]);
  await page.close();
});

test('the links in the closing Eye work from the keyboard', async ({
  page,
}) => {
  await page.goto(path);
  await expect(canvas(page)).toBeVisible();
  const links = page.locator('[data-closing] a');
  await page.locator('#contact').getByText('Download resume').focus();
  for (let i = 0; i < (await links.count()); i++) {
    await page.keyboard.press('Tab');
    await expect(links.nth(i)).toBeFocused();
    await expect(links.nth(i)).toBeInViewport();
  }
});
