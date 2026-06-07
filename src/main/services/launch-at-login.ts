/**
 * BOL — LaunchAtLogin (Agent A, main process).
 *
 * Thin wrapper over Electron's login-item API. Electron uses the platform's
 * modern login-item mechanism under the hood (SMAppService on recent macOS,
 * the Run registry key on Windows). We keep an in-memory copy of the desired
 * preference and reconcile it against the OS via `syncFromOS()`.
 */

import { app } from 'electron'

import type { LaunchAtLogin } from '@shared/types'

export function createLaunchAtLogin(): LaunchAtLogin {
  /** In-memory cache of the desired/observed state. */
  let enabled = false

  /** Read the OS's actual login-item state, defensively. */
  function readOS(): boolean {
    try {
      const settings = app.getLoginItemSettings()
      // `openAtLogin` is the canonical flag across platforms.
      return Boolean(settings.openAtLogin)
    } catch (err) {
      console.error('[launch-at-login] getLoginItemSettings failed:', err)
      return enabled
    }
  }

  // Initialize the cache from the OS at construction time.
  enabled = readOS()

  function isEnabled(): boolean {
    return enabled
  }

  function set(value: boolean): void {
    enabled = value
    try {
      app.setLoginItemSettings({ openAtLogin: value })
    } catch (err) {
      console.error('[launch-at-login] setLoginItemSettings failed:', err)
    }
  }

  function syncFromOS(): boolean {
    enabled = readOS()
    return enabled
  }

  return {
    isEnabled,
    set,
    syncFromOS
  }
}
