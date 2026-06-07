import { join } from 'node:path'
import type { BrowserWindow } from 'electron'

/** Absolute path to a window's compiled preload script (out/preload/<name>-preload.js). */
export function preloadPath(name: 'recorder' | 'settings' | 'hud'): string {
  return join(__dirname, `../preload/${name}-preload.js`)
}

/**
 * Load a renderer entry into a window. In dev electron-vite serves the renderer
 * from ELECTRON_RENDERER_URL; in production we load the built HTML file.
 */
export function loadRenderer(win: BrowserWindow, name: 'recorder' | 'settings' | 'hud'): void {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    void win.loadURL(`${devUrl}/${name}/${name}.html`)
  } else {
    void win.loadFile(join(__dirname, `../renderer/${name}/${name}.html`))
  }
}
