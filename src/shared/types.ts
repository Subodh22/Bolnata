/**
 * BOL — shared type contract.
 *
 * This file is the single source of truth for the data shapes and service
 * interfaces that cross the main / preload / renderer boundary. It is imported
 * by all three processes, so it MUST stay free of any runtime imports
 * (no `electron`, no native modules) — types only.
 *
 * Implementation modules satisfy the interfaces below via factory functions
 * (see docs/CONTRACT.md for the exact factory signatures and conventions).
 */

/* ------------------------------------------------------------------ *\
   Utility
\* ------------------------------------------------------------------ */

export type DeepPartial<T> = {
  [P in keyof T]?: T[P] extends (infer U)[]
    ? U[]
    : T[P] extends object
      ? DeepPartial<T[P]>
      : T[P]
}

export type Unsubscribe = () => void

/* ------------------------------------------------------------------ *\
   Core enums / unions
\* ------------------------------------------------------------------ */

export type RecorderState = 'idle' | 'listening' | 'transcribing' | 'error' | 'paused'

export type InsertStrategy = 'paste' | 'type'

export type HotkeyMode = 'pushToTalk' | 'toggle'

export type Theme = 'light' | 'dark' | 'system'

/** Well-known ggml Whisper model ids; arbitrary strings are also allowed. */
export type WhisperModelId =
  | 'tiny'
  | 'tiny.en'
  | 'base'
  | 'base.en'
  | 'small'
  | 'small.en'
  | 'medium'
  | 'medium.en'
  | 'large-v3'
  | 'large-v3-turbo'
  | (string & {})

export type PermissionKind = 'microphone' | 'accessibility' | 'inputMonitoring'
export type PermissionState = 'granted' | 'denied' | 'not-determined' | 'restricted' | 'unsupported'

export type TrayAction =
  | 'toggleRecord'
  | 'pause'
  | 'resume'
  | 'openSettings'
  | 'openHistory'
  | 'setLanguage'
  | 'setMode'
  | 'quit'

/* ------------------------------------------------------------------ *\
   Settings
\* ------------------------------------------------------------------ */

export interface HotkeyConfig {
  /** Key held for push-to-talk; a human-readable name resolved to a uiohook
   *  keycode by HotkeyManager (e.g. 'F8', 'RightSuper', 'RightAlt'). */
  pttKey: string
  /** Electron accelerator used for the toggle fallback (works without the
   *  global hook / Accessibility), e.g. 'CommandOrControl+Shift+D'. */
  toggleAccelerator: string
  /** Key that cancels an in-progress dictation (e.g. 'Escape'). */
  cancelKey: string
  mode: HotkeyMode
}

export interface AppSettings {
  general: {
    launchAtLogin: boolean
    startHidden: boolean
    defaultLanguage: string
    defaultMode: string
    theme: Theme
    onboardingCompleted: boolean
  }
  hotkeys: HotkeyConfig
  audio: {
    deviceId?: string
    soundCues: boolean
    cueVolume: number // 0..1
    muteOthers: boolean
  }
  insert: {
    strategy: InsertStrategy
    restoreDelayMs: number
    /**
     * Active-tab URL substrings that should always use the `'type'` strategy
     * regardless of the mode's strategy. Some web editors (e.g. claude.ai's
     * ProseMirror composer) silently drop a synthetic clipboard paste but accept
     * synthesized keystrokes. Matched case-insensitively against the frontmost
     * browser's URL; empty list disables the override.
     */
    typeUrlPatterns: string[]
  }
  models: {
    defaultModel: WhisperModelId
    keepWarmMs: number // 0 = release immediately after each use
  }
  history: {
    enabled: boolean
    storeAudio: boolean
    maxDays?: number
    maxEntries?: number
    excludedApps: string[]
  }
  hud: {
    show: boolean
    position: { x: number; y: number } | null // null = auto (near bottom-center)
    showWaveform: boolean
  }
}

/* ------------------------------------------------------------------ *\
   Dictionary & snippets
\* ------------------------------------------------------------------ */

