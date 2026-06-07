import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

// Native / main-process modules that must NOT be bundled — they are loaded from
// node_modules at runtime and unpacked from the asar archive.
const NATIVE_EXTERNALS = [
  '@fugood/whisper.node',
  'uiohook-napi',
  '@nut-tree-fork/nut-js',
  'better-sqlite3',
  'node-mac-permissions'
]

const alias = {
  '@shared': resolve(__dirname, 'src/shared')
}

export default defineConfig({
  main: {
    resolve: { alias },
    plugins: [externalizeDepsPlugin({ exclude: [] })],
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/main/index.ts') },
        external: NATIVE_EXTERNALS
      }
    }
  },
  preload: {
    resolve: { alias },
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          'recorder-preload': resolve(__dirname, 'src/preload/recorder-preload.ts'),
          'settings-preload': resolve(__dirname, 'src/preload/settings-preload.ts'),
          'hud-preload': resolve(__dirname, 'src/preload/hud-preload.ts')
        }
      }
    }
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    resolve: { alias },
    plugins: [react()],
    build: {
      rollupOptions: {
        input: {
          recorder: resolve(__dirname, 'src/renderer/recorder/recorder.html'),
          hud: resolve(__dirname, 'src/renderer/hud/hud.html'),
          settings: resolve(__dirname, 'src/renderer/settings/settings.html')
        }
      }
    }
  }
})
