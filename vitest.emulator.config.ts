import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { include: ['tests/firebase.rules.ts', 'tests/archive.firebase.rules.ts', 'tests/receipt.firebase.rules.ts'], fileParallelism: false, testTimeout: 35_000, hookTimeout: 20_000 },
})
