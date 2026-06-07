import { BrowserWindow } from 'electron'
import { preloadPath, loadRenderer } from '../util/paths'

/**
 * Hidden window that owns microphone capture (getUserMedia / Web Audio only
 * exist in a renderer). It has no visible UI and lives for the app's lifetime.
 */
export function createRecorderWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 320,
    height: 200,
    show: false,
    skipTaskbar: true,
    webPreferences: {
      preload: preloadPath('recorder'),
      contextIsolation: true,
      nodeIntegration: false,
      // Bundled preload require()s a shared chunk; the default sandbox forbids
      // relative require, which would abort the preload before the contextBridge
      // is exposed. contextIsolation keeps the renderer isolated.
      sandbox: false,
      // Keep the hidden window active so audio capture isn't throttled.
      backgroundThrottling: false
    }
  })
  loadRenderer(win, 'recorder')
  return win
}
