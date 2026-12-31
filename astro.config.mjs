// @ts-check
import { defineConfig, fontProviders } from 'astro/config';
import mdx from '@astrojs/mdx';
import tailwindcss from '@tailwindcss/vite';
import { preloadScripts } from './scripts/build/preload-scripts.mjs';

export default defineConfig({
  site: 'https://www.zkralec.dev',
  integrations: [mdx(), preloadScripts()],
  // In the page itself, so that nothing on it waits for one more trip to the server.
  build: { inlineStylesheets: 'always' },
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
  ],
  vite: {
    plugins: [tailwindcss()],
    build: {
      // Tailwind 4's browser floor.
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
