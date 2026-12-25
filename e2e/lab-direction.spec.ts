import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { reader, stopsOn } from '../src/lib/direction-chart';
import { threadMotion } from '../src/lib/direction-motion';
import { PLAIT, placeThread } from '../src/lib/direction-path';
import {
  directionNames,
  directions,
  modelNames,
  ringsOf,
  speedNames,
  speeds,
} from '../src/lib/direction-scenes';
import { strokeVertex } from '../src/scripts/direction/shaders';
import {
  clearEdges,
  hardToRead,
  layoutOf,
  runOf,
  sharpestOf,
  threads,
} from './direction';

// /lab/direction: three art directions for the home page, each with the first screen, Artata's chapter
// and stills for the rest.
const canvas = (page: Page) => page.locator('[data-field] canvas');
const lab = (page: Page) => page.locator('details.lab');
const requests = (page: Page, part: RegExp) => {
  const urls: string[] = [];
  page.on('request', (request) => {
    if (part.test(request.url())) urls.push(request.url());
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
/** Two pictures of the screen, some time apart: are they different? */
async function moves(page: Page) {
  const first = await page.screenshot();
  await page.waitForTimeout(400);
  return !first.equals(await page.screenshot());
}

test('the study stays out of search, the sitemap and the home page', async ({
  page,
  request,
}) => {
  expect(await (await request.get('/sitemap.xml')).text()).not.toContain(
    '/lab',
  );
  expect(await (await request.get('/')).text()).not.toContain('/lab');
  for (const name of directionNames) {
    await page.goto(directions[name].path);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      'content',
      'noindex',
    );
  }
});

for (const name of directionNames) {
  const { title, path } = directions[name];

  test(`${title} runs with every model and speed, and the address keeps them`, async ({
    page,
  }) => {
    const problems: string[] = [];
    page.on('pageerror', ({ message }) => problems.push(message));
    page.on('console', (message) => {
      if (['error', 'warning'].includes(message.type()))
        problems.push(message.text());
    });
    await page.goto(path);
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: 'I build and ship software with AI.',
      }),
    ).toBeVisible();
    await expect(canvas(page)).toBeVisible();
    await expect(canvas(page).locator('..')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
    await expect(lab(page).getByLabel(speeds.calmer.title)).toBeChecked();
    await scrollTo(page, '#artata');
    await lab(page).locator('summary').click();
    for (const model of modelNames)
      for (const speed of speedNames) {
        await lab(page).locator(`[value="${model}"]`).check();
        await lab(page).locator(`[value="${speed}"]`).check();
        await expect(page).toHaveURL(
          new RegExp(`\\?model=${model}&speed=${speed}$`),
        );
        await page.waitForTimeout(300);
        await expect(canvas(page)).toBeVisible();
      }
    const chosen = `?model=${modelNames.at(-1)}&speed=${speedNames.at(-1)}`;
    await page.reload();
    await expect(canvas(page)).toBeVisible();
    await expect(
      lab(page).locator(`[value="${speedNames.at(-1)}"]`),
    ).toBeChecked();
    // And the other directions take them along.
    for (const link of await lab(page).locator('a').all())
      expect(await link.getAttribute('href')).toContain(chosen);
    expect(problems).toEqual([]);
  });

  test(`Pause holds ${title} still, also where the model is`, async ({
    page,
  }) => {
    await page.goto(`${path}?speed=calm`);
    await expect(canvas(page)).toBeVisible();
    await scrollTo(page, '#artata');
    await page.waitForTimeout(1500);
    expect(await moves(page)).toBe(true);
    const pause = page.locator('[data-pause]');
    await pause.click();
    await expect(pause).toHaveText('Play motion');
    await expect.poll(() => moves(page)).toBe(false);
    // It still follows the scroll, and is still again after it.
    await scrollTo(page, '.passage p');
    await expect.poll(() => moves(page)).toBe(false);
    await pause.click();
    await page.waitForTimeout(300);
    expect(await moves(page)).toBe(true);
  });

  // Safari drops light that has no opacity: a canvas that shines here can be empty there.
  test(`${title}'s light has the opacity that every browser needs to show it`, async ({
    page,
  }) => {
    await page.goto(path);
    await expect(canvas(page)).toBeVisible();
    for (const place of ['h1', '#artata']) {
      await scrollTo(page, place);
      await page.waitForTimeout(1500);
      const { lit, lost } = await canvas(page).evaluate(async (from) => {
        // Right after the scene has drawn a frame: later there's nothing left on its canvas to copy.
        await new Promise(requestAnimationFrame);
        const [onBlack, alone] = [false, true].map((alpha) => {
          const copy = document.createElement('canvas');
          const { width, height } = from as HTMLCanvasElement;
          Object.assign(copy, { width, height });
          const context = copy.getContext('2d', { alpha })!;
          context.drawImage(from as HTMLCanvasElement, 0, 0);
          return context.getImageData(0, 0, width, height).data;
        });
        let [lit, lost] = [0, 0];
        for (let i = 0; i < onBlack.length; i += 4) {
          const light = Math.max(onBlack[i], onBlack[i + 1], onBlack[i + 2]);
          if (light > 40) lit++;
          if (light > alone[i + 3] + 2) lost++;
        }
        return { lit, lost };
      });
      expect(lit, `light at ${place}`).toBeGreaterThan(1000);
      expect(lost, `lost at ${place}`).toBe(0);
    }
  });

  for (const [without, options] of [
    ['motion', { reducedMotion: 'reduce' as const }],
    ['JavaScript', { javaScriptEnabled: false }],
    ['WebGL', {}],
  ] as const)
    test(`${title} is complete without ${without}`, async ({ browser }) => {
      const context = await browser.newContext(options);
      const page = await context.newPage();
      if (without === 'WebGL')
        await page.addInitScript(() => {
          HTMLCanvasElement.prototype.getContext = () => null;
        });
      await page.goto(path);
      await expect(page.locator('[data-poster] img')).toBeVisible();
      // With a size of its own: Safari doesn't dim or blend a box that has none.
      await expect(page.locator('[data-poster]')).toBeVisible();
      await expect(page.locator('[data-poster]')).toHaveCSS('opacity', '1');
      if (without !== 'WebGL') await expect(canvas(page)).toHaveCount(0);
      // The picture isn't dimmed any more, and there's nothing to pause.
      await expect(page.locator('html')).not.toHaveAttribute('data-motion');
      await expect(page.locator('[data-pause]')).toBeHidden();
      await scrollTo(page, '#artata');
      // The lab's switch works on the pictures as well.
      await lab(page).locator('summary').click();
      for (const model of [...modelNames].reverse()) {
        await lab(page).locator(`[value="${model}"]`).check();
        for (const each of modelNames)
          await expect(page.locator(`[data-still="${each}"] img`)).toBeVisible({
            visible: each === model,
          });
      }
      await expect
        .poll(() =>
          page
            .locator('[data-still="lily"] img')
            .evaluate((image) => (image as HTMLImageElement).naturalWidth),
        )
        .toBeGreaterThan(0);
      await context.close();
    });

  for (const [width, height] of [
    [390, 844],
    [768, 1024],
    [1440, 900],
  ])
    test(`all text in ${title} stands out from the light behind it at ${width} px`, async ({
      page,
    }) => {
      test.slow();
      await page.setViewportSize({ width, height });
      await page.goto(path);
      await expect(canvas(page)).toBeVisible();
      // Until the light is up.
      await page.waitForTimeout(5500);
      const most = await page.evaluate(
        () => document.documentElement.scrollHeight - innerHeight,
      );
      for (let scroll = 0; scroll < most + height / 2; scroll += height / 2) {
        await page.evaluate(
          (top) => window.scrollTo({ top, behavior: 'instant' }),
          Math.min(scroll, most),
        );
        await page.waitForTimeout(500);
        expect(await hardToRead(page), `scrolled ${scroll} px`).toEqual([]);
      }
    });

  test(`${title} doesn't fetch what it won't show`, async ({ page }) => {
    const still = requests(page, new RegExp(`${name}-(lily|galaxy)`));
    const model = requests(page, /(lily|galaxy)[^/]*\.bin/);
    await page.goto(path);
    await expect(canvas(page)).toBeVisible();
    await page.waitForTimeout(500);
    expect(model).toEqual([]);
    await scrollTo(page, '#artata');
    await expect.poll(() => model.length).toBe(1);
    await scrollTo(page, '#contact');
    await page.waitForTimeout(500);
    expect(still).toEqual([]);
    expect(model).toHaveLength(1);
  });
}

