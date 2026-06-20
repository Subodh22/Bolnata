/**
 * BOL — settings window zustand store.
 *
 * Holds every piece of state the settings UI renders, plus the actions that
 * mutate it. Actions call through `api.ts` (which wraps `window.echotype`) and
 * then refresh the relevant slice so the UI always reflects what the main
 * process actually persisted. `init()` wires up the push-event subscriptions
 * (settings changed, model download progress, permission changes, new history
 * entries) so live updates flow in without polling.
 *
 * No Node / Electron imports — DOM + the window bridge (via api.ts) only.
 */

import { create } from 'zustand'

import { api } from './api'
import type {
  AppSettings,
  DeepPartial,
  PermissionStatus,
  WhisperModelInfo,
  InstalledModel,
  ModelDownloadProgress,
  DictionaryEntry,
  Snippet,
  DictationMode,
  PerAppRule,
  HistoryEntry,
  HistoryQuery,
  WhisperModelId,
  PermissionKind,
  PermissionState,
  Unsubscribe
} from '@shared/types'

export interface SettingsState {
  // --- data ----------------------------------------------------------
  settings: AppSettings | null
  permissions: PermissionStatus | null
  catalog: WhisperModelInfo[]
  installed: InstalledModel[]
  downloadProgress: Record<string, ModelDownloadProgress>
  dictionary: DictionaryEntry[]
  snippets: Snippet[]
  modes: DictationMode[]
  rules: PerAppRule[]
  history: HistoryEntry[]

  // --- ui flags ------------------------------------------------------
  loading: boolean
  error: string | null
  initialized: boolean

  // --- lifecycle -----------------------------------------------------
  loadAll(): Promise<void>
  init(): Unsubscribe
  clearError(): void

  // --- settings ------------------------------------------------------
  updateSettings(patch: DeepPartial<AppSettings>): Promise<void>
  resetSettings(): Promise<void>

  // --- dictionary ----------------------------------------------------
  refreshDictionary(): Promise<void>
  addDictionaryEntry(entry: Omit<DictionaryEntry, 'id'>): Promise<void>
  updateDictionaryEntry(id: string, patch: Partial<DictionaryEntry>): Promise<void>
  deleteDictionaryEntry(id: string): Promise<void>

  // --- snippets ------------------------------------------------------
  refreshSnippets(): Promise<void>
  upsertSnippet(snippet: Snippet): Promise<void>
  deleteSnippet(id: string): Promise<void>

  // --- modes & rules -------------------------------------------------
  refreshModes(): Promise<void>
  upsertMode(mode: DictationMode): Promise<void>
  deleteMode(id: string): Promise<void>
  refreshRules(): Promise<void>
  setRules(rules: PerAppRule[]): Promise<void>

  // --- models --------------------------------------------------------
  refreshModels(): Promise<void>
  downloadModel(id: WhisperModelId): Promise<void>
  deleteModel(id: WhisperModelId): Promise<void>
  selectModel(id: WhisperModelId): Promise<void>

  // --- history -------------------------------------------------------
  refreshHistory(query?: HistoryQuery): Promise<void>
  deleteHistoryEntry(id: string): Promise<void>
  reinsertHistoryEntry(id: string): Promise<void>
  clearHistory(): Promise<void>

  // --- permissions ---------------------------------------------------
  refreshPermissions(): Promise<void>
  requestPermission(kind: PermissionKind): Promise<PermissionState | null>
  openPermissionPane(kind: PermissionKind): Promise<void>
}

