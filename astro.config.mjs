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
const twoSided = './src/assets/lab/two-sided/fonts';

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
    // The two-sided page at /lab/two-sided, and no other page: subsets of Besley, Libre Franklin and
    // Monaspace Xenon (renamed, as its license asks of a changed copy), under the same license.
    {
      provider: fontProviders.local(),
      name: 'Two Sided Slab',
      cssVariable: '--font-two-sided-slab',
      fallbacks: ['serif'],
      options: {
        variants: [
          {
            src: [`${twoSided}/besley-800.woff2`],
            weight: 800,
            style: 'normal',
          },
        ],
      },
    },
    {
      provider: fontProviders.local(),
      name: 'Two Sided Text',
      cssVariable: '--font-two-sided-text',
      fallbacks: ['sans-serif'],
      options: {
        variants: [
          {
            src: [`${twoSided}/franklin.woff2`],
            weight: '400 700',
            style: 'normal',
          },
        ],
      },
    },
    {
      provider: fontProviders.local(),
      name: 'Two Sided Code',
      cssVariable: '--font-two-sided-code',
      fallbacks: ['monospace'],
      options: {
        variants: [
          { src: [`${twoSided}/code-450.woff2`], weight: 450, style: 'normal' },
        ],
      },
    },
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
