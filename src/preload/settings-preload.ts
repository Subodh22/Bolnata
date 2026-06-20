import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '@shared/ipc-channels'
import type { BOLBridge, DictUpdatePayload, HistoryExportPayload } from '@shared/ipc-channels'
import type {
  AppSettings,
  DeepPartial,
  DictionaryEntry,
  Snippet,
  HistoryEntry,
  HistoryQuery,
  DictationMode,
  PerAppRule,
  WhisperModelId,
  PermissionKind,
  PermissionStatus,
  ModelDownloadProgress,
  RecorderState
} from '@shared/types'

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_e: unknown, payload: T) => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const bridge: BOLBridge = {
  settings: {
    get: () => ipcRenderer.invoke(IPC.SETTINGS_GET),
    set: (p: DeepPartial<AppSettings>) => ipcRenderer.invoke(IPC.SETTINGS_SET, p),
    reset: () => ipcRenderer.invoke(IPC.SETTINGS_RESET),
    onChanged: (cb: (s: AppSettings) => void) => subscribe(IPC.SETTINGS_CHANGED, cb)
  },
  dictionary: {
    list: () => ipcRenderer.invoke(IPC.DICT_LIST),
    add: (e: Omit<DictionaryEntry, 'id'>) => ipcRenderer.invoke(IPC.DICT_ADD, e),
    update: (id: string, patch: Partial<DictionaryEntry>) =>
      ipcRenderer.invoke(IPC.DICT_UPDATE, { id, patch } satisfies DictUpdatePayload),
    delete: (id: string) => ipcRenderer.invoke(IPC.DICT_DELETE, id)
  },
  snippets: {
    list: () => ipcRenderer.invoke(IPC.SNIPPET_LIST),
    upsert: (s: Snippet) => ipcRenderer.invoke(IPC.SNIPPET_UPSERT, s),
    delete: (id: string) => ipcRenderer.invoke(IPC.SNIPPET_DELETE, id)
  },
  history: {
    query: (q: HistoryQuery) => ipcRenderer.invoke(IPC.HIST_QUERY, q),
    get: (id: string) => ipcRenderer.invoke(IPC.HIST_GET, id),
    delete: (id: string) => ipcRenderer.invoke(IPC.HIST_DELETE, id),
    clear: () => ipcRenderer.invoke(IPC.HIST_CLEAR),
    reinsert: (id: string) => ipcRenderer.invoke(IPC.HIST_REINSERT, id),
    export: (p: HistoryExportPayload) => ipcRenderer.invoke(IPC.HIST_EXPORT, p),
    onAdded: (cb: (e: HistoryEntry) => void) => subscribe(IPC.HIST_ADDED, cb)
  },
  models: {
    catalog: () => ipcRenderer.invoke(IPC.MODEL_CATALOG),
    installed: () => ipcRenderer.invoke(IPC.MODEL_INSTALLED),
    download: (id: WhisperModelId) => ipcRenderer.invoke(IPC.MODEL_DOWNLOAD, id),
    delete: (id: WhisperModelId) => ipcRenderer.invoke(IPC.MODEL_DELETE, id),
    select: (id: WhisperModelId) => ipcRenderer.invoke(IPC.MODEL_SELECT, id),
    onProgress: (cb: (p: ModelDownloadProgress) => void) => subscribe(IPC.MODEL_PROGRESS, cb)
  },
  modes: {
    list: () => ipcRenderer.invoke(IPC.MODE_LIST),
    upsert: (m: DictationMode) => ipcRenderer.invoke(IPC.MODE_UPSERT, m),
    delete: (id: string) => ipcRenderer.invoke(IPC.MODE_DELETE, id),
    getRules: () => ipcRenderer.invoke(IPC.RULES_GET),
    setRules: (rules: PerAppRule[]) => ipcRenderer.invoke(IPC.RULES_SET, rules)
  },
  permissions: {
    status: () => ipcRenderer.invoke(IPC.PERM_STATUS),
    request: (kind: PermissionKind) => ipcRenderer.invoke(IPC.PERM_REQUEST, kind),
    openPane: (kind: PermissionKind) => ipcRenderer.invoke(IPC.PERM_OPEN, kind),
    onChanged: (cb: (s: PermissionStatus) => void) => subscribe(IPC.PERM_CHANGED, cb)
  },
  app: {
    toggleRecord: () => ipcRenderer.invoke(IPC.APP_TOGGLE_RECORD),
    rerunOnboarding: () => ipcRenderer.invoke(IPC.APP_RERUN_ONBOARDING),
    completeOnboarding: () => ipcRenderer.invoke(IPC.APP_COMPLETE_ONBOARDING),
    version: () => ipcRenderer.invoke(IPC.APP_VERSION),
    onDictationState: (cb: (s: RecorderState) => void) => subscribe(IPC.DICTATION_STATE, cb),
    onTranscript: (cb: (e: HistoryEntry) => void) => subscribe(IPC.DICTATION_TRANSCRIPT, cb),
    onNavigate: (cb: (tab: string) => void) => subscribe(IPC.SETTINGS_NAVIGATE, cb)
  }
}

contextBridge.exposeInMainWorld('echotype', bridge)