// Threads pass in front of Colossal's letters and behind them, and light them.
for (const reducedMotion of ['no-preference', 'reduce'] as const)
  for (const [width, height] of [
    [390, 844],
    [768, 1024],
    [1440, 900],
  ])
    test.describe(`at ${width} px with ${reducedMotion}`, () => {
      test.use({ viewport: { width, height }, reducedMotion });
      test("Colossal's letters stand out from the light around them", async ({
        page,
      }) => {
        test.slow();
        await page.goto(directions.colossal.path);
        if (reducedMotion === 'no-preference') {
          await expect(canvas(page)).toBeVisible();
          await page.waitForTimeout(5500);
        }
        const words = page.locator('h1, .word');
        for (const word of await words.all()) {
          await word.evaluate((element) =>
            element.scrollIntoView({ block: 'center', behavior: 'instant' }),
          );
          await page.waitForTimeout(900);
          expect
            .soft(await clearEdges(page, word), await word.innerText())
            .toBeGreaterThan(0.72);
        }
      });
    });

test('the sketches say what a particle is, and what is made up', async ({
  page,
}) => {
  for (const name of directionNames) {
    await page.goto(directions[name].path);
    for (const [id, says] of [
      ['ticket-triage', 'Every stroke stands for one ticket'],
      ['ticket-triage', 'The tickets are made up.'],
      ['cmmc', 'Every point stands for one computer'],
      ['cmmc', 'It is made up: no company data is shown.'],
      ['chesapeake', 'Every point is a line I added or removed'],
      ['chesapeake', 'public maps of the US Census Bureau'],
    ])
      await expect(page.locator(`#${id}`)).toContainText(says);
  }
});