export interface DictionaryEntry {
  id: string
  /** The correct term (also used as a recognition hint when `boosted`). */
  term: string
  /** Optional whole-word replacement: when transcription contains this
   *  (mis)spelling, replace it with `term`. */
  misspelling?: string
  boosted: boolean
}

export interface Snippet {
  id: string
  /** Spoken trigger phrase (whole-phrase, case-insensitive). */
  trigger: string
  expansion: string
}

/* ------------------------------------------------------------------ *\
   History
\* ------------------------------------------------------------------ */

export interface HistoryEntry {
  id: string
  ts: number // epoch ms
  app: string | null
  mode: string
  language: string
  text: string
  durationMs: number
  wordCount: number
  audioPath?: string
}

export interface HistoryQuery {
  text?: string
  app?: string
  from?: number
  to?: number
  limit?: number
  offset?: number
}

export interface RetentionPolicy {
  maxDays?: number
  maxEntries?: number
}

/* ------------------------------------------------------------------ *\
   Modes & per-app rules
\* ------------------------------------------------------------------ */

export interface DictationMode {
  id: string
  name: string
  model: WhisperModelId
  language: string
  insertStrategy: InsertStrategy
  muteOthers?: boolean
}

export interface PerAppRule {
  id: string
  match: { bundleId?: string; appName?: string; urlPattern?: string }
  modeId: string
}

export interface FrontmostApp {
  bundleId?: string
  name: string
  url?: string
}

/* ------------------------------------------------------------------ *\
   Models
\* ------------------------------------------------------------------ */

export interface WhisperModelInfo {
  id: WhisperModelId
  label: string
  sizeMB: number
  /** Rough relative speed/accuracy hints for the UI. */
  speed: 'fastest' | 'fast' | 'balanced' | 'slow' | 'slowest'
  accuracy: 'low' | 'medium' | 'high' | 'highest'
  multilingual: boolean
  /** Download URL for the ggml .bin (Hugging Face). */
  url: string
  sha256?: string
}

export interface InstalledModel {
  id: WhisperModelId
  path: string
  sizeBytes: number
}

export interface ModelDownloadProgress {
  id: WhisperModelId
  receivedBytes: number
  totalBytes: number
  done: boolean
  error?: string
}

/* ------------------------------------------------------------------ *\
   Permissions
\* ------------------------------------------------------------------ */

export type PermissionStatus = Record<PermissionKind, PermissionState>

/* ------------------------------------------------------------------ *\
   Audio / transcription DTOs
\* ------------------------------------------------------------------ */

export interface AudioCaptureOptions {
  sampleRate: number // target rate, e.g. 16000
  deviceId?: string
}

export interface RecordedAudio {
  /** 16-bit PCM mono WAV (with 44-byte header) at `sampleRate`. */
  wav: ArrayBuffer
  durationMs: number
  sampleRate: number
}

export interface TranscribeOptions {
  language: string
  model: WhisperModelId
  temperature?: number
  /** Optional initial prompt / boosted vocabulary terms. */
  prompt?: string
}

export interface TranscriptSegment {
  t0: number // ms
  t1: number // ms
  text: string
}

export interface TranscriptionResult {
  text: string
  segments?: TranscriptSegment[]
  durationMs: number
}

/** Live state pushed to the HUD overlay window. */
export interface HudState {
  state: RecorderState
  level?: number // 0..1 input RMS while listening
  message?: string
  text?: string // partial/last transcript to preview
}

/* ------------------------------------------------------------------ *\
   Service interfaces (implemented in src/main/services/*)
\* ------------------------------------------------------------------ */

export type HotkeyEvent = 'ptt:start' | 'ptt:stop' | 'cancel'

export interface HotkeyManager {
  /** Registers hotkeys. `enableGlobalHook` must be false unless the OS-level
   *  key-listen permission (Accessibility/Input Monitoring) is granted —
   *  starting the global hook without it can crash the process. When false,
   *  only the toggle accelerator is active. */
  init(cfg: HotkeyConfig, opts: { enableGlobalHook: boolean }): Promise<void>
  updateConfig(cfg: HotkeyConfig): void
  setGlobalHookEnabled(enabled: boolean): Promise<void>
  on(evt: HotkeyEvent, cb: () => void): Unsubscribe
  pause(): void
  resume(): void
  isPaused(): boolean
  dispose(): void
}

