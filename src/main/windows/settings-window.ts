import { BrowserWindow } from 'electron'
import { IPC } from '@shared/ipc-channels'
import { preloadPath, loadRenderer } from '../util/paths'

let settingsWin: BrowserWindow | null = null

/** Open (or focus) the settings window. */
export function openSettingsWindow(initialTab?: string): BrowserWindow {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.show()
    settingsWin.focus()
    if (initialTab) settingsWin.webContents.send(IPC.SETTINGS_NAVIGATE, initialTab)
    return settingsWin
  }

  settingsWin = new BrowserWindow({
    width: 940,
    height: 700,
    minWidth: 720,
    minHeight: 520,
    show: true,
    title: 'BOL',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    // Nudge the traffic lights to sit centered in the draggable title strip.
    ...(process.platform === 'darwin'
      ? { trafficLightPosition: { x: 16, y: 18 } }
      : {}),
    webPreferences: {
      preload: preloadPath('settings'),
      contextIsolation: true,
      nodeIntegration: false,
      // Bundled preload require()s a shared chunk; the default sandbox forbids
      // relative require, which would abort the preload before the contextBridge
      // is exposed. contextIsolation keeps the renderer isolated.
      sandbox: false
    }
  })

  loadRenderer(settingsWin, 'settings')

  if (initialTab) {
    settingsWin.webContents.once('did-finish-load', () => {
      settingsWin?.webContents.send('settings:navigate', initialTab)
    })
  }

  settingsWin.on('closed', () => {
    settingsWin = null
  })

  return settingsWin
}

export function getSettingsWindow(): BrowserWindow | null {
  return settingsWin && !settingsWin.isDestroyed() ? settingsWin : null
}
