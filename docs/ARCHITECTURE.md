# EchoType — Architecture

A local-Whisper, push-to-talk voice dictation app for macOS (Windows secondary).
Electron + TypeScript. **Raw transcription** (no LLM cleanup); only deterministic
dictionary replacements + snippet expansion are applied after transcription.

## Stack

| Concern | Choice |
|---|---|
| Runtime | Electron (Node ≥ 20, N-API v6 ABI) |
| Language | TypeScript (main, preload, renderer) |
| Renderer UI | React 18 + Vite (settings window + HUD overlay) |
| Build | `electron-vite` (dev/bundle) + `electron-builder` (package/sign/notarize) |
| Persistence | `better-sqlite3` (history + FTS) · `electron-store` (settings/dictionary/modes) |
| Renderer state | Zustand · Styling: Tailwind CSS |

### Native modules (must be `external` in electron-vite, asar-unpacked when packaged)
- `@fugood/whisper.node` — whisper.cpp binding, Metal on Apple Silicon, prebuilt
  per-platform binaries (N-API v6 → no electron-rebuild).
- `uiohook-napi` — global key **down/up** for push-to-talk (Electron
  `globalShortcut` is press-only and cannot do hold-to-talk).
- `@nut-tree-fork/nut-js` — synthetic paste keystroke + typing fallback
  (public npm, prebuilt; do NOT use the gated `@nut-tree/nut-js`).
- `better-sqlite3` — needs `electron-rebuild` (via `electron-builder install-app-deps`).
- `node-mac-permissions` (optional) — Accessibility/Input-Monitoring TCC flows.

Whisper **models are not bundled** — downloaded on first run into
`app.getPath('userData')/models`.

## Processes & windows

```
MAIN (Node): lifecycle, tray, all native modules, all services, IPC hub
  ├─ HotkeyManager        (uiohook-napi: keydown/keyup → PTT; toggle fallback)
  ├─ AudioRecorder        (proxy to hidden recorder window)
  ├─ TranscriptionService (@fugood/whisper.node)
  ├─ TextInjector         (clipboard + nut-js paste; typing fallback)
  ├─ HistoryStore         (better-sqlite3)         · DictionaryStore (electron-store)
  ├─ SettingsStore        (electron-store)          · ModelManager  (download ggml)
  ├─ PerAppModeResolver   (frontmost-app → mode)    · PermissionsManager
  ├─ TrayController        (Tray + state icon)       · LaunchAtLogin
  └─ DictationController   (orchestrates the loop)   · ipc-router (ipcMain.handle)
RENDERERS:
  ├─ recorder  (hidden, no UI): getUserMedia → AudioWorklet → 16k mono WAV → main
  ├─ hud       (frameless, always-on-top, click-through, content-protected)
  └─ settings  (React tabs: General/Shortcuts/Audio/Modes/Dictionary/Models/History/Permissions/Account)
```

The dictation loop, IPC channels, service interfaces, and per-module
implementation notes live in **`docs/CONTRACT.md`** and **`src/shared/*`**.

## Key risks & gotchas (macOS)

- **Three independent permissions**, users conflate them: Microphone (record),
  Accessibility (paste/inject), Input Monitoring (capture global/modifier hotkeys).
  Missing Accessibility → transcription works but nothing pastes. Missing Input
  Monitoring → the hotkey silently never fires. Deep-link each pane; grants often
  require an app relaunch and may be invalidated on re-sign/update.
- **uiohook crash:** calling `uIOhook.start()` without Accessibility can crash in
  libuv teardown — never start the global hook before the permission check; use
  the toggle fallback until granted.
- **Audio:** `getUserMedia` ignores the `sampleRate` constraint (you'll get 48k) —
  always read `ctx.sampleRate` and downsample to 16k yourself. `MediaRecorder`
  can't emit WAV — use AudioWorklet (not ScriptProcessorNode); `.slice(0)` the
  worklet buffer before posting.
- **Clipboard restore is a race:** snapshot → write → paste → wait ~250ms
  (configurable to 500ms) → restore. Too-early restore pastes old content. Paste
  fails in password/Citrix/RDP fields → expose a per-app typing mode.
- **Packaging:** mark native modules `external`; asar-unpack them; don't strip
  `@fugood/*` optionalDependencies; rebuild `better-sqlite3` to the Electron ABI;
  sign+notarize every binary in `app.asar.unpacked`. The app needs
  Accessibility + Input Monitoring + event taps → ship Developer-ID notarized
  (not Mac App Store sandboxed).
- **Per-app mode:** decide whether to auto-revert mode on app blur (don't leave it
  stuck like superwhisper). **HUD:** `setContentProtection(true)` to hide from
  screen capture; keep repositionable. **Launch-at-login:** mirror the OS's actual
  state in the toggle.

## Build / run

```bash
npm install                 # postinstall rebuilds better-sqlite3 to the Electron ABI
npm run dev                 # electron-vite dev (HMR)
# First launch: grant Mic, Accessibility, Input Monitoring; relaunch if prompted.

npm run typecheck
npm run pack:mac            # electron-builder (arm64 + x64)
```
