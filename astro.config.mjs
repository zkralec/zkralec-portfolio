// @ts-check
import { defineConfig, fontProviders } from 'astro/config';
import mdx from '@astrojs/mdx';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Test-only pages from e2e/fixtures/, for states the real content never renders.
 * playwright.config.ts sets E2E_FIXTURES=1; production builds never route them.
 * @type {import('astro').AstroIntegration}
 */
const e2eFixtures = {
  name: 'e2e-fixtures',
  hooks: {
    'astro:config:setup': ({ injectRoute }) => {
      injectRoute({
        pattern: '/__e2e/resume-fallback',
        entrypoint: './e2e/fixtures/resume-fallback.astro',
      });
    },
  },
};

const lab = './src/assets/lab/direction/fonts';

// The tiny crew study at /lab/tiny-crew, and no other page: a display cut with only the headline's
// letters and two weights of text for each look, all under the OFL, licenses next to the files
// (scripts/tiny-crew/fonts.py).
/** @typedef {Parameters<ReturnType<typeof fontProviders.local>['resolveFont']>[0]['options']} Local */
/** @type {(look: string, kind: string, files: NonNullable<Local>['variants']) => any} */
const cut = (look, kind, variants) => ({
  provider: fontProviders.local(),
  name: `Crew ${look} ${kind}`,
  cssVariable: `--font-${look}-${kind}`,
  fallbacks: ['sans-serif'],
  options: { variants },
});
const crewFonts = './src/assets/lab/tiny-crew/fonts';
const crew = ['calibre', 'night'].flatMap((look) => [
  cut(look, 'display', [
    {
      src: [`${crewFonts}/${look}-display.woff2`],
      weight: 400,
      style: 'normal',
    },
  ]),
  cut(look, 'text', [
    { src: [`${crewFonts}/${look}-text.woff2`], weight: 400, style: 'normal' },
    {
      src: [`${crewFonts}/${look}-strong.woff2`],
      weight: 700,
      style: 'normal',
    },
  ]),
]);

export default defineConfig({
  site: 'https://www.zkralec.dev',
  integrations: [
    react(),
    mdx(),
    ...(process.env.E2E_FIXTURES === '1' ? [e2eFixtures] : []),
  ],
  // compressHTML keeps Astro 7's default, 'jsx': the templates were ported from JSX,
  // so JSX whitespace rules reproduce the exact text the React build rendered.
  // Self-hosted at build time, with size-adjusted fallbacks (optimizedFallbacks, on by default).
  // BaseLayout renders a <Font> for each and preloads the display face. Arrows are inline SVG
  // (src/components/ui/Arrow.astro), so no font needs arrow glyphs.
  fonts: [
    {
      provider: fontProviders.fontshare(),
      name: 'General Sans',
      cssVariable: '--font-general-sans',
      weights: [400, 500, 600],
      styles: ['normal'],
      fallbacks: ['sans-serif'],
    },
    {
      provider: fontProviders.fontshare(),
      name: 'Clash Display',
      cssVariable: '--font-clash-display',
      weights: [500],
      styles: ['normal'],
      fallbacks: ['sans-serif'],
    },
    {
      provider: fontProviders.google(),
      name: 'IBM Plex Mono',
      cssVariable: '--font-plex-mono',
      weights: [400, 500],
      styles: ['normal'],
      subsets: ['latin'],
      fallbacks: ['monospace'],
    },
    // The art direction study at /lab/direction, and no other page: subsets of four families, all
    // under the SIL Open Font License 1.1. The licenses are next to the files.
    {
      provider: fontProviders.local(),
      name: 'Anybody Black',
      cssVariable: '--font-anybody-black',
      fallbacks: ['sans-serif'],
      options: {
        variants: [
          {
            src: [`${lab}/anybody-black.woff2`],
            weight: 900,
            style: 'normal',
            stretch: '50% 150%',
          },
        ],
      },
    },
    {
      provider: fontProviders.local(),
      name: 'Anybody',
      cssVariable: '--font-anybody',
      fallbacks: ['sans-serif'],
      options: {
        variants: [
          { src: [`${lab}/anybody-text.woff2`], weight: 500, style: 'normal' },
          { src: [`${lab}/anybody-bold.woff2`], weight: 700, style: 'normal' },
        ],
      },
    },
    {
      provider: fontProviders.local(),
      name: 'B612',
      cssVariable: '--font-b612',
      fallbacks: ['sans-serif'],
      options: {
        variants: [
          { src: [`${lab}/b612-regular.woff2`], weight: 400, style: 'normal' },
          { src: [`${lab}/b612-bold.woff2`], weight: 700, style: 'normal' },
        ],
      },
    },
    {
      provider: fontProviders.local(),
      name: 'Kalnia',
      cssVariable: '--font-kalnia',
      fallbacks: ['serif'],
      options: {
        variants: [
          {
            src: [`${lab}/kalnia-hairline.woff2`],
            weight: 150,
            style: 'normal',
          },
        ],
      },
    },
    {
      provider: fontProviders.local(),
      name: 'Ysabeau',
      cssVariable: '--font-ysabeau',
      fallbacks: ['sans-serif'],
      options: {
        variants: [
          { src: [`${lab}/ysabeau-text.woff2`], weight: 450, style: 'normal' },
        ],
      },
    },
    ...crew,
  ],
  vite: {
    plugins: [tailwindcss()],
    build: {
      // Tailwind 4's browser floor. Keeps prefixes the CRA build's autoprefixer added,
      // such as -webkit-backdrop-filter on the sticky header (Safari < 18).
      cssTarget: [
        'chrome111',
        'edge111',
        'firefox128',
        'safari16.4',
        'ios16.4',
      ],
    },
  },
});
