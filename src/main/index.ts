import { app, BrowserWindow } from 'electron'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'

import { IPC } from '@shared/ipc-channels'
import type { HudState, PermissionStatus, TrayAction } from '@shared/types'

import { createSettingsStore } from './services/settings-store'
import { createDictionaryStore } from './services/dictionary-store'
import { createHistoryStore } from './services/history-store'
import { createModelManager } from './services/model-manager'
import { createTranscriptionService } from './services/transcription-service'
import { createTextInjector } from './services/text-injector'
import { createPermissionsManager } from './services/permissions-manager'
import { createLaunchAtLogin } from './services/launch-at-login'
import { createHotkeyManager } from './services/hotkey-manager'
import { createAudioRecorder } from './services/audio-recorder'
import { createPerAppModeResolver } from './services/per-app-mode-resolver'
import { createTrayController } from './services/tray-controller'
import { createModesStore } from './services/modes-store'

import { createDictationController } from './dictation-controller'
import { registerIpc } from './ipc-router'
import { createRecorderWindow } from './windows/recorder-window'
import { createHudWindow } from './windows/hud-window'
import { openSettingsWindow, getSettingsWindow } from './windows/settings-window'

app.setName('BOL')

let isQuitting = false
let disposeIpc: (() => void) | null = null

// Single-instance: focus the existing app instead of launching a second copy.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => openSettingsWindow())
  bootstrap()
}

function resourcesDir(sub: string): string {
  const base = app.isPackaged
    ? join(process.resourcesPath, 'resources')
    : join(app.getAppPath(), 'resources')
  return join(base, sub)
}

function shouldEnableGlobalHook(status: PermissionStatus): boolean {
  const acc = status.accessibility === 'granted'
  const input = status.inputMonitoring === 'granted' || status.inputMonitoring === 'unsupported'
  return acc && input
}

