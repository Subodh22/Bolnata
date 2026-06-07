/**
 * BOL — text injector (main process).
 *
 * Delivers the transcribed text into whatever app currently has focus, either
 * by hijacking the clipboard + synthetic paste (`'paste'`) or by typing the
 * characters one by one (`'type'`).
 *
 * The synthetic keystrokes are produced via `@nut-tree-fork/nut-js`, which is a
 * native module: it is lazily `require`d and every interaction is wrapped in
 * try/catch so a missing binary or a revoked Accessibility permission degrades
 * gracefully (on macOS we fall back to an `osascript` Cmd+V keystroke) instead
 * of crashing the app.
 */

import { clipboard, nativeImage, systemPreferences } from 'electron'
import type { NativeImage } from 'electron'
import { exec } from 'node:child_process'

import type { InsertStrategy, TextInjector } from '@shared/types'
import { DEFAULT_RESTORE_DELAY_MS } from '@shared/constants'

/* ------------------------------------------------------------------ *\
   Lazy nut-js loading
\* ------------------------------------------------------------------ */

/**
 * Minimal structural typing for the slice of nut.js we use. We avoid importing
 * the package's own types at module scope so that a missing native binary only
 * fails at call time (inside try/catch), never at import time.
 */
interface NutKey {
  LeftCmd: number
  LeftControl: number
  V: number
}

interface NutKeyboard {
  config: { autoDelayMs: number }
  pressKey(...keys: number[]): Promise<unknown>
  releaseKey(...keys: number[]): Promise<unknown>
  type(...input: Array<string | number>): Promise<unknown>
}

interface NutModule {
  keyboard: NutKeyboard
  Key: NutKey
}

let nutCache: NutModule | null | undefined

/** Loads nut.js once; caches `null` if it cannot be loaded. */
function loadNut(): NutModule | null {
  if (nutCache !== undefined) return nutCache
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('@nut-tree-fork/nut-js') as NutModule
    if (!mod || !mod.keyboard || !mod.Key) {
      nutCache = null
      return null
    }
    nutCache = mod
    return mod
  } catch (err) {
    console.error('[text-injector] failed to load @nut-tree-fork/nut-js:', err)
    nutCache = null
    return null
  }
}

/* ------------------------------------------------------------------ *\
   Helpers
\* ------------------------------------------------------------------ */

const isMac = process.platform === 'darwin'

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)))
}

/** Snapshot of the clipboard so we can restore it after a paste. */
interface ClipboardSnapshot {
  text: string
  html: string
  image: NativeImage
}

function snapshotClipboard(): ClipboardSnapshot {
  let text = ''
  let html = ''
  let image: NativeImage
  try {
    text = clipboard.readText()
  } catch (err) {
    console.error('[text-injector] clipboard.readText failed:', err)
  }
  try {
    html = clipboard.readHTML()
  } catch (err) {
    console.error('[text-injector] clipboard.readHTML failed:', err)
  }
  try {
    image = clipboard.readImage()
  } catch (err) {
    console.error('[text-injector] clipboard.readImage failed:', err)
    image = nativeImage.createEmpty()
  }
  return { text, html, image }
}

function restoreClipboard(snap: ClipboardSnapshot): void {
  try {
    if (snap.image && !snap.image.isEmpty()) {
      // An image was on the clipboard; restore it (alongside any text/html that
      // accompanied it) in a single write for best fidelity.
      if (snap.text || snap.html) {
        clipboard.write({
          ...(snap.text ? { text: snap.text } : {}),
          ...(snap.html ? { html: snap.html } : {}),
          image: snap.image
        })
      } else {
        clipboard.writeImage(snap.image)
      }
    } else if (snap.html) {
      clipboard.write({ text: snap.text, html: snap.html })
    } else {
      clipboard.writeText(snap.text)
    }
  } catch (err) {
    console.error('[text-injector] failed to restore clipboard:', err)
    // Best-effort fallback: at least put the plain text back.
    try {
      clipboard.writeText(snap.text)
    } catch {
      /* give up silently */
    }
  }
}