function describeError(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === 'string') return err
  return 'Unexpected error'
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: null,
  permissions: null,
  catalog: [],
  installed: [],
  downloadProgress: {},
  dictionary: [],
  snippets: [],
  modes: [],
  rules: [],
  history: [],

  loading: false,
  error: null,
  initialized: false,

  clearError() {
    set({ error: null })
  },

  async loadAll() {
    set({ loading: true, error: null })
    try {
      const [
        settings,
        permissions,
        catalog,
        installed,
        dictionary,
        snippets,
        modes,
        rules,
        history
      ] = await Promise.all([
        api.settings.get(),
        api.permissions.status(),
        api.models.catalog(),
        api.models.installed(),
        api.dictionary.list(),
        api.snippets.list(),
        api.modes.list(),
        api.modes.getRules(),
        api.history.query({ limit: 200 })
      ])
      set({
        settings,
        permissions,
        catalog,
        installed,
        dictionary,
        snippets,
        modes,
        rules,
        history,
        loading: false,
        initialized: true
      })
    } catch (err) {
      console.error('[settings/store] loadAll failed', err)
      set({ loading: false, error: describeError(err) })
    }
  },

  init() {
    const unsubs: Unsubscribe[] = []

    unsubs.push(
      api.settings.onChanged((settings) => {
        set({ settings })
      })
    )

    unsubs.push(
      api.permissions.onChanged((permissions) => {
        set({ permissions })
      })
    )

    unsubs.push(
      api.models.onProgress((p) => {
        set((state) => ({
          downloadProgress: { ...state.downloadProgress, [p.id]: p }
        }))
        // When a download completes, refresh the installed list so badges flip.
        if (p.done && !p.error) {
          void get().refreshModels()
        }
      })
    )

    unsubs.push(
      api.history.onAdded((entry) => {
        set((state) => {
          // Avoid duplicates if a refresh and a push race.
          if (state.history.some((h) => h.id === entry.id)) return state
          return { history: [entry, ...state.history] }
        })
      })
    )

    set({ initialized: true })

    return () => {
      for (const unsub of unsubs) {
        try {
          unsub()
        } catch {
          // Best-effort cleanup.
        }
      }
    }
  },

  // --- settings ------------------------------------------------------
  async updateSettings(patch) {
    try {
      const settings = await api.settings.set(patch)
      set({ settings })
    } catch (err) {
      console.error('[settings/store] updateSettings failed', err)
      set({ error: describeError(err) })
    }
  },

  async resetSettings() {
    try {
      const settings = await api.settings.reset()
      set({ settings })
    } catch (err) {
      console.error('[settings/store] resetSettings failed', err)
      set({ error: describeError(err) })
    }
  },

  // --- dictionary ----------------------------------------------------
  async refreshDictionary() {
    try {
      const dictionary = await api.dictionary.list()
      set({ dictionary })
    } catch (err) {
      console.error('[settings/store] refreshDictionary failed', err)
      set({ error: describeError(err) })
    }
  },

  async addDictionaryEntry(entry) {
    try {
      await api.dictionary.add(entry)
      await get().refreshDictionary()
    } catch (err) {
      console.error('[settings/store] addDictionaryEntry failed', err)
      set({ error: describeError(err) })
    }
  },

  async updateDictionaryEntry(id, patch) {
    try {
      await api.dictionary.update(id, patch)
      await get().refreshDictionary()
    } catch (err) {
      console.error('[settings/store] updateDictionaryEntry failed', err)
      set({ error: describeError(err) })
    }
  },

  async deleteDictionaryEntry(id) {
    try {
      await api.dictionary.delete(id)
      await get().refreshDictionary()
    } catch (err) {
      console.error('[settings/store] deleteDictionaryEntry failed', err)
      set({ error: describeError(err) })
    }
  },

  // --- snippets ------------------------------------------------------
  async refreshSnippets() {
    try {
      const snippets = await api.snippets.list()
      set({ snippets })
    } catch (err) {
      console.error('[settings/store] refreshSnippets failed', err)
      set({ error: describeError(err) })
    }
  },

  async upsertSnippet(snippet) {
    try {
      await api.snippets.upsert(snippet)
      await get().refreshSnippets()
    } catch (err) {
      console.error('[settings/store] upsertSnippet failed', err)
      set({ error: describeError(err) })
    }
  },

  async deleteSnippet(id) {
    try {
      await api.snippets.delete(id)
      await get().refreshSnippets()
    } catch (err) {
      console.error('[settings/store] deleteSnippet failed', err)
      set({ error: describeError(err) })
    }
  },

  // --- modes & rules -------------------------------------------------
  async refreshModes() {
    try {
      const modes = await api.modes.list()
      set({ modes })
    } catch (err) {
      console.error('[settings/store] refreshModes failed', err)
      set({ error: describeError(err) })
    }
  },

  async upsertMode(mode) {
    try {
      await api.modes.upsert(mode)
      await get().refreshModes()
    } catch (err) {
      console.error('[settings/store] upsertMode failed', err)
      set({ error: describeError(err) })
    }
  },

  async deleteMode(id) {
    try {
      await api.modes.delete(id)
      await get().refreshModes()
    } catch (err) {
      console.error('[settings/store] deleteMode failed', err)
      set({ error: describeError(err) })
    }
  },

  async refreshRules() {
    try {
      const rules = await api.modes.getRules()
      set({ rules })
    } catch (err) {
      console.error('[settings/store] refreshRules failed', err)
      set({ error: describeError(err) })
    }
  },

  async setRules(rules) {
    // Optimistically reflect, then persist + reconcile.
    const previous = get().rules
    set({ rules })
    try {
      await api.modes.setRules(rules)
      await get().refreshRules()
    } catch (err) {
      console.error('[settings/store] setRules failed', err)
      set({ rules: previous, error: describeError(err) })
    }
  },

  // --- models --------------------------------------------------------
  async refreshModels() {
    try {
      const [catalog, installed] = await Promise.all([
        api.models.catalog(),
        api.models.installed()
      ])
      set({ catalog, installed })
    } catch (err) {
      console.error('[settings/store] refreshModels failed', err)
      set({ error: describeError(err) })
    }
  },

  async downloadModel(id) {
    // Seed an in-flight progress entry so the UI shows activity immediately;
    // real ModelDownloadProgress events overwrite it via the init() listener.
    set((state) => ({
      downloadProgress: {
        ...state.downloadProgress,
        [id]: { id, receivedBytes: 0, totalBytes: 0, done: false }
      }
    }))
    try {
      await api.models.download(id)
      await get().refreshModels()
    } catch (err) {
      console.error('[settings/store] downloadModel failed', err)
      const message = describeError(err)
      set((state) => ({
        error: message,
        downloadProgress: {
          ...state.downloadProgress,
          [id]: { id, receivedBytes: 0, totalBytes: 0, done: true, error: message }
        }
      }))
    }
  },

  async deleteModel(id) {
    try {
      await api.models.delete(id)
      set((state) => {
        const next = { ...state.downloadProgress }
        delete next[id]
        return { downloadProgress: next }
      })
      await get().refreshModels()
    } catch (err) {
      console.error('[settings/store] deleteModel failed', err)
      set({ error: describeError(err) })
    }
  },

  async selectModel(id) {
    try {
      await api.models.select(id)
      // The default model lives in settings.models.defaultModel; refresh it so
      // the UI's "default" indicator stays accurate.
      const settings = await api.settings.get()
      set({ settings })
    } catch (err) {
      console.error('[settings/store] selectModel failed', err)
      set({ error: describeError(err) })
    }
  },

  // --- history -------------------------------------------------------
  async refreshHistory(query) {
    try {
      const history = await api.history.query(query ?? { limit: 200 })
      set({ history })
    } catch (err) {
      console.error('[settings/store] refreshHistory failed', err)
      set({ error: describeError(err) })
    }
  },

  async deleteHistoryEntry(id) {
    const previous = get().history
    set({ history: previous.filter((h) => h.id !== id) })
    try {
      await api.history.delete(id)
    } catch (err) {
      console.error('[settings/store] deleteHistoryEntry failed', err)
      set({ history: previous, error: describeError(err) })
    }
  },

  async reinsertHistoryEntry(id) {
    try {
      await api.history.reinsert(id)
    } catch (err) {
      console.error('[settings/store] reinsertHistoryEntry failed', err)
      set({ error: describeError(err) })
    }
  },

  async clearHistory() {
    const previous = get().history
    set({ history: [] })
    try {
      await api.history.clear()
    } catch (err) {
      console.error('[settings/store] clearHistory failed', err)
      set({ history: previous, error: describeError(err) })
    }
  },

  // --- permissions ---------------------------------------------------
  async refreshPermissions() {
    try {
      const permissions = await api.permissions.status()
      set({ permissions })
    } catch (err) {
      console.error('[settings/store] refreshPermissions failed', err)
      set({ error: describeError(err) })
    }
  },

  async requestPermission(kind) {
    try {
      const result = await api.permissions.request(kind)
      await get().refreshPermissions()
      return result
    } catch (err) {
      console.error('[settings/store] requestPermission failed', err)
      set({ error: describeError(err) })
      return null
    }
  },

  async openPermissionPane(kind) {
    try {
      await api.permissions.openPane(kind)
    } catch (err) {
      console.error('[settings/store] openPermissionPane failed', err)
      set({ error: describeError(err) })
    }
  }
}))
