/**
 * BOL — PermissionsManager (Agent A, main process).
 *
 * Tracks the three OS permissions BOL needs on macOS:
 *   - microphone        (Electron systemPreferences media access)
 *   - accessibility     (systemPreferences.isTrustedAccessibilityClient)
 *   - inputMonitoring   (optional `node-mac-permissions` module)
 *
 * On non-macOS, microphone follows Electron; accessibility/inputMonitoring are
 * reported as 'granted' on Windows (no equivalent gate) and 'unsupported'
 * elsewhere. Everything is wrapped in try/catch so a missing native module or a
 * denied permission degrades gracefully instead of crashing.
 */

import { systemPreferences, shell } from 'electron'

import type {
  PermissionKind,
  PermissionsManager,
  PermissionState,
  PermissionStatus,
  Unsubscribe
} from '@shared/types'

const isMac = process.platform === 'darwin'
const isWin = process.platform === 'win32'

const POLL_INTERVAL_MS = 5000

/* ------------------------------------------------------------------ *\
   node-mac-permissions (optional) lazy loader
\* ------------------------------------------------------------------ */

interface MacPermissionsModule {
  getAuthStatus(type: string): string
  askForAccessibilityAccess?(): void
  askForInputMonitoringAccess?(): void
}

let macPermsModule: MacPermissionsModule | null | undefined

function loadMacPerms(): MacPermissionsModule | null {
  if (macPermsModule !== undefined) return macPermsModule
  if (!isMac) {
    macPermsModule = null
    return null
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('node-mac-permissions') as MacPermissionsModule
    if (!mod || typeof mod.getAuthStatus !== 'function') {
      macPermsModule = null
      return null
    }
    macPermsModule = mod
    return mod
  } catch {
    // Optional dependency absent / failed to build — treat as unsupported.
    macPermsModule = null
    return null
  }
}

/**
 * Normalize the string returned by node-mac-permissions.getAuthStatus to our
 * PermissionState union.
 *   'authorized' -> 'granted'
 *   'denied'     -> 'denied'
 *   'restricted' -> 'restricted'
 *   'not determined' -> 'not-determined'
 */
function normalizeMacAuthStatus(raw: string): PermissionState {
  switch (raw) {
    case 'authorized':
    case 'limited':
    case 'provisional':
      return 'granted'
    case 'denied':
      return 'denied'
    case 'restricted':
      return 'restricted'
    case 'not determined':
    case 'not-determined':
      return 'not-determined'
    default:
      return 'not-determined'
  }
}

/**
 * Normalize Electron's media access status to our PermissionState union.
 * Electron returns: 'not-determined' | 'granted' | 'denied' | 'restricted' |
 * 'unknown'.
 */
function normalizeMediaStatus(raw: string): PermissionState {
  switch (raw) {
    case 'granted':
      return 'granted'
    case 'denied':
      return 'denied'
    case 'restricted':
      return 'restricted'
    case 'not-determined':
      return 'not-determined'
    default:
      // 'unknown' or anything unexpected.
      return 'not-determined'
  }
}

/* ------------------------------------------------------------------ *\
   Factory
\* ------------------------------------------------------------------ */

