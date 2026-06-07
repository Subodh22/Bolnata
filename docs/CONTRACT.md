# EchoType — Implementation Contract

This is the binding contract for every module. Read it together with
`src/shared/types.ts`, `src/shared/ipc-channels.ts`, and `src/shared/constants.ts`.
Integration glue is written against the **exact factory signatures** below — do
not deviate from them.

## Conventions (all modules)

- **TypeScript, strict.** No `any` unless unavoidable; prefer the shared types.
- **Factory functions, not classes-as-default.** Each service file exports a
  named `create<ServiceName>(deps?)` function returning the matching interface
  from `@shared/types`. No default exports.
- **Imports:** use the `@shared/*` alias, e.g.
  `import type { HotkeyManager } from '@shared/types'`.
- **Process placement:** every `services/*` file and `windows/*` file runs in the
  **main** process (Node + Electron main APIs allowed). `renderer/**` runs in
  Chromium (DOM/Web APIs; no Node, no `electron` import — use the `window.*`
  bridge). The AudioWorklet file runs in the worklet scope.
- **Native modules** (`@fugood/whisper.node`, `uiohook-napi`, `@nut-tree-fork/nut-js`,
  `better-sqlite3`, `node-mac-permissions`) are `require`/`import`ed in the main
  process only, lazily where noted, and wrapped in try/catch so a missing native
  binary degrades gracefully instead of crashing the app.
- **No throwing on the happy path of IPC handlers**; return typed errors or empty
  results and log via `console.error`.
- Keep each file self-contained. Do not edit files owned by another agent or the
  shared contract.

## Dictation data flow (for context)

```
uiohook keydown(PTT)  →  HotkeyManager 'ptt:start'
  → PerAppModeResolver.resolve() → mode
  → TrayController.setState('listening'); HUD 'listening'
  → AudioRecorder.start({ sampleRate: 16000 })           (main → recorder window)
uiohook keyup(PTT)    →  HotkeyManager 'ptt:stop'
  → AudioRecorder.stop() → RecordedAudio (16k mono WAV)
  → TrayController.setState('transcribing'); HUD 'transcribing'
  → TranscriptionService.transcribe(wav, { language, model })
  → DictionaryStore.applyReplacements() + snippets.expand()
  → HistoryStore.append(...)
  → TextInjector.insert(text, strategy)                  (clipboard + paste)
  → TrayController.setState('idle'); HUD hide
```

---

## Factory signatures (PINNED — integration depends on these exactly)

### Agent A — input & permissions

```ts
// src/main/services/hotkey-manager.ts
import type { HotkeyManager } from '@shared/types'
export function createHotkeyManager(): HotkeyManager

// src/main/services/permissions-manager.ts
import type { PermissionsManager } from '@shared/types'
export function createPermissionsManager(): PermissionsManager

// src/main/services/launch-at-login.ts
import type { LaunchAtLogin } from '@shared/types'
export function createLaunchAtLogin(): LaunchAtLogin
```

### Agent B — audio capture

```ts
// src/main/services/audio-recorder.ts
import type { WebContents } from 'electron'
import type { AudioRecorder } from '@shared/types'
export function createAudioRecorder(deps: {
  getWebContents(): WebContents | null
}): AudioRecorder

// src/renderer/recorder/recorder.ts        — renderer entry script (no export)
// src/renderer/recorder/pcm-worklet.ts     — AudioWorkletProcessor (no export)
```

### Agent C — transcription & models

```ts
// src/main/services/model-manager.ts
import type { ModelManager } from '@shared/types'
export function createModelManager(deps: { modelsDir: string }): ModelManager

// src/main/services/transcription-service.ts
import type { TranscriptionService, WhisperModelId } from '@shared/types'
export function createTranscriptionService(deps: {
  getModelPath(id: WhisperModelId): string | null
  getKeepWarmMs?(): number
}): TranscriptionService
```

### Agent D — output & context

