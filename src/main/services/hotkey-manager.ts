/**
 * BOL — HotkeyManager (Agent A, main process).
 *
 * Global key down/up via `uiohook-napi`; Electron `globalShortcut` for the
 * toggle-mode accelerator fallback (works without Accessibility / the hook).
 *
 * The global hook is started ONLY when `enableGlobalHook` is true — calling
 * `uIOhook.start()` without the OS-level key-listen permission
 * (Accessibility / Input Monitoring) can crash the process. Everything is
 * wrapped in try/catch so a missing native binary degrades gracefully.
 */

import { globalShortcut } from 'electron'

import type {
  HotkeyConfig,
  HotkeyEvent,
  HotkeyManager,
  Unsubscribe
} from '@shared/types'

/* ------------------------------------------------------------------ *\
   uiohook-napi lazy loading + typing
\* ------------------------------------------------------------------ */

interface UiohookKeyboardEvent {
  keycode: number
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
}

interface UiohookLike {
  on(evt: 'keydown' | 'keyup', cb: (e: UiohookKeyboardEvent) => void): unknown
  off?(evt: 'keydown' | 'keyup', cb: (e: UiohookKeyboardEvent) => void): unknown
  removeListener?(evt: string, cb: (...args: unknown[]) => void): unknown
  start(): void
  stop(): void
}

interface UiohookModule {
  uIOhook: UiohookLike
  UiohookKey: Record<string, number>
}

/** Holds the lazily-required module, or null if it failed to load. */
let uiohookModule: UiohookModule | null | undefined

function loadUiohook(): UiohookModule | null {
  if (uiohookModule !== undefined) return uiohookModule
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('uiohook-napi') as UiohookModule
    if (!mod || !mod.uIOhook || !mod.UiohookKey) {
      console.error('[hotkey-manager] uiohook-napi loaded but missing exports')
      uiohookModule = null
      return null
    }
    uiohookModule = mod
    return mod
  } catch (err) {
    console.error('[hotkey-manager] failed to load uiohook-napi:', err)
    uiohookModule = null
    return null
  }
}

/* ------------------------------------------------------------------ *\
   Friendly key-name -> UiohookKey constant resolution
\* ------------------------------------------------------------------ */

/**
 * Maps the human-readable names used in HotkeyConfig (and the settings UI)
 * to the property name on the `UiohookKey` constant object. We resolve the
 * actual numeric code from `UiohookKey` at runtime so we never hard-code a
 * keycode that could drift between platforms / module versions.
 */
const KEY_NAME_ALIASES: Record<string, string> = {
  // Function keys F1..F24
  ...Object.fromEntries(
    Array.from({ length: 24 }, (_, i) => [`F${i + 1}`, `F${i + 1}`])
  ),
  // Space / Escape
  Space: 'Space',
  Spacebar: 'Space',
  Escape: 'Escape',
  Esc: 'Escape',
  // Right-hand modifiers (contract names -> UiohookKey member names)
  RightSuper: 'MetaRight',
  RightMeta: 'MetaRight',
  RightCommand: 'MetaRight',
  RightCmd: 'MetaRight',
  RightWin: 'MetaRight',
  MetaRight: 'MetaRight',
  RightAlt: 'AltRight',
  RightOption: 'AltRight',
  AltRight: 'AltRight',
  RightControl: 'CtrlRight',
  RightCtrl: 'CtrlRight',
  CtrlRight: 'CtrlRight',
  RightShift: 'ShiftRight',
  ShiftRight: 'ShiftRight',
  // Left-hand modifiers, for completeness
  LeftSuper: 'Meta',
  LeftMeta: 'Meta',
  LeftCommand: 'Meta',
  LeftAlt: 'Alt',
  LeftOption: 'Alt',
  LeftControl: 'Ctrl',
  LeftCtrl: 'Ctrl',
  LeftShift: 'Shift'
}

/**
 * Resolve a friendly key name to a numeric uiohook keycode, or null if the
 * name is unknown / unavailable in this build of UiohookKey.
 */
function resolveKeycode(
  name: string,
  uiohookKey: Record<string, number>
): number | null {
  if (!name) return null
  const trimmed = name.trim()

  // 1) Alias table.
  const aliased = KEY_NAME_ALIASES[trimmed]
  if (aliased && typeof uiohookKey[aliased] === 'number') {
    return uiohookKey[aliased]
  }

  // 2) Direct UiohookKey member name (case-sensitive, then normalized).
  if (typeof uiohookKey[trimmed] === 'number') return uiohookKey[trimmed]

  // 3) Case-insensitive lookup against UiohookKey member names.
  const lower = trimmed.toLowerCase()
  for (const member of Object.keys(uiohookKey)) {
    if (member.toLowerCase() === lower) return uiohookKey[member]
  }

  console.error(`[hotkey-manager] unknown key name "${name}", skipping`)
  return null
}

