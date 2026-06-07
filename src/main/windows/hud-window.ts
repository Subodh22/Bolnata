import { BrowserWindow, screen } from 'electron'
import { preloadPath, loadRenderer } from '../util/paths'

/**
 * Frameless, transparent, always-on-top overlay near the bottom-center of the
 * primary display. Click-through and hidden from screen capture.
 */
export function createHudWindow(): BrowserWindow {
  const { workArea } = screen.getPrimaryDisplay()
  const width = 300
  const height = 140

  const win = new BrowserWindow({
    width,
    height,
    x: Math.round(workArea.x + (workArea.width - width) / 2),
    y: Math.round(workArea.y + workArea.height - height - 80),
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    hasShadow: false,
    focusable: false,
    alwaysOnTop: true,
    webPreferences: {
      preload: preloadPath('hud'),
      contextIsolation: true,
      nodeIntegration: false,
      // Bundled preload require()s a shared chunk; the default sandbox forbids
      // relative require, which would abort the preload before the contextBridge
      // is exposed. contextIsolation keeps the renderer isolated.
      sandbox: false
    }
  })

  win.setAlwaysOnTop(true, 'screen-saver')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  win.setIgnoreMouseEvents(true, { forward: true })
  try {
    win.setContentProtection(true) // hide from screen capture / sharing
  } catch {
    /* not supported on this platform */
  }

  loadRenderer(win, 'hud')
  return win
}
