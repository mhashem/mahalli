import { defineConfig, devices } from '@playwright/test';
import { GALLERY, GALLERY_PORT, PORT } from './e2e/where.ts';

const local = process.env.CI ? {} : { launchOptions: { executablePath: '/usr/bin/google-chrome' } };

const DAY = '**/full/*.spec.ts';
const PICTURES = '**/pictures/*.spec.ts';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  workers: 2,
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure', ...local },
  projects: [
    // `npm run screens` writes docs/screens; it is not a check
    ...(process.env.SCREENS ? [{ name: 'pictures', testMatch: PICTURES }] : []),
    // a story with devices of its own, so once is enough
    { name: 'day', testMatch: DAY, use: { actionTimeout: 15_000 } },
    {
      name: 'tablet',
      testIgnore: [DAY, PICTURES],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, hasTouch: true },
    },
    { name: 'phone', testIgnore: [DAY, PICTURES], use: { ...devices['Pixel 7'] } },
  ],
  // `--bypass-lock`: they may run next to `npm run dev`, or right after a run that was cut
  webServer: [
    {
      command: `npx vite preview --port ${PORT} --strictPort --bypass-lock`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: `npx vite --port ${GALLERY_PORT} --strictPort --bypass-lock`,
      url: GALLERY,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