```ts
// src/main/services/text-injector.ts
import type { TextInjector } from '@shared/types'
export function createTextInjector(): TextInjector

// src/main/services/per-app-mode-resolver.ts
import type { PerAppModeResolver, DictationMode, PerAppRule } from '@shared/types'
export function createPerAppModeResolver(deps: {
  getModes(): DictationMode[]
  getRules(): PerAppRule[]
  getDefaultModeId(): string
}): PerAppModeResolver
```

### Agent E — persistence

```ts
// src/main/services/settings-store.ts
import type { SettingsStore } from '@shared/types'
export function createSettingsStore(): SettingsStore

// src/main/services/history-store.ts
import type { HistoryStore } from '@shared/types'
export function createHistoryStore(deps: { dbPath: string }): HistoryStore

// src/main/services/dictionary-store.ts
import type { DictionaryStore } from '@shared/types'
export function createDictionaryStore(): DictionaryStore
```

### Agent F — tray & HUD

```ts
// src/main/services/tray-controller.ts
import type { TrayController, TrayAction } from '@shared/types'
export function createTrayController(deps: {
  iconsDir: string
  onCommand(action: TrayAction, arg?: string): void
}): TrayController

// src/renderer/hud/Hud.tsx
export function Hud(): JSX.Element     // reads window.hud.onState(...)
```

### Agent G — settings UI

```ts
// src/renderer/settings/App.tsx
export function App(): JSX.Element
// src/renderer/settings/store.ts        — zustand store (named exports)
// src/renderer/settings/api.ts          — typed wrappers over window.echotype
// src/renderer/settings/tabs/*.tsx       — one component per tab (named exports)
```

---

## Per-module implementation notes

### hotkey-manager.ts (A)
- Use `uiohook-napi` (`import { uIOhook, UiohookKey } from 'uiohook-napi'`) for
  global key **down/up**; Electron `globalShortcut` for the **toggle** fallback.
- `init(cfg, { enableGlobalHook })`: only call `uIOhook.start()` when
  `enableGlobalHook` is true (Accessibility granted) — calling it without
  permission can crash. Always register the `globalShortcut` toggle.
- Map `cfg.pttKey` (e.g. `'F8'`, `'RightSuper'`, `'RightAlt'`, `'RightControl'`,
  `'Space'`) → `UiohookKey` numeric code via a lookup table; ignore unknown names.
- In push-to-talk mode: keydown of the PTT key emits `ptt:start` (once, guard
  against auto-repeat), keyup emits `ptt:stop`. The cancel key emits `cancel`.
- In toggle mode: the global hook is not needed for activation; the toggle
  accelerator flips start/stop. `cancelKey` still emits `cancel` if hook on.
- `pause()`/`resume()` gate event emission. `dispose()` stops the hook and
  `globalShortcut.unregisterAll()`. Guard everything in try/catch.

### permissions-manager.ts (A)
- macOS: microphone via Electron `systemPreferences.getMediaAccessStatus('microphone')`
  / `askForMediaAccess('microphone')`. Accessibility via
  `systemPreferences.isTrustedAccessibilityClient(true)` **once** to prompt, then
  poll `isTrustedAccessibilityClient(false)` (never re-call with `true` while
  polling — it suppresses the prompt). Input Monitoring via the optional
  `node-mac-permissions` module (`getAuthStatus('input-monitoring')`); if that
  module is unavailable, report `'unsupported'`.
- `openPane(kind)`: `shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'|'..._InputMonitoring'|'..._Microphone')`.
- Non-macOS: microphone follows Electron; accessibility/inputMonitoring →
  `'granted'` on Windows (no equivalent gate) or `'unsupported'`.
- `onChange`: poll status on an interval (~2s) and emit when it changes.

### launch-at-login.ts (A)
- Use Electron `app.setLoginItemSettings({ openAtLogin })` /
  `app.getLoginItemSettings()`. `syncFromOS()` reads the OS state and returns it.
  (Electron uses the modern login-item mechanism under the hood.)

### audio-recorder.ts (B, main side)
- A thin proxy to the hidden recorder window. `start()` sends `IPC.REC_START`
  (with options) to `deps.getWebContents()`. `stop()` sends `IPC.REC_STOP` and
  returns a Promise that resolves on the next `IPC.REC_WAV` from that window
  (match `event.sender`). Forward `IPC.REC_LEVEL`/`IPC.REC_ERROR` to `onLevel`/
  `onError` subscribers. `cancel()` sends `IPC.REC_CANCEL`. Register the
  `ipcMain.on` listeners for `REC_*` here (the ipc-router does NOT touch `REC_*`).

