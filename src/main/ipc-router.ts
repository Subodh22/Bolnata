import { ipcMain, app } from 'electron'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { IPC } from '@shared/ipc-channels'
import type { DictUpdatePayload, HistoryExportPayload } from '@shared/ipc-channels'
import type {
  SettingsStore,
  DictionaryStore,
  HistoryStore,
  ModelManager,
  PermissionsManager,
  TextInjector,
  LaunchAtLogin,
  DeepPartial,
  AppSettings,
  DictionaryEntry,
  Snippet,
  HistoryQuery,
  HistoryEntry,
  DictationMode,
  PerAppRule,
  WhisperModelId,
  PermissionKind
} from '@shared/types'
import type { ModesStore } from './services/modes-store'
import type { DictationController } from './dictation-controller'

export interface IpcDeps {
  settings: SettingsStore
  dictionary: DictionaryStore
  history: HistoryStore
  modelManager: ModelManager
  modes: ModesStore
  permissions: PermissionsManager
  injector: TextInjector
  launchAtLogin: LaunchAtLogin
  controller: DictationController
  sendToSettings(channel: string, payload: unknown): void
}

function exportHistory(entries: HistoryEntry[], format: HistoryExportPayload['format']): string {
  const dir = join(app.getPath('userData'), 'exports')
  mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const file = join(dir, `echotype-history-${stamp}.${format}`)

  let content = ''
  if (format === 'json') {
    content = JSON.stringify(entries, null, 2)
  } else if (format === 'csv') {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    content =
      'ts,app,mode,language,wordCount,durationMs,text\n' +
      entries
        .map((e) =>
          [e.ts, e.app, e.mode, e.language, e.wordCount, e.durationMs, e.text].map(esc).join(',')
        )
        .join('\n')
  } else if (format === 'md') {
    content = entries
      .map((e) => `### ${new Date(e.ts).toLocaleString()} — ${e.app ?? 'Unknown'}\n\n${e.text}\n`)
      .join('\n---\n\n')
  } else {
    content = entries.map((e) => e.text).join('\n\n')
  }
  writeFileSync(file, content, 'utf8')
  return file
}

const CHANNELS: string[] = [
  IPC.SETTINGS_GET,
  IPC.SETTINGS_SET,
  IPC.SETTINGS_RESET,
  IPC.DICT_LIST,
  IPC.DICT_ADD,
  IPC.DICT_UPDATE,
  IPC.DICT_DELETE,
  IPC.SNIPPET_LIST,
  IPC.SNIPPET_UPSERT,
  IPC.SNIPPET_DELETE,
  IPC.HIST_QUERY,
  IPC.HIST_GET,
  IPC.HIST_DELETE,
  IPC.HIST_CLEAR,
  IPC.HIST_REINSERT,
  IPC.HIST_EXPORT,
  IPC.MODEL_CATALOG,
  IPC.MODEL_INSTALLED,
  IPC.MODEL_DOWNLOAD,
  IPC.MODEL_DELETE,
  IPC.MODEL_SELECT,
  IPC.MODE_LIST,
  IPC.MODE_UPSERT,
  IPC.MODE_DELETE,
  IPC.RULES_GET,
  IPC.RULES_SET,
  IPC.PERM_STATUS,
  IPC.PERM_REQUEST,
  IPC.PERM_OPEN,
  IPC.APP_TOGGLE_RECORD,
  IPC.APP_RERUN_ONBOARDING,
  IPC.APP_COMPLETE_ONBOARDING,
  IPC.APP_VERSION
]

