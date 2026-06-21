# CLAUDE.md

## Project
BOL — Electron + Vite + React desktop dictation app (macOS primary).

## Commands
- `npm run dev` — start dev server (use `env -u ELECTRON_RUN_AS_NODE npm run dev`)
- `npm run test` — run vitest
- `npm run typecheck` — typecheck both main (tsconfig.node.json) and renderer (tsconfig.json)
- `npm run build` — production build

## Architecture
- `src/main/` — Electron main process (Node, tsconfig.node.json)
- `src/preload/` — Electron preload scripts (tsconfig.node.json)
- `src/renderer/` — React UI (Chromium, tsconfig.json)
- `src/shared/` — shared types and constants (imported by all three)

## Conventions
- Conventional commits (feat:, fix:, refactor:, test:, etc.)
- Tests live next to source files (*.test.ts)
- Vitest for testing
- Run tests before pushing
- Windows need `sandbox: false` for contextBridge
