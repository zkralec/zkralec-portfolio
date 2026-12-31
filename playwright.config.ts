import { defineConfig, devices } from '@playwright/test';

// Its own port, so it never reuses a developer's `astro preview` on the default 4321.
const port = Number(process.env.E2E_PORT ?? 4329);
const baseURL = `http://127.0.0.1:${port}`;
// The light needs WebGL 2. Every Mac has a graphics card for it, once headless Chromium is told to use that. CI's
// Linux machines have none, so there the processor draws the page: slower, but the same. E2E_SOFTWARE=1 does that on a
// Mac too, to see what CI sees.
const graphics =
  process.platform === 'darwin' && !process.env.E2E_SOFTWARE
    ? ['--enable-gpu', '--use-angle=metal']
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: process.env.CI ? 90_000 : 30_000,
  expect: { timeout: process.env.CI ? 15_000 : 5_000 },
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL,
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
    timeout: 120_000,
  },
});
