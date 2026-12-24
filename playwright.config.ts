import { defineConfig, devices } from '@playwright/test';

// Its own port, so it never reuses a developer's `astro preview` on the default 4321.
const port = Number(process.env.E2E_PORT ?? 4329);
// Headless Chromium draws WebGL on the CPU unless told otherwise: too slow for the hero, which then
// stops and leaves its poster. Every Mac has Metal, and CI runs on macOS.
const gpu =
  process.platform === 'darwin'
    ? ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist']
    : [];
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    launchOptions: { args: gpu },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Tests run against the static production build, not the dev server.
  // --ignore-lock keeps `astro preview` in the foreground: Astro 7 otherwise moves it to the
  // background when an AI agent runs it, and Playwright would see the command exit.
  // E2E_FIXTURES=1 adds the test-only pages in e2e/fixtures/ (see astro.config.mjs).
  webServer: {
    command: `npm run build && npm run preview -- --host 127.0.0.1 --port ${port} --ignore-lock`,
    env: { E2E_FIXTURES: '1' },
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