/** Register all request/response IPC handlers. Returns a disposer. */
export function registerIpc(deps: IpcDeps): () => void {
  const {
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
  } = deps

  // --- settings -------------------------------------------------------
  ipcMain.handle(IPC.SETTINGS_GET, () => settings.get())
  ipcMain.handle(IPC.SETTINGS_SET, (_e, p: DeepPartial<AppSettings>) => {
    const next = settings.set(p)
    if (p.general && typeof p.general.launchAtLogin === 'boolean') {
      try {
        launchAtLogin.set(p.general.launchAtLogin)
      } catch (err) {
        console.error('launchAtLogin.set failed', err)
      }
    }
    return next
  })
  ipcMain.handle(IPC.SETTINGS_RESET, () => settings.reset())

  // --- dictionary / snippets -----------------------------------------
  ipcMain.handle(IPC.DICT_LIST, () => dictionary.list())
  ipcMain.handle(IPC.DICT_ADD, (_e, entry: Omit<DictionaryEntry, 'id'>) => dictionary.add(entry))
  ipcMain.handle(IPC.DICT_UPDATE, (_e, { id, patch }: DictUpdatePayload) =>
    dictionary.update(id, patch)
  )
  ipcMain.handle(IPC.DICT_DELETE, (_e, id: string) => dictionary.delete(id))
  ipcMain.handle(IPC.SNIPPET_LIST, () => dictionary.snippets.list())
  ipcMain.handle(IPC.SNIPPET_UPSERT, (_e, s: Snippet) => dictionary.snippets.upsert(s))
  ipcMain.handle(IPC.SNIPPET_DELETE, (_e, id: string) => dictionary.snippets.delete(id))

  // --- history --------------------------------------------------------
  ipcMain.handle(IPC.HIST_QUERY, (_e, q: HistoryQuery) => history.query(q))
  ipcMain.handle(IPC.HIST_GET, (_e, id: string) => history.get(id))
  ipcMain.handle(IPC.HIST_DELETE, (_e, id: string) => history.delete(id))
  ipcMain.handle(IPC.HIST_CLEAR, () => history.clear())
  ipcMain.handle(IPC.HIST_REINSERT, async (_e, id: string) => {
    const entry = history.get(id)
    if (entry) {
      await injector.insert(entry.text, settings.get().insert.strategy, {
        restoreDelayMs: settings.get().insert.restoreDelayMs
      })
    }
  })
  ipcMain.handle(IPC.HIST_EXPORT, (_e, p: HistoryExportPayload) => {
    const entries = p.ids?.length
      ? p.ids.map((id) => history.get(id)).filter((e): e is HistoryEntry => !!e)
      : history.query({ limit: 100000 })
    return exportHistory(entries, p.format)
  })

  // --- models ---------------------------------------------------------
  ipcMain.handle(IPC.MODEL_CATALOG, () => modelManager.catalog())
  ipcMain.handle(IPC.MODEL_INSTALLED, () => modelManager.installed())
  ipcMain.handle(IPC.MODEL_DOWNLOAD, (_e, id: WhisperModelId) =>
    modelManager.download(id, (progress) => sendToSettings(IPC.MODEL_PROGRESS, progress))
  )
  ipcMain.handle(IPC.MODEL_DELETE, (_e, id: WhisperModelId) => modelManager.delete(id))
  ipcMain.handle(IPC.MODEL_SELECT, (_e, id: WhisperModelId) =>
    settings.set({ models: { defaultModel: id } })
  )

  // --- modes / rules --------------------------------------------------
  ipcMain.handle(IPC.MODE_LIST, () => modes.listModes())
  ipcMain.handle(IPC.MODE_UPSERT, (_e, m: DictationMode) => modes.upsertMode(m))
  ipcMain.handle(IPC.MODE_DELETE, (_e, id: string) => modes.deleteMode(id))
  ipcMain.handle(IPC.RULES_GET, () => modes.getRules())
  ipcMain.handle(IPC.RULES_SET, (_e, rules: PerAppRule[]) => modes.setRules(rules))

  // --- permissions ----------------------------------------------------
  ipcMain.handle(IPC.PERM_STATUS, () => permissions.getStatus())
  ipcMain.handle(IPC.PERM_REQUEST, (_e, kind: PermissionKind) => permissions.request(kind))
  ipcMain.handle(IPC.PERM_OPEN, (_e, kind: PermissionKind) => permissions.openPane(kind))

  // --- app control ----------------------------------------------------
  ipcMain.handle(IPC.APP_TOGGLE_RECORD, () => controller.toggle())
  ipcMain.handle(IPC.APP_RERUN_ONBOARDING, () =>
    settings.set({ general: { onboardingCompleted: false } })
  )
  ipcMain.handle(IPC.APP_COMPLETE_ONBOARDING, () =>
    settings.set({ general: { onboardingCompleted: true } })
  )
  ipcMain.handle(IPC.APP_VERSION, () => app.getVersion())

  return () => {
    for (const ch of CHANNELS) ipcMain.removeHandler(ch)
  }
}
