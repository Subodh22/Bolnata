/**
 * BOL — IPC channel names and payload contracts.
 *
 * Conventions:
 *  - `invoke`  channels are request/response (ipcRenderer.invoke / ipcMain.handle).
 *  - `event`   channels are one-way pushes (webContents.send / ipcRenderer.on).
 *  - Direction is noted per channel.
 *
 * The preload scripts expose a narrow, typed bridge over these; renderer code
 * never touches ipcRenderer directly.
 */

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
  RecordedAudio,
  AudioCaptureOptions,
  HudState,
  RecorderState
} from './types'

export const IPC = {
  // --- recorder window (hidden) <-> main -------------------------------
  REC_START: 'recorder:start', // main -> recorder   (AudioCaptureOptions)
  REC_STOP: 'recorder:stop', // main -> recorder   (void)
  REC_CANCEL: 'recorder:cancel', // main -> recorder   (void)
  REC_READY: 'recorder:ready', // recorder -> main   (void)
  REC_WAV: 'recorder:wav', // recorder -> main   (RecordedAudio)
  REC_LEVEL: 'recorder:level', // recorder -> main   ({ rms })
  REC_ERROR: 'recorder:error', // recorder -> main   ({ message })

  // --- HUD overlay window <- main --------------------------------------
  HUD_STATE: 'hud:state', // main -> hud        (HudState)

  // --- settings (invoke) -----------------------------------------------
  SETTINGS_GET: 'settings:get', // -> AppSettings
  SETTINGS_SET: 'settings:set', // (DeepPartial<AppSettings>) -> AppSettings
  SETTINGS_RESET: 'settings:reset', // -> AppSettings
  SETTINGS_CHANGED: 'settings:changed', // main -> renderer  (AppSettings)

  // --- dictionary / snippets (invoke) ----------------------------------
  DICT_LIST: 'dictionary:list', // -> DictionaryEntry[]
  DICT_ADD: 'dictionary:add', // (Omit<DictionaryEntry,'id'>) -> DictionaryEntry
  DICT_UPDATE: 'dictionary:update', // ({ id, patch }) -> void
  DICT_DELETE: 'dictionary:delete', // (id) -> void
  SNIPPET_LIST: 'snippets:list', // -> Snippet[]
  SNIPPET_UPSERT: 'snippets:upsert', // (Snippet) -> Snippet
  SNIPPET_DELETE: 'snippets:delete', // (id) -> void

  // --- history (invoke) ------------------------------------------------
  HIST_QUERY: 'history:query', // (HistoryQuery) -> HistoryEntry[]
  HIST_GET: 'history:get', // (id) -> HistoryEntry | null
  HIST_DELETE: 'history:delete', // (id) -> void
  HIST_CLEAR: 'history:clear', // () -> void
  HIST_REINSERT: 'history:reinsert', // (id) -> void   (re-paste at cursor)
  HIST_EXPORT: 'history:export', // ({ format }) -> string (path)
  HIST_ADDED: 'history:added', // main -> renderer  (HistoryEntry)

  // --- models (invoke) -------------------------------------------------
  MODEL_CATALOG: 'models:catalog', // -> WhisperModelInfo[]
  MODEL_INSTALLED: 'models:installed', // -> InstalledModel[]
  MODEL_DOWNLOAD: 'models:download', // (WhisperModelId) -> InstalledModel
  MODEL_DELETE: 'models:delete', // (WhisperModelId) -> void
  MODEL_SELECT: 'models:select', // (WhisperModelId) -> void   (sets default)
  MODEL_PROGRESS: 'models:progress', // main -> renderer  (ModelDownloadProgress)

  // --- modes / per-app rules (invoke) ----------------------------------
  MODE_LIST: 'modes:list', // -> DictationMode[]
  MODE_UPSERT: 'modes:upsert', // (DictationMode) -> DictationMode
  MODE_DELETE: 'modes:delete', // (id) -> void
  RULES_GET: 'modes:rules:get', // -> PerAppRule[]
  RULES_SET: 'modes:rules:set', // (PerAppRule[]) -> void

  // --- permissions (invoke) --------------------------------------------
  PERM_STATUS: 'permissions:status', // -> PermissionStatus
  PERM_REQUEST: 'permissions:request', // (PermissionKind) -> PermissionState
  PERM_OPEN: 'permissions:openPane', // (PermissionKind) -> void
  PERM_CHANGED: 'permissions:changed', // main -> renderer  (PermissionStatus)

  // --- global dictation status (main -> renderer) ----------------------
  DICTATION_STATE: 'dictation:state', // RecorderState
  DICTATION_TRANSCRIPT: 'dictation:transcript', // HistoryEntry

  // --- settings window navigation (main -> renderer) -------------------
  SETTINGS_NAVIGATE: 'settings:navigate', // main -> renderer  (tabId: string)

  // --- app control (renderer -> main, invoke) --------------------------
  APP_TOGGLE_RECORD: 'app:toggleRecord', // () -> void   (UI test trigger)
  APP_RERUN_ONBOARDING: 'app:rerunOnboarding', // () -> void
  APP_COMPLETE_ONBOARDING: 'app:completeOnboarding', // () -> void
  APP_VERSION: 'app:version' // () -> string
} as const