/** macOS fallback: synthesize Cmd+V via System Events. */
function pasteViaAppleScript(): Promise<void> {
  return new Promise((resolve) => {
    const script = 'tell application "System Events" to keystroke "v" using command down'
    exec(`osascript -e '${script}'`, (err) => {
      if (err) {
        console.error('[text-injector] osascript paste fallback failed:', err)
      }
      // Resolve regardless — there is nothing more we can do, and we must not
      // reject on the happy path.
      resolve()
    })
  })
}

/** Sends a paste keystroke (Cmd+V on mac, Ctrl+V elsewhere). */
async function sendPasteKeystroke(): Promise<void> {
  const nut = loadNut()
  if (nut) {
    try {
      nut.keyboard.config.autoDelayMs = 0
      const modifier = isMac ? nut.Key.LeftCmd : nut.Key.LeftControl
      const v = nut.Key.V
      await nut.keyboard.pressKey(modifier, v)
      await nut.keyboard.releaseKey(modifier, v)
      return
    } catch (err) {
      console.error('[text-injector] nut-js paste failed:', err)
      // Best-effort: make sure modifier keys are not left stuck down.
      try {
        await nut.keyboard.releaseKey(isMac ? nut.Key.LeftCmd : nut.Key.LeftControl, nut.Key.V)
      } catch {
        /* ignore */
      }
      if (isMac) {
        await pasteViaAppleScript()
        return
      }
      return
    }
  }
  // nut.js unavailable.
  if (isMac) {
    await pasteViaAppleScript()
  } else {
    console.error('[text-injector] no paste mechanism available on this platform')
  }
}

/* ------------------------------------------------------------------ *\
   Factory
\* ------------------------------------------------------------------ */

export function createTextInjector(): TextInjector {
  async function insertViaPaste(
    text: string,
    opts?: { restoreDelayMs?: number; perCharDelayMs?: number }
  ): Promise<void> {
    const restoreDelayMs = opts?.restoreDelayMs ?? DEFAULT_RESTORE_DELAY_MS
    const snapshot = snapshotClipboard()
    try {
      clipboard.writeText(text)
    } catch (err) {
      console.error('[text-injector] failed to write text to clipboard:', err)
      // Without the text on the clipboard a paste is pointless; bail (but still
      // attempt to restore the original clipboard contents below).
      restoreClipboard(snapshot)
      return
    }

    try {
      await sendPasteKeystroke()
      // Give the foreground app time to read the clipboard before we restore.
      await sleep(restoreDelayMs)
    } finally {
      restoreClipboard(snapshot)
    }
  }

  async function insertViaType(
    text: string,
    opts?: { restoreDelayMs?: number; perCharDelayMs?: number }
  ): Promise<void> {
    const nut = loadNut()
    if (!nut) {
      console.error('[text-injector] cannot type: @nut-tree-fork/nut-js unavailable')
      return
    }
    try {
      nut.keyboard.config.autoDelayMs = opts?.perCharDelayMs ?? 4
      await nut.keyboard.type(text)
    } catch (err) {
      console.error('[text-injector] nut-js type failed:', err)
    }
  }

  return {
    async insert(
      text: string,
      strategy: InsertStrategy,
      opts?: { restoreDelayMs?: number; perCharDelayMs?: number }
    ): Promise<void> {
      if (!text) return
      if (strategy === 'type') {
        await insertViaType(text, opts)
      } else {
        await insertViaPaste(text, opts)
      }
    },

    isAccessibilityGranted(): boolean {
      if (!isMac) return true
      try {
        // `false` = do NOT prompt; just report the current trust state.
        return systemPreferences.isTrustedAccessibilityClient(false)
      } catch (err) {
        console.error('[text-injector] isTrustedAccessibilityClient failed:', err)
        return false
      }
    }
  }
}
