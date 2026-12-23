import { defineConfig } from 'vitest/config'
import { cpuPool } from './config/vitest.mjs'

export default defineConfig({
  test: {
    environment: 'node',
    globalSetup: [cpuPool],
    projects: [
      {
        test: {
          name: 'unit',
          include: ['tests/**/*.test.mjs'],
          exclude: ['tests/**/*.slow.test.mjs'],
        },
      },
      {
        test: {
          name: 'slow',
          include: ['tests/**/*.slow.test.mjs'],
          testTimeout: 180_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
})
