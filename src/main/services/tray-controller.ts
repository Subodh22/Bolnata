/**
 * BOL — Tray controller (main process).
 *
 * Owns the system-tray icon + context menu. Reflects the current recorder
 * state via icon + tooltip, exposes Pause/Resume + language in the menu, and
 * routes menu clicks back to the app through `deps.onCommand`.
 *
 * Icons are loaded lazily from `deps.iconsDir/<state>.png`. A missing or empty
 * icon falls back to an empty `nativeImage` so the tray never crashes. On macOS
 * a `<state>Template.png` is preferred when present (auto light/dark tinting).
 */

import path from 'node:path'
import fs from 'node:fs'
import { Menu, Tray, nativeImage, type NativeImage, type MenuItemConstructorOptions } from 'electron'

import type { RecorderState, TrayController, TrayAction } from '@shared/types'

interface TrayControllerDeps {
  iconsDir: string
  onCommand(action: TrayAction, arg?: string): void
}

/** Recorder states that map to a dedicated tray icon file. */
type IconState = 'idle' | 'listening' | 'transcribing' | 'error'

const ICON_STATES: readonly IconState[] = ['idle', 'listening', 'transcribing', 'error']

/** Human label per recorder state for the tooltip. */
const STATE_LABEL: Record<RecorderState, string> = {
  idle: 'idle',
  listening: 'listening',
  transcribing: 'transcribing',
  error: 'error',
  paused: 'paused'
}

export function createTrayController(deps: TrayControllerDeps): TrayController {
  const isMac = process.platform === 'darwin'

  let tray: Tray | null = null
  let currentState: RecorderState = 'idle'
  let paused = false
  let language = ''

  /** Cache of loaded icons keyed by their resolved file path. */
  const iconCache = new Map<string, NativeImage>()

  /**
   * Resolve and load the icon for an icon-state, preferring a macOS Template
   * variant. Never throws: a missing/empty file yields an empty image.
   */
  function loadIcon(state: IconState): NativeImage {
    const candidates: string[] = []
    if (isMac) {
      candidates.push(path.join(deps.iconsDir, `${state}Template.png`))
    }
    candidates.push(path.join(deps.iconsDir, `${state}.png`))

    for (const file of candidates) {
      const cached = iconCache.get(file)
      if (cached) return cached
      try {
        const stat = fs.statSync(file)
        if (!stat.isFile() || stat.size === 0) continue
        const img = nativeImage.createFromPath(file)
        if (img.isEmpty()) continue
        // A *Template.png on mac should be treated as a template image.
        if (isMac && file.endsWith('Template.png')) {
          img.setTemplateImage(true)
        }
        iconCache.set(file, img)
        return img
      } catch {
        // File missing or unreadable — try the next candidate.
        continue
      }
    }

    return nativeImage.createEmpty()
  }

  /**
   * For non-template icons we visually "dim" while paused by lowering the
   * effective state to the idle icon when paused and idle-ish. Template images
   * are tinted by the OS so we leave them alone.
   */
  function iconForCurrentState(): NativeImage {
    const iconState: IconState = ICON_STATES.includes(currentState as IconState)
      ? (currentState as IconState)
      : 'idle'
    return loadIcon(iconState)
  }

  function tooltipForCurrentState(): string {
    const base = `BOL — ${STATE_LABEL[currentState]}`
    if (paused) return `BOL — paused`
    return base
  }

  function buildMenu(): Menu {
    const template: MenuItemConstructorOptions[] = [
      {
        label: 'Start / Stop Dictation',
        click: () => deps.onCommand('toggleRecord')
      },
      paused
        ? { label: 'Resume', click: () => deps.onCommand('resume') }
        : { label: 'Pause', click: () => deps.onCommand('pause') },
      { type: 'separator' }
    ]

    if (language) {
      template.push({
        label: `Language: ${language}`,
        enabled: false
      })
      template.push({ type: 'separator' })
    }

    template.push(
      { label: 'Open History', click: () => deps.onCommand('openHistory') },
      { label: 'Settings…', click: () => deps.onCommand('openSettings') },
      { type: 'separator' },
      { label: 'Quit BOL', click: () => deps.onCommand('quit') }
    )

    return Menu.buildFromTemplate(template)
  }

  function refreshMenu(): void {
    if (!tray) return
    try {
      tray.setContextMenu(buildMenu())
    } catch (err) {
      console.error('[tray] failed to set context menu', err)
    }
  }

  function refreshIcon(): void {
    if (!tray) return
    try {
      tray.setImage(iconForCurrentState())
      tray.setToolTip(tooltipForCurrentState())
    } catch (err) {
      console.error('[tray] failed to update icon', err)
    }
  }

  return {
    init(): void {
      if (tray) return
      try {
        tray = new Tray(loadIcon('idle'))
        tray.setToolTip(tooltipForCurrentState())
        tray.setContextMenu(buildMenu())
        // Left-click toggles dictation as a convenience (no-op if disabled OS-side).
        tray.on('click', () => {
          try {
            deps.onCommand('toggleRecord')
          } catch (err) {
            console.error('[tray] click handler failed', err)
          }
        })
      } catch (err) {
        console.error('[tray] failed to create tray', err)
        tray = null
      }
    },

    setState(s: RecorderState): void {
      currentState = s
      // Keep `paused` flag and the explicit 'paused' state loosely in sync so
      // the tooltip + menu remain coherent regardless of which is driven.
      if (s === 'paused') paused = true
      refreshIcon()
    },

    setLanguage(lang: string): void {
      language = lang
      refreshMenu()
    },

    setPaused(p: boolean): void {
      paused = p
      refreshMenu()
      refreshIcon()
    },

    dispose(): void {
      if (!tray) return
      try {
        tray.destroy()
      } catch (err) {
        console.error('[tray] failed to destroy tray', err)
      } finally {
        tray = null
        iconCache.clear()
      }
    }
  }
}