async function bootstrap(): Promise<void> {
  await app.whenReady()

  if (process.platform === 'darwin') app.dock?.hide()

  // --- paths ----------------------------------------------------------
  const userData = app.getPath('userData')
  const modelsDir = join(userData, 'models')
  const dbPath = join(userData, 'history.db')
  mkdirSync(modelsDir, { recursive: true })

  // --- stores & services ---------------------------------------------
  const settings = createSettingsStore()
  const dictionary = createDictionaryStore()
  const history = createHistoryStore({ dbPath })
  const modes = createModesStore()
  const modelManager = createModelManager({ modelsDir })
  const transcription = createTranscriptionService({
    getModelPath: (id) => modelManager.getModelPath(id),
    getKeepWarmMs: () => settings.get().models.keepWarmMs
  })
  const injector = createTextInjector()
  const permissions = createPermissionsManager()
  const launchAtLogin = createLaunchAtLogin()
  const hotkey = createHotkeyManager()

  // --- windows --------------------------------------------------------
  const recorderWin = createRecorderWindow()
  const hudWin = createHudWindow()

  recorderWin.webContents.on('render-process-gone', (_event, details) => {
    console.error('[recorder] renderer crashed:', details.reason)
    if (!recorderWin.isDestroyed()) recorderWin.webContents.reload()
  })
  recorderWin.on('unresponsive', () => {
    console.error('[recorder] renderer unresponsive, reloading')
    if (!recorderWin.isDestroyed()) recorderWin.webContents.reload()
  })

  const audioRecorder = createAudioRecorder({
    getWebContents: () => (recorderWin.isDestroyed() ? null : recorderWin.webContents)
  })

  const resolver = createPerAppModeResolver({
    getModes: () => modes.listModes(),
    getRules: () => modes.getRules(),
    getDefaultModeId: () => settings.get().general.defaultMode
  })

  const tray = createTrayController({
    iconsDir: resourcesDir('icons'),
    onCommand: (action: TrayAction) => handleTrayCommand(action)
  })

  // --- broadcast helper ----------------------------------------------
  const sendToSettings = (channel: string, payload: unknown): void => {
    getSettingsWindow()?.webContents.send(channel, payload)
  }

  // --- HUD visibility + state ----------------------------------------
  let hudHideTimer: ReturnType<typeof setTimeout> | null = null
  const onHud = (s: HudState): void => {
    if (!hudWin.isDestroyed()) hudWin.webContents.send(IPC.HUD_STATE, s)
    if (hudHideTimer) {
      clearTimeout(hudHideTimer)
      hudHideTimer = null
    }
    const wantsHud = settings.get().hud.show
    if (s.state === 'idle' || s.state === 'paused') {
      hudHideTimer = setTimeout(() => {
        if (!hudWin.isDestroyed()) hudWin.hide()
      }, 200)
    } else if (wantsHud && !hudWin.isDestroyed() && !hudWin.isVisible()) {
      hudWin.showInactive()
    }
  }

  // --- dictation controller ------------------------------------------
  const controller = createDictationController({
    hotkey,
    recorder: audioRecorder,
    transcription,
    injector,
    history,
    dictionary,
    resolver,
    settings,
    tray,
    onHud,
    onState: (s) => sendToSettings(IPC.DICTATION_STATE, s),
    onTranscript: (e) => {
      sendToSettings(IPC.HIST_ADDED, e)
      sendToSettings(IPC.DICTATION_TRANSCRIPT, e)
    }
  })

  function handleTrayCommand(action: TrayAction): void {
    switch (action) {
      case 'toggleRecord':
        void controller.toggle()
        break
      case 'pause':
        controller.setPaused(true)
        break
      case 'resume':
        controller.setPaused(false)
        break
      case 'openSettings':
        openSettingsWindow()
        break
      case 'openHistory':
        openSettingsWindow('History')
        break
      case 'quit':
        isQuitting = true
        app.quit()
        break
      default:
        break
    }
  }

  tray.init()

  // --- IPC ------------------------------------------------------------
  disposeIpc = registerIpc({
    settings,
    dictionary,
    history,
    modelManager,
    modes,
    permissions,
    injector,
    launchAtLogin,
    controller,
    sendToSettings
  })

  // --- hotkeys gated by permission -----------------------------------
  const status = await permissions.getStatus()
  await hotkey.init(settings.get().hotkeys, { enableGlobalHook: shouldEnableGlobalHook(status) })

  // React to settings changes (rebind hotkeys, broadcast to UI).
  settings.onChange((s) => {
    hotkey.updateConfig(s.hotkeys)
    sendToSettings(IPC.SETTINGS_CHANGED, s)
  })

  // React to permission changes (enable the global hook once granted).
  permissions.onChange((st) => {
    sendToSettings(IPC.PERM_CHANGED, st)
    void hotkey.setGlobalHookEnabled(shouldEnableGlobalHook(st))
  })

  // Enforce launch-at-login preference at startup.
  try {
    launchAtLogin.set(settings.get().general.launchAtLogin)
  } catch (err) {
    console.error('launchAtLogin sync failed', err)
  }

  // --- first run ------------------------------------------------------
  if (!settings.get().general.onboardingCompleted) {
    openSettingsWindow('Permissions')
  } else if (!modelManager.isInstalled(settings.get().models.defaultModel)) {
    // Default model not downloaded yet — guide the user to the Models tab.
    openSettingsWindow('Models')
  }

  // --- lifecycle ------------------------------------------------------
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().filter((w) => w !== recorderWin && w !== hudWin).length === 0) {
      openSettingsWindow()
    }
  })

  app.on('before-quit', () => {
    isQuitting = true
    try {
      controller.dispose()
      hotkey.dispose()
      tray.dispose()
      disposeIpc?.()
      history.close()
      void transcription.release()
    } catch (err) {
      console.error('shutdown error', err)
    }
  })
}

// Tray app: keep running after all windows close (do not quit on macOS/Windows).
app.on('window-all-closed', () => {
  if (!isQuitting) return
  app.quit()
})
