// Calibration screen browser suite: the real card on its story page, served by the Vite dev server. Not part of the default run.
//   E2E_CALIBRATE_SHOTS=1 pnpm exec playwright test -c src/app/screens/calibration/story/playwright.calibrate-plain.config.ts
// Screenshots go to docs/screenshots/calibrate-plain/.
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const executablePath = process.env['PW_CHROMIUM_PATH'] ?? '/opt/pw-browsers/chromium';
export const CALIBRATE_STORY_PORT = Number(process.env['CALIBRATE_STORY_PORT'] ?? 5312);

export default defineConfig({
  testDir: '.',
  testMatch: /calibrate-plain\.spec\.ts$/,
  outputDir: join(process.cwd(), 'test-results', 'calibrate-plain-pw'),
  reporter: 'list',
  timeout: 60_000,
  workers: 1,
  webServer: {
    command: `pnpm exec vite --port ${CALIBRATE_STORY_PORT} --strictPort`,
    url: `http://localhost:${CALIBRATE_STORY_PORT}/src/app/screens/calibration/story/index.html`,
    reuseExistingServer: true,
    timeout: 60_000,
  },
  use: { baseURL: `http://localhost:${CALIBRATE_STORY_PORT}` },
  projects: [
    {
      name: 'chromium-calibrate',
      use: { ...devices['Desktop Chrome'], launchOptions: { executablePath, args: ['--no-sandbox'] } },
    },
  ],
});
