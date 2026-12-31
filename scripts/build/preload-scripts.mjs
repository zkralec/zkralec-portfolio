// @ts-check
import { readdir, readFile, writeFile } from 'node:fs/promises';

/**
 * A page's script comes in parts, and a browser only finds out about the next one once it has the one that asks for
 * it. That's one trip to the server after another, which a slow phone waits half a second each for. So this names
 * all of them in the page's head, once the site is built, and they come together.
 *
 * It also makes them async. They come after all of the page's HTML, so there's nothing left for them to wait for, and
 * without that Chrome goes to the section that a link leads to only once they've run.
 * @returns {import('astro').AstroIntegration}
 */
export function preloadScripts() {
  return {
    name: 'preload-scripts',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        /** @param {string} path From the site's root. */
        const read = (path) => readFile(new URL(`.${path}`, dir), 'utf8');
        /**
         * Adds a script and everything it imports.
         * @param {string} path
         * @param {Set<string>} parts
         */
        async function add(path, parts) {
          if (parts.has(path)) return;
          parts.add(path);
          for (const [, , file] of (await read(path)).matchAll(
            /\b(from|import)\s*["']\.\/([\w.-]+\.js)["']/g,
          ))
            await add(path.replace(/[^/]+$/, file), parts);
        }
        for (const file of await readdir(dir, { recursive: true })) {
          if (!file.endsWith('.html')) continue;
          const page = `/${file}`;
          const html = await read(page);
          /** @type {Set<string>} */
          const parts = new Set();
          for (const [, src] of html.matchAll(
            /<script type="module" src="(\/[^"]+)"/g,
          ))
            await add(src, parts);
          const links = [...parts].map(
            (src) => `<link rel="modulepreload" href="${src}">`,
          );
          if (links.length > 0)
            await writeFile(
              new URL(`.${page}`, dir),
              html
                .replace('</head>', `${links.join('')}</head>`)
                .replaceAll(
                  '<script type="module" src=',
                  '<script type="module" async src=',
                ),
            );
        }
      },
    },
  };
}