export interface AudioRecorder {
  start(opts: AudioCaptureOptions): Promise<void>
  /** Resolves with the captured audio once the recorder window returns it. */
  stop(): Promise<RecordedAudio>
  cancel(): void
  isRecording(): boolean
  onLevel(cb: (rms: number) => void): Unsubscribe
  onError(cb: (message: string) => void): Unsubscribe
}

export interface TranscriptionService {
  loadModel(model: WhisperModelId): Promise<void>
  isModelLoaded(model: WhisperModelId): boolean
  transcribe(wav: ArrayBuffer, opts: TranscribeOptions): Promise<TranscriptionResult>
  /** Free the in-memory model (respecting keep-warm timers). */
  release(): Promise<void>
}

export interface TextInjector {
  insert(
    text: string,
    strategy: InsertStrategy,
    opts?: { restoreDelayMs?: number; perCharDelayMs?: number }
  ): Promise<void>
  isAccessibilityGranted(): boolean
}

export interface HistoryStore {
  append(e: Omit<HistoryEntry, 'id'>): HistoryEntry
  query(q: HistoryQuery): HistoryEntry[]
  get(id: string): HistoryEntry | null
  delete(id: string): void
  clear(): void
  applyRetention(policy: RetentionPolicy): void
  close(): void
}

export interface SnippetStore {
  list(): Snippet[]
  upsert(s: Snippet): Snippet
  delete(id: string): void
  /** Expand any matching trigger phrases within the text. */
  expand(text: string): string
}

export interface DictionaryStore {
  list(): DictionaryEntry[]
  add(e: Omit<DictionaryEntry, 'id'>): DictionaryEntry
  update(id: string, p: Partial<DictionaryEntry>): void
  delete(id: string): void
  /** Whole-word, one-rule-per-word replacements applied post-transcription. */
  applyReplacements(text: string): string
  /** Space-joined boosted terms suitable for use as a Whisper initial prompt. */
  boostPrompt(): string
  snippets: SnippetStore
}

export interface SettingsStore {
  get(): AppSettings
  set(p: DeepPartial<AppSettings>): AppSettings
  reset(): AppSettings
  onChange(cb: (s: AppSettings) => void): Unsubscribe
}

export interface PerAppModeResolver {
  /** Inspects the frontmost app and returns the mode to use right now. */
  resolve(): Promise<DictationMode>
  getFrontmostApp(): Promise<FrontmostApp>
  setRules(rules: PerAppRule[]): void
  setModes(modes: DictationMode[]): void
  setDefaultModeId(id: string): void
}

export interface TrayController {
  init(): void
  setState(s: RecorderState): void
  setLanguage(lang: string): void
  setPaused(paused: boolean): void
  dispose(): void
}

export interface PermissionsManager {
  getStatus(): Promise<PermissionStatus>
  /** Request a single permission; resolves with the resulting state. */
  request(kind: PermissionKind): Promise<PermissionState>
  /** Open the relevant System Settings pane (macOS) for a permission. */
  openPane(kind: PermissionKind): Promise<void>
  onChange(cb: (status: PermissionStatus) => void): Unsubscribe
}

export interface ModelManager {
  catalog(): WhisperModelInfo[]
  installed(): InstalledModel[]
  isInstalled(id: WhisperModelId): boolean
  getModelPath(id: WhisperModelId): string | null
  download(id: WhisperModelId, onProgress: (p: ModelDownloadProgress) => void): Promise<InstalledModel>
  delete(id: WhisperModelId): void
}

export interface LaunchAtLogin {
  isEnabled(): boolean
  set(enabled: boolean): void
  /** Reconcile the stored preference with the OS's actual login-item state. */
  syncFromOS(): boolean
}