/* ------------------------------------------------------------------ *\
   Factory
\* ------------------------------------------------------------------ */

export function createHotkeyManager(): HotkeyManager {
  type Listeners = Record<HotkeyEvent, Set<() => void>>
  const listeners: Listeners = {
    'ptt:start': new Set(),
    'ptt:stop': new Set(),
    cancel: new Set()
  }

  let config: HotkeyConfig | null = null
  let paused = false
  let disposed = false

  // Resolved keycodes for the current config.
  let pttCode: number | null = null
  let cancelCode: number | null = null

  // Whether the global (uiohook) hook is currently running.
  let hookRunning = false
  // Whether the PTT key is currently held (auto-repeat guard, pushToTalk only).
  let pttDown = false
  // Toggle-mode on/off state, driven by the toggle accelerator.
  let toggleActive = false
  // Whether our toggle accelerator is currently registered.
  let toggleRegistered = false
  let registeredToggleAccel: string | null = null

  // Bound uiohook handlers (kept so we can detach them).
  let onKeyDown: ((e: UiohookKeyboardEvent) => void) | null = null
  let onKeyUp: ((e: UiohookKeyboardEvent) => void) | null = null

  function emit(evt: HotkeyEvent): void {
    if (paused || disposed) return
    for (const cb of [...listeners[evt]]) {
      try {
        cb()
      } catch (err) {
        console.error(`[hotkey-manager] listener for "${evt}" threw:`, err)
      }
    }
  }

  function recomputeKeycodes(): void {
    const mod = loadUiohook()
    if (!mod || !config) {
      pttCode = null
      cancelCode = null
      return
    }
    pttCode = resolveKeycode(config.pttKey, mod.UiohookKey)
    cancelCode = resolveKeycode(config.cancelKey, mod.UiohookKey)
  }

  function attachUiohookHandlers(mod: UiohookModule): void {
    if (onKeyDown || onKeyUp) return // already attached

    onKeyDown = (e: UiohookKeyboardEvent): void => {
      if (paused || disposed || !config) return
      try {
        // Cancel key works in both modes (when the hook is on).
        if (cancelCode !== null && e.keycode === cancelCode) {
          emit('cancel')
          return
        }
        if (config.mode !== 'pushToTalk') return
        if (pttCode === null || e.keycode !== pttCode) return
        // Guard against auto-repeat: only fire start on the first keydown.
        if (pttDown) return
        pttDown = true
        emit('ptt:start')
      } catch (err) {
        console.error('[hotkey-manager] keydown handler error:', err)
      }
    }

    onKeyUp = (e: UiohookKeyboardEvent): void => {
      if (disposed || !config) return
      try {
        if (config.mode !== 'pushToTalk') return
        if (pttCode === null || e.keycode !== pttCode) return
        if (!pttDown) return
        pttDown = false
        // Note: emit() itself respects `paused`; we still clear pttDown so a
        // resume mid-hold doesn't strand the start state.
        emit('ptt:stop')
      } catch (err) {
        console.error('[hotkey-manager] keyup handler error:', err)
      }
    }

    try {
      mod.uIOhook.on('keydown', onKeyDown)
      mod.uIOhook.on('keyup', onKeyUp)
    } catch (err) {
      console.error('[hotkey-manager] failed to attach uiohook handlers:', err)
    }
  }

  function detachUiohookHandlers(mod: UiohookModule): void {
    const hook = mod.uIOhook as UiohookLike & {
      off?: (evt: string, cb: unknown) => void
      removeListener?: (evt: string, cb: unknown) => void
    }
    try {
      if (onKeyDown) {
        if (typeof hook.off === 'function') hook.off('keydown', onKeyDown)
        else if (typeof hook.removeListener === 'function')
          hook.removeListener('keydown', onKeyDown)
      }
      if (onKeyUp) {
        if (typeof hook.off === 'function') hook.off('keyup', onKeyUp)
        else if (typeof hook.removeListener === 'function')
          hook.removeListener('keyup', onKeyUp)
      }
    } catch (err) {
      console.error('[hotkey-manager] failed to detach uiohook handlers:', err)
    }
    onKeyDown = null
    onKeyUp = null
  }

  function startHook(): void {
    if (hookRunning || disposed) return
    const mod = loadUiohook()
    if (!mod) {
      console.error('[hotkey-manager] cannot start global hook: module unavailable')
      return
    }
    attachUiohookHandlers(mod)
    try {
      mod.uIOhook.start()
      hookRunning = true
    } catch (err) {
      console.error('[hotkey-manager] uIOhook.start() failed:', err)
      hookRunning = false
    }
  }

  function stopHook(): void {
    if (!hookRunning) {
      // Still detach any dangling handlers if the module is present.
      const mod = uiohookModule ?? null
      if (mod) detachUiohookHandlers(mod)
      return
    }
    const mod = uiohookModule ?? null
    if (!mod) {
      hookRunning = false
      return
    }
    try {
      mod.uIOhook.stop()
    } catch (err) {
      console.error('[hotkey-manager] uIOhook.stop() failed:', err)
    }
    detachUiohookHandlers(mod)
    hookRunning = false
    pttDown = false
  }

  function registerToggle(accelerator: string): void {
    if (disposed) return
    // Re-register if the accelerator changed.
    if (toggleRegistered && registeredToggleAccel === accelerator) return
    unregisterToggle()
    if (!accelerator) return
    try {
      const ok = globalShortcut.register(accelerator, () => {
        if (paused || disposed) return
        // The accelerator flips start/stop, tracked via `toggleActive` (kept
        // separate from the pushToTalk `pttDown` state so the two activation
        // paths never interfere with each other).
        if (toggleActive) {
          toggleActive = false
          emit('ptt:stop')
        } else {
          toggleActive = true
          emit('ptt:start')
        }
      })
      if (ok) {
        toggleRegistered = true
        registeredToggleAccel = accelerator
      } else {
        console.error(
          `[hotkey-manager] globalShortcut.register("${accelerator}") returned false`
        )
      }
    } catch (err) {
      console.error('[hotkey-manager] globalShortcut.register failed:', err)
    }
  }

  function unregisterToggle(): void {
    if (!registeredToggleAccel) {
      toggleRegistered = false
      return
    }
    try {
      globalShortcut.unregister(registeredToggleAccel)
    } catch (err) {
      console.error('[hotkey-manager] globalShortcut.unregister failed:', err)
    }
    toggleRegistered = false
    registeredToggleAccel = null
  }

  /* ----------------------------- API ------------------------------ */

  async function init(
    cfg: HotkeyConfig,
    opts: { enableGlobalHook: boolean }
  ): Promise<void> {
    if (disposed) return
    config = { ...cfg }
    pttDown = false
    toggleActive = false
    recomputeKeycodes()

    // Always register the toggle accelerator (it does not require the hook).
    registerToggle(config.toggleAccelerator)

    if (opts.enableGlobalHook) startHook()
    else stopHook()
  }

  function updateConfig(cfg: HotkeyConfig): void {
    if (disposed) return
    const prev = config
    config = { ...cfg }
    pttDown = false
    toggleActive = false
    recomputeKeycodes()

    if (!prev || prev.toggleAccelerator !== cfg.toggleAccelerator) {
      registerToggle(cfg.toggleAccelerator)
    }
    // Hook handlers read `config`/keycodes live, so nothing else to do here.
  }

  async function setGlobalHookEnabled(enabled: boolean): Promise<void> {
    if (disposed) return
    if (enabled) startHook()
    else stopHook()
  }

  function on(evt: HotkeyEvent, cb: () => void): Unsubscribe {
    listeners[evt].add(cb)
    return () => {
      listeners[evt].delete(cb)
    }
  }

  function pause(): void {
    paused = true
  }

  function resume(): void {
    paused = false
  }

  function isPaused(): boolean {
    return paused
  }

  function dispose(): void {
    if (disposed) return
    disposed = true
    try {
      stopHook()
    } catch (err) {
      console.error('[hotkey-manager] error stopping hook on dispose:', err)
    }
    try {
      globalShortcut.unregisterAll()
    } catch (err) {
      console.error('[hotkey-manager] globalShortcut.unregisterAll failed:', err)
    }
    toggleRegistered = false
    registeredToggleAccel = null
    listeners['ptt:start'].clear()
    listeners['ptt:stop'].clear()
    listeners.cancel.clear()
  }

  return {
    init,
    updateConfig,
    setGlobalHookEnabled,
    on,
    pause,
    resume,
    isPaused,
    dispose
  }
}
