/**
 * BOL — settings renderer API.
 *
 * Thin, typed wrappers over the `window.echotype` bridge (`BOLBridge`).
 * Renderer code (the store + tabs) should only ever talk to the main process
 * through this `api` object — never `window.echotype` directly — so that the
 * surface is centralized and the missing-bridge case (e.g. opened outside
 * Electron during dev) degrades gracefully instead of throwing.
 *
 * No Node / Electron imports here — DOM + the window bridge only.
 */

import type { BOLBridge } from '@shared/ipc-channels'
import type {
  AppSettings,
  DeepPartial,
  DictionaryEntry,
  Snippet,
  HistoryEntry,
  HistoryQuery,
  DictationMode,
  PerAppRule,
  WhisperModelInfo,
  InstalledModel,
  ModelDownloadProgress,
  WhisperModelId,
  PermissionStatus,
  PermissionState,
  PermissionKind,
  RecorderState,
  Unsubscribe
} from '@shared/types'

/** A no-op unsubscribe used when the bridge is unavailable. */
const noopUnsub: Unsubscribe = () => {
  /* no-op */
}

/**
 * Resolve the bridge or throw a descriptive error. Callers that perform
 * request/response (invoke) calls surface this via the store's `error` state;
 * subscription helpers swallow it and return a no-op unsubscribe.
 */
function bridge(): BOLBridge {
  if (typeof window === 'undefined' || !window.echotype) {
    throw new Error('BOL bridge unavailable (window.echotype is not present)')
  }
  return window.echotype
}

/** Safely register an event subscription; never throws. */
function subscribe<T>(
  pick: (b: BOLBridge) => (cb: (v: T) => void) => () => void,
  cb: (v: T) => void
): Unsubscribe {
  try {
    const b = bridge()
    const unsub = pick(b)(cb)
    return typeof unsub === 'function' ? unsub : noopUnsub
  } catch (err) {
    console.error('[settings/api] subscription failed', err)
    return noopUnsub
  }
}

export const api = {
  settings: {
    get(): Promise<AppSettings> {
      return bridge().settings.get()
    },
    set(patch: DeepPartial<AppSettings>): Promise<AppSettings> {
      return bridge().settings.set(patch)
    },
    reset(): Promise<AppSettings> {
      return bridge().settings.reset()
    },
    onChanged(cb: (s: AppSettings) => void): Unsubscribe {
      return subscribe((b) => b.settings.onChanged, cb)
    }
  },

  dictionary: {
    list(): Promise<DictionaryEntry[]> {
      return bridge().dictionary.list()
    },
    add(entry: Omit<DictionaryEntry, 'id'>): Promise<DictionaryEntry> {
      return bridge().dictionary.add(entry)
    },
    update(id: string, patch: Partial<DictionaryEntry>): Promise<void> {
      return bridge().dictionary.update(id, patch)
    },
    delete(id: string): Promise<void> {
      return bridge().dictionary.delete(id)
    }
  },

  snippets: {
    list(): Promise<Snippet[]> {
      return bridge().snippets.list()
    },
    upsert(snippet: Snippet): Promise<Snippet> {
      return bridge().snippets.upsert(snippet)
    },
    delete(id: string): Promise<void> {
      return bridge().snippets.delete(id)
    }
  },

  history: {
    query(q: HistoryQuery): Promise<HistoryEntry[]> {
      return bridge().history.query(q)
    },
    get(id: string): Promise<HistoryEntry | null> {
      return bridge().history.get(id)
    },
    delete(id: string): Promise<void> {
      return bridge().history.delete(id)
    },
    clear(): Promise<void> {
      return bridge().history.clear()
    },
    reinsert(id: string): Promise<void> {
      return bridge().history.reinsert(id)
    },
    export(p: { format: 'txt' | 'md' | 'json' | 'csv'; ids?: string[] }): Promise<string> {
      return bridge().history.export(p)
    },
    onAdded(cb: (e: HistoryEntry) => void): Unsubscribe {
      return subscribe((b) => b.history.onAdded, cb)
    }
  },

  models: {
    catalog(): Promise<WhisperModelInfo[]> {
      return bridge().models.catalog()
    },
    installed(): Promise<InstalledModel[]> {
      return bridge().models.installed()
    },
    download(id: WhisperModelId): Promise<InstalledModel> {
      return bridge().models.download(id)
    },
    delete(id: WhisperModelId): Promise<void> {
      return bridge().models.delete(id)
    },
    select(id: WhisperModelId): Promise<void> {
      return bridge().models.select(id)
    },
    onProgress(cb: (p: ModelDownloadProgress) => void): Unsubscribe {
      return subscribe((b) => b.models.onProgress, cb)
    }
  },

  modes: {
    list(): Promise<DictationMode[]> {
      return bridge().modes.list()
    },
    upsert(mode: DictationMode): Promise<DictationMode> {
      return bridge().modes.upsert(mode)
    },
    delete(id: string): Promise<void> {
      return bridge().modes.delete(id)
    },
    getRules(): Promise<PerAppRule[]> {
      return bridge().modes.getRules()
    },
    setRules(rules: PerAppRule[]): Promise<void> {
      return bridge().modes.setRules(rules)
    }
  },

  permissions: {
    status(): Promise<PermissionStatus> {
      return bridge().permissions.status()
    },
    request(kind: PermissionKind): Promise<PermissionState> {
      return bridge().permissions.request(kind)
    },
    openPane(kind: PermissionKind): Promise<void> {
      return bridge().permissions.openPane(kind)
    },
    onChanged(cb: (s: PermissionStatus) => void): Unsubscribe {
      return subscribe((b) => b.permissions.onChanged, cb)
    }
  },

  app: {
    toggleRecord(): Promise<void> {
      return bridge().app.toggleRecord()
    },
    rerunOnboarding(): Promise<void> {
      return bridge().app.rerunOnboarding()
    },
    completeOnboarding(): Promise<void> {
      return bridge().app.completeOnboarding()
    },
    version(): Promise<string> {
      return bridge().app.version()
    },
    onDictationState(cb: (s: RecorderState) => void): Unsubscribe {
      return subscribe((b) => b.app.onDictationState, cb)
    },
    onTranscript(cb: (e: HistoryEntry) => void): Unsubscribe {
      return subscribe((b) => b.app.onTranscript, cb)
    },
    onNavigate(cb: (tab: string) => void): Unsubscribe {
      return subscribe((b) => b.app.onNavigate, cb)
    }
  }
} as const

export type SettingsApi = typeof api
