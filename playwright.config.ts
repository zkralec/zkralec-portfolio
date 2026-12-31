import { defineConfig, devices } from '@playwright/test';
import { patience, software } from './e2e/machine';

// Its own port, so it never reuses a developer's `astro preview` on the default 4321.
const port = Number(process.env.E2E_PORT ?? 4329);
const baseURL = `http://127.0.0.1:${port}`;
// The light needs WebGL 2. Every Mac has a graphics card for it, once headless Chromium is told to use that.
const graphics = software
  ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  : ['--enable-gpu', '--use-angle=metal'];

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000 * patience,
  expect: { timeout: 5_000 * patience },
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL,
    // The smaller build that Playwright takes otherwise doesn't scroll for a finger on Linux.
    channel: process.platform === 'linux' ? 'chromium' : undefined,
    trace: 'retain-on-failure',
    launchOptions: { args: [...graphics, '--ignore-gpu-blocklist'] },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Tests run against the static production build, not the dev server.
  // --ignore-lock keeps `astro preview` in the foreground: Astro 7 otherwise moves it to the
  // background when an AI agent runs it, and Playwright would see the command exit.
  webServer: {
    command: `npm run build && npm run preview -- --host 127.0.0.1 --port ${port} --ignore-lock`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
});
