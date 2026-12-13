import { defineConfig } from 'vitest/config'
export default defineConfig({
  server: { proxy: { '/api': 'http://127.0.0.1:3000' } },
  // Short timeout and shuffled order are deliberate: both are sources of flakiness.
  test: { include: ['tests/**/*.test.ts'], testTimeout: 400, sequence: { shuffle: { tests: true } } },
})
