/**
 * BOL — per-app dictation mode resolver (main process).
 *
 * Inspects the frontmost application (and, for known browsers, the active tab
 * URL) and decides which `DictationMode` to use. The first matching `PerAppRule`
 * wins; otherwise the configured default mode is used. All native/OS access is
 * via `osascript` (`child_process.execFile`) and is fully guarded so that a
 * scripting failure or denied Automation permission degrades to "no frontmost
 * info" rather than throwing.
 */

import { execFile } from 'node:child_process'

import type {
  DictationMode,
  FrontmostApp,
  PerAppModeResolver,
  PerAppRule,
  WhisperModelId
} from '@shared/types'

/* ------------------------------------------------------------------ *\
   AppleScript helpers
\* ------------------------------------------------------------------ */

const isMac = process.platform === 'darwin'

/** Browsers whose active-tab URL we can fetch via AppleScript. */
const BROWSER_URL_SCRIPTS: Record<string, string> = {
  Safari: 'tell application "Safari" to return URL of front document',
  'Google Chrome': 'tell application "Google Chrome" to return URL of active tab of front window',
  'Brave Browser': 'tell application "Brave Browser" to return URL of active tab of front window',
  'Microsoft Edge': 'tell application "Microsoft Edge" to return URL of active tab of front window',
  Arc: 'tell application "Arc" to return URL of active tab of front window'
}

/**
 * AppleScript that prints the frontmost app's display name and bundle id,
 * newline-separated. Best-effort: if the bundle id cannot be read we still get
 * the name.
 */
const FRONTMOST_SCRIPT = [
  'tell application "System Events"',
  '  set frontApp to first application process whose frontmost is true',
  '  set appName to name of frontApp',
  '  try',
  '    set bid to bundle identifier of frontApp',
  '  on error',
  '    set bid to ""',
  '  end try',
  'end tell',
  'return appName & "\\n" & bid'
].join('\n')

/** Runs `osascript -e <script>`, resolving to trimmed stdout (or '' on error). */
function runOsascript(script: string, timeoutMs = 1500): Promise<string> {
  return new Promise((resolve) => {
    try {
      execFile('osascript', ['-e', script], { timeout: timeoutMs }, (err, stdout) => {
        if (err) {
          // Denied Automation permission, app not scriptable, timeout, etc.
          resolve('')
          return
        }
        resolve(typeof stdout === 'string' ? stdout.trim() : '')
      })
    } catch (err) {
      console.error('[per-app-mode-resolver] execFile osascript threw:', err)
      resolve('')
    }
  })
}

async function readFrontmostApp(): Promise<FrontmostApp> {
  if (!isMac) return { name: '' }

  const out = await runOsascript(FRONTMOST_SCRIPT)
  if (!out) return { name: '' }

  const lines = out.split('\n')
  const name = (lines[0] ?? '').trim()
  const bundleId = (lines[1] ?? '').trim() || undefined
  const app: FrontmostApp = { name, ...(bundleId ? { bundleId } : {}) }

  // Best-effort active-tab URL for known browsers.
  const urlScript = BROWSER_URL_SCRIPTS[name]
  if (urlScript) {
    const url = await runOsascript(urlScript)
    if (url) app.url = url
  }

  return app
}

/* ------------------------------------------------------------------ *\
   Matching
\* ------------------------------------------------------------------ */

function safeRegExp(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern, 'i')
  } catch (err) {
    console.error('[per-app-mode-resolver] invalid urlPattern regex:', pattern, err)
    return null
  }
}

/** Whether a rule matches the given frontmost app. */
function ruleMatches(rule: PerAppRule, app: FrontmostApp): boolean {
  const { bundleId, appName, urlPattern } = rule.match

  // A rule with no criteria never matches (avoid an accidental catch-all).
  if (!bundleId && !appName && !urlPattern) return false

  if (bundleId) {
    if (!app.bundleId) return false
    if (app.bundleId.toLowerCase() !== bundleId.toLowerCase()) return false
  }

  if (appName) {
    if (!app.name) return false
    if (!app.name.toLowerCase().includes(appName.toLowerCase())) return false
  }

  if (urlPattern) {
    if (!app.url) return false
    const re = safeRegExp(urlPattern)
    if (!re || !re.test(app.url)) return false
  }

  return true
}

/* ------------------------------------------------------------------ *\
   Factory
\* ------------------------------------------------------------------ */

export function createPerAppModeResolver(deps: {
  getModes(): DictationMode[]
  getRules(): PerAppRule[]
  getDefaultModeId(): string
}): PerAppModeResolver {
  // Internal mutable refs, seeded from deps and overridable via setters.
  let modes: DictationMode[] = safeArray(deps.getModes())
  let rules: PerAppRule[] = safeArray(deps.getRules())
  let defaultModeId: string = deps.getDefaultModeId()

  function synthesizedDefault(): DictationMode {
    const id = defaultModeId || 'general'
    const model: WhisperModelId = 'base.en'
    return {
      id,
      name: 'General',
      model,
      language: 'en',
      insertStrategy: 'paste'
    }
  }

  function findMode(id: string): DictationMode {
    const found = modes.find((m) => m.id === id)
    return found ?? synthesizedDefault()
  }

  return {
    async resolve(): Promise<DictationMode> {
      let app: FrontmostApp = { name: '' }
      try {
        app = await readFrontmostApp()
      } catch (err) {
        console.error('[per-app-mode-resolver] getFrontmostApp failed:', err)
        app = { name: '' }
      }

      let modeId = defaultModeId
      try {
        const match = rules.find((r) => ruleMatches(r, app))
        if (match) modeId = match.modeId
      } catch (err) {
        console.error('[per-app-mode-resolver] rule matching failed:', err)
      }

      return findMode(modeId)
    },

    async getFrontmostApp(): Promise<FrontmostApp> {
      try {
        return await readFrontmostApp()
      } catch (err) {
        console.error('[per-app-mode-resolver] getFrontmostApp failed:', err)
        return { name: '' }
      }
    },

    setRules(next: PerAppRule[]): void {
      rules = safeArray(next)
    },

    setModes(next: DictationMode[]): void {
      modes = safeArray(next)
    },

    setDefaultModeId(id: string): void {
      defaultModeId = id
    }
  }
}

function safeArray<T>(value: T[] | null | undefined): T[] {
  return Array.isArray(value) ? value : []
}
