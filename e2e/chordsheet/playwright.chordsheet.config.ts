// Page reader (src/chordsheet) in a real browser on generated lead sheets. Chromium only; no dev server needed.
//   pnpm exec playwright test -c e2e/chordsheet/playwright.chordsheet.config.ts
import { defineConfig, devices } from '@playwright/test';

process.env['E2E_CHORDSHEET'] = '1';

const executablePath = process.env['PW_CHROMIUM_PATH'] ?? '/opt/pw-browsers/chromium';

export default defineConfig({
  testDir: '.',
  reporter: 'list',
  timeout: 180_000,
  workers: 1,
  projects: [{ name: 'chromium-chordsheet', use: { ...devices['Desktop Chrome'], launchOptions: { executablePath, args: ['--no-sandbox'] } } }],
});