export function createPermissionsManager(): PermissionsManager {
  const changeListeners = new Set<(status: PermissionStatus) => void>()

  let pollTimer: ReturnType<typeof setInterval> | null = null
  let lastStatus: PermissionStatus | null = null

  // We only want to PROMPT for accessibility once via isTrustedAccessibilityClient(true).
  // After that, all reads use (false) so we never re-trigger / suppress the prompt.
  let accessibilityPrompted = false

  /* ----------------------- individual reads ----------------------- */

  function readMicrophone(): PermissionState {
    if (isMac) {
      try {
        return normalizeMediaStatus(
          systemPreferences.getMediaAccessStatus('microphone')
        )
      } catch (err) {
        console.error('[permissions-manager] getMediaAccessStatus failed:', err)
        return 'not-determined'
      }
    }
    if (isWin) {
      try {
        return normalizeMediaStatus(
          systemPreferences.getMediaAccessStatus('microphone')
        )
      } catch {
        // Older Windows / Electron without the API — assume usable.
        return 'granted'
      }
    }
    // Linux: no OS gate.
    return 'granted'
  }

  function readAccessibility(): PermissionState {
    if (!isMac) return isWin ? 'granted' : 'unsupported'
    try {
      // Never call with `true` here once we are polling — that suppresses the
      // system prompt. Use `true` only on an explicit request().
      const trusted = systemPreferences.isTrustedAccessibilityClient(false)
      return trusted ? 'granted' : 'denied'
    } catch (err) {
      console.error(
        '[permissions-manager] isTrustedAccessibilityClient failed:',
        err
      )
      return 'denied'
    }
  }

  function readInputMonitoring(): PermissionState {
    if (!isMac) return isWin ? 'granted' : 'unsupported'
    const mod = loadMacPerms()
    if (!mod) return 'unsupported'
    try {
      return normalizeMacAuthStatus(mod.getAuthStatus('input-monitoring'))
    } catch (err) {
      console.error('[permissions-manager] getAuthStatus failed:', err)
      return 'unsupported'
    }
  }

  function readAll(): PermissionStatus {
    return {
      microphone: readMicrophone(),
      accessibility: readAccessibility(),
      inputMonitoring: readInputMonitoring()
    }
  }

  function statusesEqual(a: PermissionStatus, b: PermissionStatus): boolean {
    return (
      a.microphone === b.microphone &&
      a.accessibility === b.accessibility &&
      a.inputMonitoring === b.inputMonitoring
    )
  }

  function emitIfChanged(next: PermissionStatus): void {
    if (lastStatus && statusesEqual(lastStatus, next)) return
    lastStatus = next
    for (const cb of [...changeListeners]) {
      try {
        cb({ ...next })
      } catch (err) {
        console.error('[permissions-manager] onChange listener threw:', err)
      }
    }
  }

  function ensurePolling(): void {
    if (pollTimer || changeListeners.size === 0) return
    pollTimer = setInterval(() => {
      try {
        emitIfChanged(readAll())
      } catch (err) {
        console.error('[permissions-manager] poll error:', err)
      }
    }, POLL_INTERVAL_MS)
    // Don't keep the event loop alive solely for permission polling.
    if (typeof pollTimer.unref === 'function') pollTimer.unref()
  }

  function maybeStopPolling(): void {
    if (pollTimer && changeListeners.size === 0) {
      clearInterval(pollTimer)
      pollTimer = null
    }
  }

  /* ----------------------------- API ------------------------------ */

  async function getStatus(): Promise<PermissionStatus> {
    const status = readAll()
    // Seed the change baseline so the next poll/onChange doesn't double-fire.
    lastStatus = status
    return status
  }

  async function request(kind: PermissionKind): Promise<PermissionState> {
    if (kind === 'microphone') {
      if (isMac) {
        try {
          const current = systemPreferences.getMediaAccessStatus('microphone')
          if (current === 'granted') return 'granted'
          if (current === 'denied' || current === 'restricted') {
            // The OS won't re-prompt once denied — point the user at settings.
            await openPane('microphone')
            return normalizeMediaStatus(current)
          }
          const granted = await systemPreferences.askForMediaAccess('microphone')
          return granted ? 'granted' : 'denied'
        } catch (err) {
          console.error('[permissions-manager] askForMediaAccess failed:', err)
          return 'denied'
        }
      }
      if (isWin) return readMicrophone()
      return 'granted'
    }

    if (kind === 'accessibility') {
      if (!isMac) return isWin ? 'granted' : 'unsupported'
      try {
        if (!accessibilityPrompted) {
          accessibilityPrompted = true
          // Prompt ONCE with `true`; this opens the System Settings prompt.
          const trusted = systemPreferences.isTrustedAccessibilityClient(true)
          if (trusted) return 'granted'
        }
        // Already prompted (or prompt declined) — open the pane to guide them.
        await openPane('accessibility')
        return readAccessibility()
      } catch (err) {
        console.error('[permissions-manager] accessibility request failed:', err)
        return 'denied'
      }
    }

    // inputMonitoring
    if (!isMac) return isWin ? 'granted' : 'unsupported'
    {
      const mod = loadMacPerms()
      if (!mod) return 'unsupported'
      try {
        const current = normalizeMacAuthStatus(
          mod.getAuthStatus('input-monitoring')
        )
        if (current === 'granted') return 'granted'
        if (typeof mod.askForInputMonitoringAccess === 'function') {
          // This opens the system prompt / Settings pane (async on the OS side).
          mod.askForInputMonitoringAccess()
        } else {
          await openPane('inputMonitoring')
        }
        return readInputMonitoring()
      } catch (err) {
        console.error('[permissions-manager] inputMonitoring request failed:', err)
        return 'unsupported'
      }
    }
  }

  async function openPane(kind: PermissionKind): Promise<void> {
    if (!isMac) {
      // No deep-link panes on Windows/Linux; nothing to do.
      return
    }
    const base = 'x-apple.systempreferences:com.apple.preference.security'
    let url: string
    switch (kind) {
      case 'accessibility':
        url = `${base}?Privacy_Accessibility`
        break
      case 'inputMonitoring':
        url = `${base}?Privacy_ListenEvent`
        break
      case 'microphone':
        url = `${base}?Privacy_Microphone`
        break
      default:
        url = base
    }
    try {
      await shell.openExternal(url)
    } catch (err) {
      console.error(`[permissions-manager] openExternal("${url}") failed:`, err)
    }
  }

  function onChange(cb: (status: PermissionStatus) => void): Unsubscribe {
    changeListeners.add(cb)
    // Establish a baseline immediately so the first real change is detected.
    if (!lastStatus) {
      try {
        lastStatus = readAll()
      } catch (err) {
        console.error('[permissions-manager] baseline read failed:', err)
      }
    }
    ensurePolling()
    return () => {
      changeListeners.delete(cb)
      maybeStopPolling()
    }
  }

  return {
    getStatus,
    request,
    openPane,
    onChange
  }
}
