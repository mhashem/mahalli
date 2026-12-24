import { defineConfig, devices } from '@playwright/test';
import { GALLERY, GALLERY_PORT, PORT } from './e2e/where.ts';

const local = process.env.CI ? {} : { launchOptions: { executablePath: '/usr/bin/google-chrome' } };

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  workers: 2,
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure', ...local },
  projects: [
    {
      name: 'tablet',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, hasTouch: true },
    },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
  webServer: [
    {
      command: `npx vite preview --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: `npx vite --port ${GALLERY_PORT} --strictPort`,
      url: GALLERY,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