### recorder.ts + pcm-worklet.ts (B, renderer)
- Use `window.recorder` (`RecorderBridge`). On `onStart`: `getUserMedia({ audio:
  { channelCount:1, echoCancellation:true, noiseSuppression:true,
  autoGainControl:false }})`, create `AudioContext`, `addModule` the worklet,
  pipe mic → `AudioWorkletNode('pcm-worklet')` (do NOT connect to destination).
  Collect Float32 frames. On `onStop`: concat, **downsample to 16k mono** (use
  `libsamplerate-js` for anti-aliased resampling; fall back to linear interp),
  encode a 16-bit PCM mono WAV (44-byte header), `sendWav({ wav, durationMs,
  sampleRate: 16000 })`. Emit RMS level periodically via `sendLevel`. Read the
  **actual** `audioContext.sampleRate` (often 48000) — never assume 16000.
- The worklet **must `.slice(0)`** each input buffer before `postMessage`.
- Load the worklet via `audioContext.audioWorklet.addModule(new URL('./pcm-worklet.ts', import.meta.url).href)` (Vite rewrites this to a real asset URL).
- pcm-worklet.ts: add ambient declarations at the top so it typechecks under the
  DOM lib, e.g.:
  ```ts
  declare const sampleRate: number
  declare class AudioWorkletProcessor { readonly port: MessagePort; constructor() }
  declare function registerProcessor(name: string, ctor: unknown): void
  ```

### transcription-service.ts (C)
- Use `@fugood/whisper.node` (`import { initWhisper } from '@fugood/whisper.node'`).
  `loadModel(id)`: resolve path via `deps.getModelPath(id)`; if null, throw a
  clear "model not installed" error. `initWhisper({ filePath: modelPath, useGpu:
  true })` (Metal on Apple Silicon). Cache the context; respect keep-warm: after
  `transcribe`, schedule `release()` after `getKeepWarmMs?.()` ms (0 = release
  immediately).
- `transcribe(wav, opts)`: the WAV is a 16k mono 16-bit ArrayBuffer; write it to
  a temp file and use `transcribeFile`, OR strip the 44-byte header to raw PCM
  and use `transcribeData`. Prefer writing a temp `.wav` (simplest, robust) in
  `os.tmpdir()` and deleting it after. Pass `{ language, temperature, prompt }`.
  Return `{ text, segments, durationMs }`.
- Verify the actual `@fugood/whisper.node` API names against its README at impl
  time (method may be `transcribe` / `transcribeFile` / return `{ promise }`);
  adapt and wrap in try/catch. Lazy-require the module.

### model-manager.ts (C)
- `catalog()` returns `MODEL_CATALOG` from `@shared/constants`. `installed()`
  scans `deps.modelsDir` for `ggml-<id>.bin`. `getModelPath(id)` returns that
  path or null. `download(id, onProgress)`: stream the catalog `url` to
  `modelsDir/ggml-<id>.bin` using Node `https`/`fetch`, emitting
  `ModelDownloadProgress`; write to a `.part` file then rename on completion;
  verify size; emit `done`. `delete(id)` unlinks the file. Create `modelsDir` if
  missing.

### text-injector.ts (D)
- `insert(text, 'paste', opts)`: snapshot clipboard (text+html+image via Electron
  `clipboard`), `clipboard.writeText(text)`, send paste keystroke, wait
  `opts.restoreDelayMs ?? 250` ms, restore. Paste keystroke: `@nut-tree-fork/nut-js`
  `keyboard.pressKey(Key.LeftCmd, Key.V)` then `releaseKey` (mac) /
  `Key.LeftControl` (win/linux); on failure fall back to macOS
  `osascript -e 'tell application "System Events" to keystroke "v" using command down'`.
- `insert(text, 'type', opts)`: `nut-js keyboard.type(text)` with a small
  `autoDelayMs` (from `opts.perCharDelayMs`).
