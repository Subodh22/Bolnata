# EchoType

A local-Whisper, push-to-talk **voice dictation** app for macOS (Windows
secondary) — an open clone of [Wispr Flow](https://wisprflow.ai). Hold a hotkey,
speak, and your words are transcribed **on-device** and typed wherever your
cursor is. Lives in the menu bar.

- 🎙️ **Push-to-talk** (hold a key) or **toggle** dictation
- 🧠 **On-device Whisper** transcription (private, offline, no API key) via
  [`@fugood/whisper.node`](https://www.npmjs.com/package/@fugood/whisper.node)
  (Metal-accelerated on Apple Silicon)
- ⌨️ **Types at your cursor** in any app (clipboard-paste, with a typing fallback)
- 📋 Transcription **history** (search, copy, re-insert, delete)
- 📖 Custom **dictionary** (term boosting + misspelling replacements) & **snippets**
- 🪄 **Per-app modes** (auto-switch model/language/behavior by focused app)
- 🎚️ **Model manager** (download/select Whisper sizes), HUD overlay, sound cues,
  launch-at-login

> **Raw transcription** by design — no LLM rewriting. Only deterministic
> dictionary replacements and snippet expansion are applied after transcription.

## Status

This is a from-scratch implementation scaffold with a complete module
architecture. See `docs/ARCHITECTURE.md` and `docs/CONTRACT.md`. It targets a
working dev run on macOS; native modules and OS permissions are required (below).

## Quick start (macOS)

```bash
cd echotype
npm install          # postinstall rebuilds better-sqlite3 to the Electron ABI
npm run dev          # launch with hot reload
```

On first launch EchoType opens **Settings → Permissions**. Grant:

| Permission | Why | Where |
|---|---|---|
| **Microphone** | record your voice | System Settings → Privacy → Microphone |
| **Accessibility** | paste/type at the cursor | …→ Accessibility |
| **Input Monitoring** | capture the global push-to-talk key | …→ Input Monitoring |

After granting Accessibility / Input Monitoring you may need to **relaunch**.
Until those are granted, the global push-to-talk hook stays off and you can use
the **toggle** shortcut (default `⌘⇧D`) instead.

Then open **Settings → Models** and download a model (start with **Base (English)**,
~142 MB). Hold the push-to-talk key (default **F8**), speak, release — your words
are typed where your cursor is.

## How it works

```
hotkey down → record mic (hidden window, Web Audio → 16 kHz mono WAV)
hotkey up   → Whisper transcribe → dictionary replace + snippets
            → append to history → paste/type at cursor
```

Key components (all in `src/`):

- `main/` — Electron main process: services, IPC, windows, the dictation loop
- `preload/` — context-isolated bridges
- `renderer/recorder` — hidden mic-capture window
- `renderer/hud` — floating recording overlay (React)
- `renderer/settings` — settings window (React + Tailwind + Zustand)
- `shared/` — the type contract shared across all processes

## Scripts

```bash
npm run dev          # electron-vite dev (HMR)
npm run build        # bundle main/preload/renderer
npm run typecheck    # tsc (node + web projects)
npm run lint
npm run pack:mac     # electron-builder → release/  (arm64 + x64)
npm run pack:win
```

## Packaging notes

- Native modules are asar-unpacked (`@fugood/*`, `uiohook-napi`,
  `@nut-tree-fork/*`, `better-sqlite3`); `better-sqlite3` is rebuilt to the
  Electron ABI by `electron-builder install-app-deps`.
- Whisper models are **not bundled** — they download into
  `app.getPath('userData')/models` on demand.
- For distribution you must code-sign + notarize with a Developer ID (the app
  needs Accessibility + Input Monitoring, so it can't be a sandboxed Mac App
  Store app). Set `mac.notarize: true` in `electron-builder.yml` once credentials
  are configured.

## License

MIT
# Bolnata
