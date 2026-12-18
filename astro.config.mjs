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
      name: 'Martian Mono',
      cssVariable: '--font-martian-mono',
      weights: [400, 500],
      styles: ['normal'],
      subsets: ['latin'],
      fallbacks: ['monospace'],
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