test('no private repo is named', async ({ request }) => {
  const { names } = await (
    await request.get('/lab/direction/readings.json')
  ).json();
  const { repos } = JSON.parse(readFileSync('src/data/commits.json', 'utf8'));
  expect(names).toHaveLength(repos.length);
  repos.forEach(
    (repo: { private?: boolean; label?: string; name?: string }, i: number) =>
      expect(names[i]).toBe(
        repo.private
          ? repo.label === 'artata'
            ? 'Artata'
            : null
          : repo.name!.split('/')[1],
      ),
  );
});

test('the readout says what the commit under the light was', async ({
  page,
}) => {
  await page.goto('/lab/direction/instrument/');
  await expect(canvas(page)).toBeVisible();
  const { names, rows, languages } = await (
    await page.request.get('/lab/direction/readings.json')
  ).json();
  const read = async () => {
    const [date, name, lines, language] = await page
      .locator('[data-reading] p')
      .allTextContents();
    return [date, name, lines, language].map((text) => text.trim());
  };
  const known = new Set(
    rows.map(([time, repo, added, deleted, kind]: number[]) =>
      [
        new Date(time * 1000).toLocaleDateString('en-US', {
          dateStyle: 'long',
          timeZone: 'UTC',
        }),
        names[repo] ?? 'Private repository',
        `${added.toLocaleString('en-US')} added, ${deleted.toLocaleString('en-US')} removed`,
        languages[kind] ?? '',
      ].join('|'),
    ),
  );
  const seen = new Set<string>();
  let before = 0;
  for (const share of [0, 0.05, 0.1, 0.2, 0.25, 0.3]) {
    await page.evaluate(
      (to) =>
        window.scrollTo({
          top: to * document.body.scrollHeight,
          behavior: 'instant',
        }),
      share,
    );
    await page.waitForTimeout(400);
    const now = await read();
    expect(known).toContain(now.join('|'));
    seen.add(now.join('|'));
    // Down the page is later.
    expect(Date.parse(now[0])).toBeGreaterThanOrEqual(before);
    before = Date.parse(now[0]);
  }
  expect(seen.size).toBeGreaterThan(3);
});

