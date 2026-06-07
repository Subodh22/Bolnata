import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// Mirror the `@shared` alias used by electron.vite.config.ts so unit tests can
// import shared modules the same way the app does.
export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared')
    }
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts']
  }
})
