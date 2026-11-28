import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  testMatch: 'shared.firebase.ts',
  outputDir: 'test-results/shared',
  timeout: 60_000,
  use: {
    ...devices['iPhone SE'],
    baseURL: 'http://127.0.0.1:5009',
    actionTimeout: 10_000,
  },
  projects: [
    { name: 'webkit' },
  ],
})
