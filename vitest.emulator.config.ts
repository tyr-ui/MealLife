import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { include: ['tests/firebase.rules.ts'], testTimeout: 35_000, hookTimeout: 20_000 },
})