export type IpcChannel = (typeof IPC)[keyof typeof IPC]

/* ------------------------------------------------------------------ *\
   Payload helper types (used by preload bridge + renderer api.ts)
\* ------------------------------------------------------------------ */

export interface DictUpdatePayload {
  id: string
  patch: Partial<DictionaryEntry>
}

export interface HistoryExportPayload {
  format: 'txt' | 'md' | 'json' | 'csv'
  ids?: string[]
}

export interface RecLevelPayload {
  rms: number
}

export interface RecErrorPayload {
  message: string
}

/**
 * The shape exposed on `window.echotype` by the settings preload bridge.
 * The renderer's api.ts wraps this; keep it in sync with settings-preload.ts.
 */
export interface BOLBridge {
  settings: {
    get(): Promise<AppSettings>
    set(p: DeepPartial<AppSettings>): Promise<AppSettings>
    reset(): Promise<AppSettings>
    onChanged(cb: (s: AppSettings) => void): () => void
  }
  dictionary: {
    list(): Promise<DictionaryEntry[]>
    add(e: Omit<DictionaryEntry, 'id'>): Promise<DictionaryEntry>
    update(id: string, patch: Partial<DictionaryEntry>): Promise<void>
    delete(id: string): Promise<void>
  }
  snippets: {
    list(): Promise<Snippet[]>
    upsert(s: Snippet): Promise<Snippet>
    delete(id: string): Promise<void>
  }
  history: {
    query(q: HistoryQuery): Promise<HistoryEntry[]>
    get(id: string): Promise<HistoryEntry | null>
    delete(id: string): Promise<void>
    clear(): Promise<void>
    reinsert(id: string): Promise<void>
    export(p: HistoryExportPayload): Promise<string>
    onAdded(cb: (e: HistoryEntry) => void): () => void
  }
  models: {
    catalog(): Promise<WhisperModelInfo[]>
    installed(): Promise<InstalledModel[]>
    download(id: WhisperModelId): Promise<InstalledModel>
    delete(id: WhisperModelId): Promise<void>
    select(id: WhisperModelId): Promise<void>
    onProgress(cb: (p: ModelDownloadProgress) => void): () => void
  }
  modes: {
    list(): Promise<DictationMode[]>
    upsert(m: DictationMode): Promise<DictationMode>
    delete(id: string): Promise<void>
    getRules(): Promise<PerAppRule[]>
    setRules(rules: PerAppRule[]): Promise<void>
  }
  permissions: {
    status(): Promise<PermissionStatus>
    request(kind: PermissionKind): Promise<PermissionState>
    openPane(kind: PermissionKind): Promise<void>
    onChanged(cb: (s: PermissionStatus) => void): () => void
  }
  app: {
    toggleRecord(): Promise<void>
    rerunOnboarding(): Promise<void>
    completeOnboarding(): Promise<void>
    version(): Promise<string>
    onDictationState(cb: (s: RecorderState) => void): () => void
    onTranscript(cb: (e: HistoryEntry) => void): () => void
    onNavigate(cb: (tab: string) => void): () => void
  }
}

/** Bridge exposed to the hidden recorder window by recorder-preload.ts. */
export interface RecorderBridge {
  onStart(cb: (opts: AudioCaptureOptions) => void): () => void
  onStop(cb: () => void): () => void
  onCancel(cb: () => void): () => void
  sendReady(): void
  sendWav(audio: RecordedAudio): void
  sendLevel(rms: number): void
  sendError(message: string): void
}

/** Bridge exposed to the HUD overlay window by hud-preload.ts. */
export interface HudBridge {
  onState(cb: (s: HudState) => void): () => void
}
