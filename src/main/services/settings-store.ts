/**
 * BOL — settings store (main process).
 *
 * Persists `AppSettings` via electron-store under the `settings` key, defaulting
 * to DEFAULT_SETTINGS. `set()` performs a deep merge (recursively merging plain
 * objects, replacing arrays and primitives) and notifies onChange subscribers.
 *
 * NOTE: electron-store v10 is ESM-only; the default-export interop is handled by
 * `import Store from 'electron-store'` (bundled by electron-vite with
 * esModuleInterop), per the contract.
 */

import Store from 'electron-store'

import type { AppSettings, DeepPartial, SettingsStore, Unsubscribe } from '@shared/types'
import { DEFAULT_SETTINGS } from '@shared/constants'

const SETTINGS_KEY = 'settings'

interface SettingsSchema {
  settings: AppSettings
}

/** Returns true for a plain (non-array, non-null) object literal. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value)
  )
}

/**
 * Recursively merge `patch` into `base`. Plain objects merge recursively; arrays
 * and primitives in `patch` replace the value in `base`. `undefined` patch
 * values are skipped so callers can omit fields without clobbering them.
 */
function deepMerge<T>(base: T, patch: unknown): T {
  if (!isPlainObject(patch)) {
    return (patch === undefined ? base : (patch as T))
  }

  const target: Record<string, unknown> = isPlainObject(base) ? { ...base } : {}

  for (const [key, patchValue] of Object.entries(patch)) {
    if (patchValue === undefined) continue
    const baseValue = target[key]
    if (isPlainObject(patchValue) && isPlainObject(baseValue)) {
      target[key] = deepMerge(baseValue, patchValue)
    } else {
      // arrays + primitives (and object-over-non-object) replace wholesale
      target[key] = patchValue
    }
  }

  return target as T
}

/** Deep clone via structuredClone, falling back to JSON for older runtimes. */
function clone<T>(value: T): T {
  try {
    if (typeof structuredClone === 'function') {
      return structuredClone(value)
    }
  } catch {
    /* fall through to JSON clone */
  }
  return JSON.parse(JSON.stringify(value)) as T
}

export function createSettingsStore(): SettingsStore {
  const store = new Store<SettingsSchema>({
    name: 'settings',
    defaults: { settings: clone(DEFAULT_SETTINGS) }
  })

  const listeners = new Set<(s: AppSettings) => void>()

  function read(): AppSettings {
    // Merge persisted settings over defaults so newly-added default fields are
    // always present even if the on-disk blob predates them.
    const stored = store.get(SETTINGS_KEY)
    return deepMerge(clone(DEFAULT_SETTINGS), stored)
  }

  function write(next: AppSettings): void {
    store.set(SETTINGS_KEY, next)
  }

  function notify(next: AppSettings): void {
    for (const cb of [...listeners]) {
      try {
        cb(clone(next))
      } catch (err) {
        console.error('[settings-store] onChange listener threw:', err)
      }
    }
  }

  function get(): AppSettings {
    return read()
  }

  function set(partial: DeepPartial<AppSettings>): AppSettings {
    const merged = deepMerge(read(), partial)
    write(merged)
    notify(merged)
    return clone(merged)
  }

  function reset(): AppSettings {
    const defaults = clone(DEFAULT_SETTINGS)
    write(defaults)
    notify(defaults)
    return clone(defaults)
  }

  function onChange(cb: (s: AppSettings) => void): Unsubscribe {
    listeners.add(cb)
    return () => {
      listeners.delete(cb)
    }
  }

  return { get, set, reset, onChange }
}