- `isAccessibilityGranted()`: `systemPreferences.isTrustedAccessibilityClient(false)`
  on mac; true elsewhere. Lazy-require nut-js; if it throws, use the AppleScript
  fallback on mac.

### per-app-mode-resolver.ts (D)
- `getFrontmostApp()`: macOS — run an AppleScript via `child_process.execFile`
  `osascript` to get the frontmost process name + bundle id (and, for known
  browsers like Safari/Chrome, the active tab URL). Windows — best-effort via
  `active-win`-style logic is out of scope; return `{ name: '' }`.
- `resolve()`: match frontmost app against `deps.getRules()` (bundleId/appName/
  urlPattern); the first match's mode wins, else `deps.getDefaultModeId()`. Look
  up the `DictationMode` from `deps.getModes()`; fall back to a synthesized
  default mode if missing.

### settings-store.ts (E)
- `electron-store` keyed `settings`, default `DEFAULT_SETTINGS` from
  `@shared/constants`. `set(partial)` deep-merges and persists, then notifies
  `onChange` subscribers with the full settings. `reset()` restores defaults.

### history-store.ts (E)
- `better-sqlite3` at `deps.dbPath`. Schema: a `history` table (id TEXT PK, ts,
  app, mode, language, text, durationMs, wordCount, audioPath) plus an FTS5
  virtual table on `text` (+ a fallback `LIKE` query if FTS5 is unavailable).
  Lazy-require better-sqlite3; if it fails to load, fall back to an in-memory
  array implementation so the app still runs. `append` generates an id
  (`crypto.randomUUID()`), computes wordCount. `query` filters by text/app/date
  with limit/offset, newest first. `applyRetention` deletes by age/count.

### dictionary-store.ts (E)
- `electron-store` keyed `dictionary` (DictionaryEntry[]) and `snippets`
  (Snippet[]). `applyReplacements(text)`: whole-word, case-insensitive,
  one-rule-per-word, replacing `misspelling` → `term`. `boostPrompt()`: join the
  boosted entries' `term`s with spaces. `snippets.expand(text)`: replace whole
  trigger phrases with expansions. `add` generates ids with `crypto.randomUUID()`.

### tray-controller.ts (F)
- Electron `Tray` + `Menu`. Load state icons from `deps.iconsDir`
  (`idle.png`, `listening.png`, `transcribing.png`, `error.png`) — if a file is
  missing, fall back to a generated/empty `nativeImage` (don't crash). Context
  menu: Start/Stop dictation (`toggleRecord`), Pause/Resume, Open History, Open
  Settings, Quit — each calling `deps.onCommand(action)`. `setState` swaps the
  icon + tooltip; `setPaused` toggles the menu label; `setLanguage` updates a
  menu indicator. Use a Template image name on mac (`...Template.png`) if
  available.

### Hud.tsx (F)
- Subscribe to `window.hud.onState`. Render compact states: idle (hidden/empty),
  listening (pulsing mic + waveform/level bar from `state.level`), transcribing
  (spinner), error (message). Transparent background, small, centered content.
  Tailwind classes. No router.

### settings/* (G)
- `api.ts`: thin typed wrappers over `window.echotype` (the `EchoTypeBridge`).
- `store.ts`: zustand store holding `settings`, `permissions`, `models`,
  `dictionary`, `snippets`, `modes`, `rules`, and loading/error flags, with
  actions that call `api.ts` and update state; subscribe to `onChanged`,
  `onProgress`, `onChanged` permissions, `onAdded` history.
- `App.tsx`: left sidebar nav + right content; tabs: General, Shortcuts, Audio,
  Modes, Dictionary, Models, History, Permissions, Account. Dark-mode aware.
- `tabs/*.tsx`: one component each, wired to the store/api. Permissions tab shows
  live status + "Open System Settings" buttons + a relaunch hint. Models tab
  lists the catalog with download progress + select-default. Dictionary tab does
  CRUD on entries + snippets. History tab: search, list, copy, re-insert, delete,
  clear. Keep them functional and clean; this is a real settings UI.
```
