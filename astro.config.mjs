// @ts-check
import { defineConfig, fontProviders } from 'astro/config';
import mdx from '@astrojs/mdx';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  site: 'https://www.zkralec.dev',
  integrations: [react(), mdx()],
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