for (const [width, height] of [
  [768, 1024],
  [1280, 800],
])
  test(`the readout never stands on other text at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/lab/direction/instrument/', {
      waitUntil: 'domcontentloaded',
    });
    // Frame by frame while the light comes in, and then all the way to Artata.
    const { frames, crossed } = await page.evaluate(
      () =>
        new Promise<{ frames: number; crossed: string[] }>((done) => {
          const readout =
            document.querySelector<HTMLElement>('[data-reading]')!;
          const boxes = (element: Element) => {
            const range = document.createRange();
            range.selectNodeContents(element);
            return [...range.getClientRects()];
          };
          const others = [
            ...document.querySelectorAll('main :is(a, p, figcaption, span)'),
          ].filter((each) => !readout.contains(each));
          const crossed = new Set<string>();
          const start = performance.now();
          let frames = 0;
          const step = () => {
            const seconds = (performance.now() - start) / 1000;
            const to = document.querySelector('#artata') as HTMLElement;
            if (seconds > 3)
              window.scrollTo({
                top: ((seconds - 3) / 4) * to.offsetTop,
                behavior: 'instant',
              });
            if (Number(getComputedStyle(readout).opacity) > 0.2) {
              frames++;
              const own = boxes(readout);
              for (const other of others)
                if (
                  boxes(other).some((a) =>
                    own.some(
                      (b) =>
                        a.left < b.right &&
                        b.left < a.right &&
                        a.top < b.bottom - 2 &&
                        b.top < a.bottom - 2,
                    ),
                  )
                )
                  crossed.add(other.textContent!.trim());
            }
            if (seconds < 7) requestAnimationFrame(step);
            else done({ frames, crossed: [...crossed] });
          };
          requestAnimationFrame(step);
        }),
    );
    expect(frames).toBeGreaterThan(30);
    expect(crossed).toEqual([]);
  });

// The ribbon as it runs through the pages as they are laid out. On /lab/ribbon the sharpest bend was 8 px
// on a desktop and 11 px on a phone.
const sizes = [
  { width: 390, height: 664 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
];
for (const { width, height } of sizes)
  test.describe(`at ${width} x ${height}`, () => {
    test.use({ viewport: { width, height }, reducedMotion: 'reduce' });
    /** CSS pixels, as the radius of the circle that fits the bend. */
    const least = width < 1024 ? 30 : 45;

    for (const name of directionNames)
      test(`${directions[name].title}: no thread turns sharper than ${least} px, and none runs backwards`, async ({
        page,
      }) => {
        await page.goto(directions[name].path);
        await page.evaluate(() => document.fonts.ready);
        const layout = await layoutOf(page);
        const run = runOf(name, layout);
        const { path, scene } = run;
        const { radius, page: at } = sharpestOf(run, layout);
        expect(
          radius,
          `the sharpest bend is ${Math.round(at)} px down the page`,
        ).toBeGreaterThan(least);

        // As in src/scripts/direction/player.ts.
        const most = layout.height - layout.view;
        const radii = scene.eye
          ? ringsOf(scene.eye, threads).map(([radius]) => radius)
          : threads.map(() => 1);
        const pose = threadMotion({
          path,
          empties: scene.empties,
          rest: radii.map((radius) => scene.leaving?.(radius).rest ?? 0),
          view: layout.view,
          most,
          radii,
        });
        const back: string[] = [];
        threads.forEach((_, i) => {
          let last = pose(i, 0);
          for (let scroll = 16; scroll <= most; scroll += 16) {
            const next = pose(i, scroll);
            for (const key of ['tail', 'head', 'out'] as const)
              if (next[key] < last[key] - 0.01)
                back.push(`${key} of thread ${i} at ${scroll} px`);
            last = next;
          }
        });
        if (name === 'instrument') {
          const { at } = reader(path, stopsOn(path, layout), layout);
          for (let scroll = 8; scroll <= most; scroll += 8)
            if (at(scroll) < at(scroll - 8))
              back.push(`the light at ${scroll} px`);
        }
        expect(back).toEqual([]);
      });
  });

test('the shader puts threads where the check looks for them', async ({
  page,
}) => {
  for (const name of directionNames.filter((name) => name !== 'instrument')) {
    await page.goto(directions[name].path);
    await page.evaluate(() => document.fonts.ready);
    const layout = await layoutOf(page);
    const { scene, path, places } = runOf(name, layout);
    const eye = scene.eye!;
    const end = (path.count - 1) * path.step;
    const samples = threads.flatMap((_, thread) =>
      Array.from({ length: 40 }, (_, k) => {
        const radius = 300 + 20 * thread;
        const { exit, ahead } = scene.leaving?.(radius) ?? {
          exit: 0,
          ahead: 0,
        };
        const s = 5 + ((end - 10) * (k + thread / threads.length)) / 40;
        return { s, thread, across: places[thread], radius, exit, ahead };
      }),
    );
    const drawn = await page.evaluate(
      ({ source, path, eye, samples }) => {
        const gl = document.createElement('canvas').getContext('webgl2')!;
        const program = gl.createProgram();
        // The shader as it is, but all it does is say where a thread is.
        const vertex = `${source.replace('void main()', 'void draws()')}
          layout(location = 7) in vec4 which; // how far along, thread, across, radius
          layout(location = 8) in vec2 lets;  // where it lets go, how far ahead that is
          out vec3 place;
          void main() {
            vec3 kind;
            place = onWay(which.x, which.y, which.z, vec4(which.w, 0, 0, 0), lets.x, lets.y, kind);
          }`;
        for (const [type, code] of [
          [gl.VERTEX_SHADER, vertex],
          [
            gl.FRAGMENT_SHADER,
            '#version 300 es\nprecision highp float; out vec4 c; void main() { c = vec4(1); }',
          ],
        ] as const) {
          const shader = gl.createShader(type)!;
          gl.shaderSource(shader, code);
          gl.compileShader(shader);
          gl.attachShader(program, shader);
        }
        gl.transformFeedbackVaryings(
          program,
          ['place'],
          gl.INTERLEAVED_ATTRIBS,
        );
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS))
          throw new Error(gl.getProgramInfoLog(program) ?? 'no program');
        gl.useProgram(program);
        const at = (uniform: string) => gl.getUniformLocation(program, uniform);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA32F,
          path.count,
          4,
          0,
          gl.RGBA,
          gl.FLOAT,
          new Float32Array(path.texels),
        );
        for (const side of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
          gl.texParameteri(gl.TEXTURE_2D, side, gl.NEAREST);
        gl.uniform1i(at('route'), 0);
        gl.uniform4fv(at('track'), path.track);
        gl.uniform1f(at('leaves'), path.leaves);
        gl.uniform3fv(at('eyeAt'), eye.at);
        gl.uniform3fv(at('eyeRight'), eye.right);
        gl.uniform3fv(at('eyeDown'), eye.down);
        for (const [location, size, values] of [
          [7, 4, samples.flatMap((v) => [v.s, v.thread, v.across, v.radius])],
          [8, 2, samples.flatMap((v) => [v.exit, v.ahead])],
        ] as const) {
          gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
          gl.bufferData(
            gl.ARRAY_BUFFER,
            new Float32Array(values),
            gl.STATIC_DRAW,
          );
          gl.enableVertexAttribArray(location);
          gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
        }
        const out = gl.createBuffer();
        gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, out);
        gl.bufferData(
          gl.TRANSFORM_FEEDBACK_BUFFER,
          samples.length * 12,
          gl.STATIC_READ,
        );
        gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, out);
        gl.enable(gl.RASTERIZER_DISCARD);
        gl.beginTransformFeedback(gl.POINTS);
        gl.drawArrays(gl.POINTS, 0, samples.length);
        gl.endTransformFeedback();
        const places = new Float32Array(samples.length * 3);
        gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, places);
        return [...places];
      },
      {
        source: strokeVertex({ threads: threads.length }),
        eye,
        samples,
        path: {
          count: path.count,
          leaves: path.leaves,
          track: [path.step, path.count - 1, path.unit, path.usual * PLAIT],
          // As setPath() in src/scripts/direction/field.ts has it.
          texels: [
            ...Array.from(path.half, (half, i) => [
              ...path.points.slice(i * 3, i * 3 + 3),
              half,
            ]),
            ...Array.from(path.ease, (ease, i) => [
              ...path.sides.slice(i * 3, i * 3 + 3),
              ease,
            ]),
            ...Array.from(path.braid, (braid, i) => [
              braid,
              path.turned[i],
              path.gain[i],
              0,
            ]),
            ...Array.from(path.ease, () => [0, 0, 0, 0]),
          ].flat(),
        },
      },
    );
    let worst = 0;
    samples.forEach(({ s, thread, across, radius, exit, ahead }, i) => {
      const at = placeThread(path, thread, across, s, {
        eye,
        radius,
        exit,
        ahead,
      });
      worst = Math.max(
        worst,
        Math.hypot(...at.map((value, axis) => value - drawn[i * 3 + axis])),
      );
    });
    // Pixels, on a ribbon thousands of them long.
    expect(worst, name).toBeLessThan(0.5);
  }
});

test('the menu of Long exposure works from the keyboard', async ({ page }) => {
  await page.goto(directions.exposure.path);
  const menu = page.locator('#menu');
  const opens = page.getByRole('button', { name: 'Menu' });
  await expect(menu).toBeHidden();
  await opens.focus();
  await page.keyboard.press('Enter');
  await expect(menu).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(menu.getByRole('link').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(opens).toBeFocused();
  await page.keyboard.press('Enter');
  await menu.getByRole('link', { name: 'Contact' }).click();
  await expect(menu).toBeHidden();
  await expect(page.locator('#contact')).toBeInViewport();
});
