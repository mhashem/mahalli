import { defineConfig, devices } from '@playwright/test';

const local = process.env.CI ? {} : { launchOptions: { executablePath: '/usr/bin/google-chrome' } };

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  workers: 2,
  use: { baseURL: 'http://localhost:4173', trace: 'retain-on-failure', ...local },
  projects: [
    {
      name: 'tablet',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, hasTouch: true },
    },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'npm run preview',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
  },
});
