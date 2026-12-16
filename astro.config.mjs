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

export default defineConfig({
  site: 'https://www.zkralec.dev',
  integrations: [
    react(),
    mdx(),
    ...(process.env.E2E_FIXTURES === '1' ? [e2eFixtures] : []),
  ],
  // compressHTML keeps Astro 7's default, 'jsx': the templates were ported from JSX,
  // so JSX whitespace rules reproduce the exact text the React build rendered.
  fonts: [
    // Self-hosted at build time; same families and weights the Google Fonts @import loaded.
    // optimizedFallbacks is off so glyphs these fonts lack (the → ↗ ↘ arrows) still fall
    // back to the system sans-serif, as they did on the CRA site, not to a resized Arial.
    {
      provider: fontProviders.google(),
      name: 'Manrope',
      cssVariable: '--font-manrope',
      weights: [400, 500, 600, 700, 800],
      styles: ['normal'],
      subsets: ['latin'],
      fallbacks: ['sans-serif'],
      optimizedFallbacks: false,
    },
    {
      provider: fontProviders.google(),
      name: 'Space Grotesk',
      cssVariable: '--font-space-grotesk',
      weights: [500, 700],
      styles: ['normal'],
      subsets: ['latin'],
      fallbacks: ['sans-serif'],
      optimizedFallbacks: false,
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
