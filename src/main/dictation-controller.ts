import type {
  HotkeyManager,
  AudioRecorder,
  TranscriptionService,
  TextInjector,
  HistoryStore,
  DictionaryStore,
  PerAppModeResolver,
  SettingsStore,
  TrayController,
  RecorderState,
  HudState,
  HistoryEntry,
  DictationMode,
  FrontmostApp,
  InsertStrategy
} from '@shared/types'
import { WHISPER_SAMPLE_RATE, DEFAULT_TYPE_URL_PATTERNS } from '@shared/constants'

export interface DictationControllerDeps {
  hotkey: HotkeyManager
  recorder: AudioRecorder
  transcription: TranscriptionService
  injector: TextInjector
  history: HistoryStore
  dictionary: DictionaryStore
  resolver: PerAppModeResolver
  settings: SettingsStore
  tray: TrayController
  onHud(state: HudState): void
  onState(state: RecorderState): void
  onTranscript(entry: HistoryEntry): void
}

export interface DictationController {
  start(): Promise<void>
  stop(): Promise<void>
  cancel(): void
  toggle(): Promise<void>
  setPaused(paused: boolean): void
  isRecording(): boolean
  dispose(): void
}

const clamp01 = (n: number): number => (n < 0 ? 0 : n > 1 ? 1 : n)

/**
 * Minimum RMS threshold for 16-bit PCM audio. Audio below this level is
 * treated as silence and skipped to avoid sending blank captures to Whisper
 * (which tends to hallucinate on silent input). The value ~0.0015 of full
 * scale corresponds to roughly -56 dBFS — well below any speech but above
 * the digital noise floor.
 */
const SILENCE_RMS_THRESHOLD = 0.0015

/**
 * Compute the RMS (root mean square) of a 16-bit PCM WAV buffer. The first
 * 44 bytes are the standard WAV header; samples start at byte 44 and are
 * little-endian signed 16-bit integers. Returns a value in [0, 1] where 1
 * represents the maximum amplitude of a 16-bit signal.
 */
export function wavRms(wav: ArrayBuffer): number {
  const WAV_HEADER = 44
  const sampleBytes = wav.byteLength - WAV_HEADER
  if (sampleBytes <= 0) return 0
  const view = new DataView(wav)
  const sampleCount = Math.floor(sampleBytes / 2)
  let sumSq = 0
  for (let i = 0; i < sampleCount; i++) {
    const sample = view.getInt16(WAV_HEADER + i * 2, true) // little-endian
    const norm = sample / 32768
    sumSq += norm * norm
  }
  return Math.sqrt(sumSq / sampleCount)
}

/**
 * Choose the text-insertion strategy. Some web editors (notably claude.ai's
 * ProseMirror composer) silently drop a synthetic clipboard paste but accept
 * synthesized keystrokes, so when the frontmost browser's URL matches a
 * configured pattern we type instead of paste. A mode that already types, or a
 * non-browser target (no URL), is left unchanged.
 */
export function pickInsertStrategy(
  base: InsertStrategy,
  url: string | undefined,
  patterns: string[] | undefined
): InsertStrategy {
  if (base === 'type' || !url) return base
  const list = patterns ?? DEFAULT_TYPE_URL_PATTERNS
  const u = url.toLowerCase()
  return list.some((p) => p && u.includes(p.toLowerCase())) ? 'type' : base
}

export function createDictationController(deps: DictationControllerDeps): DictationController {
  const {
    hotkey,
    recorder,
    transcription,
    injector,
    history,
    dictionary,
    resolver,
    settings,
    tray,
    onHud,
    onState,
    onTranscript
  } = deps

  let recording = false
  let paused = false
  let busy = false // transcribing/injecting
  let currentMode: DictationMode | null = null
  let state: RecorderState = 'idle'

  function setState(next: RecorderState, message?: string, text?: string): void {
    state = next
    tray.setState(next)
    onState(next)
    onHud({ state: next, message, text })
  }

  // Forward live input level to the HUD while listening.
  const offLevel = recorder.onLevel((rms) => {
    if (state === 'listening') onHud({ state: 'listening', level: clamp01(rms) })
  })
  const offRecErr = recorder.onError((message) => {
    if (recording || state === 'listening') {
      recording = false
      setState('error', message)
      resetSoon()
    }
  })

  let resetTimer: ReturnType<typeof setTimeout> | null = null
  function resetSoon(ms = 2500): void {
    if (resetTimer) clearTimeout(resetTimer)
    resetTimer = setTimeout(() => setState('idle'), ms)
  }

  function fallbackMode(): DictationMode {
    const s = settings.get()
    return {
      id: s.general.defaultMode,
      name: 'General',
      model: s.models.defaultModel,
      language: s.general.defaultLanguage,
      insertStrategy: s.insert.strategy
    }
  }

  // Tracks the in-flight per-app mode resolution kicked off by start(); stop()
  // awaits it before transcribing.
  let modeReady: Promise<void> = Promise.resolve()

  async function start(): Promise<void> {
    if (paused || recording || busy) return
    recording = true
    currentMode = null

    // Show the HUD and start capturing IMMEDIATELY. Resolving the per-app mode
    // shells out to osascript (frontmost app, plus the active tab URL for
    // browsers) which can take a second or more — doing it inline used to delay
    // both the HUD and the microphone. The resolved mode is only needed at
    // transcription time (on release), so resolve it in the background instead.
    setState('listening')
    try {
      await recorder.start({ sampleRate: WHISPER_SAMPLE_RATE })
    } catch (err) {
      recording = false
      setState('error', `Mic error: ${String(err)}`)
      resetSoon()
      return
    }

    // Resolve the active mode while the user speaks, then warm its model so
    // transcription on release is fast. Warm the default model immediately as a
    // best guess (no-op if it turns out to be the resolved one).
    void transcription.loadModel(fallbackMode().model).catch(() => undefined)
    modeReady = (async () => {
      try {
        currentMode = await resolver.resolve()
        // Cache the frontmost app so stop() doesn't need to shell out again.
        try {
          currentFrontApp = await resolver.getFrontmostApp()
        } catch {
          currentFrontApp = null
        }
      } catch {
        currentMode = fallbackMode()
      }
      void transcription.loadModel(currentMode.model).catch(() => undefined)
    })()
  }

  let currentFrontApp: FrontmostApp | null = null

  async function stop(): Promise<void> {
    if (!recording) return
    if (busy) {
      console.warn('[dictation-controller] stop() called while busy — ignoring')
      return
    }
    recording = false

    // The mode is resolved in the background during start(); make sure that has
    // settled before we pick which model/language/strategy to transcribe with.
    try {
      await modeReady
    } catch {
      /* ignore — fall back below */
    }
    const mode = currentMode ?? fallbackMode()

    let audio
    try {
      audio = await recorder.stop()
    } catch (err) {
      setState('error', `Capture failed: ${String(err)}`)
      resetSoon()
      return
    }

    // Ignore empty or silent captures. A header-only WAV (<= 44 bytes) makes
    // whisper.cpp error, and a near-silent buffer causes Whisper to hallucinate
    // or return junk. In both cases, return to idle silently.
    if (!audio || audio.wav.byteLength <= 44 || wavRms(audio.wav) < SILENCE_RMS_THRESHOLD) {
      setState('idle')
      return
    }

    busy = true
    setState('transcribing')
    try {
      if (!transcription.isModelLoaded(mode.model)) {
        await transcription.loadModel(mode.model)
      }
      const prompt = dictionary.boostPrompt() || undefined
      const result = await transcription.transcribe(audio.wav, {
        language: mode.language,
        model: mode.model,
        prompt
      })

      let text = (result.text ?? '').trim()
      text = dictionary.applyReplacements(text)
      text = dictionary.snippets.expand(text)
      text = text.trim()

      if (!text) {
        setState('idle')
        return
      }

      onHud({ state: 'transcribing', text })

      const s = settings.get()
      const front: FrontmostApp = currentFrontApp ?? { name: '' }

      if (s.history.enabled && !s.history.excludedApps.includes(front.name)) {
        const wordCount = text.split(/\s+/).filter(Boolean).length
        const entry = history.append({
          ts: Date.now(),
          app: front.name || null,
          mode: mode.name,
          language: mode.language,
          text,
          durationMs: audio.durationMs,
          wordCount
        })
        onTranscript(entry)
      }

      const strategy = pickInsertStrategy(mode.insertStrategy, front.url, s.insert.typeUrlPatterns)
      await injector.insert(text, strategy, {
        restoreDelayMs: s.insert.restoreDelayMs
      })

      setState('idle')
    } catch (err) {
      setState('error', String(err instanceof Error ? err.message : err))
      resetSoon()
    } finally {
      busy = false
      currentFrontApp = null
    }
  }

  function cancel(): void {
    if (!recording) return
    recording = false
    currentFrontApp = null
    recorder.cancel()
    setState('idle')
  }

  async function toggle(): Promise<void> {
    if (recording) await stop()
    else await start()
  }

  function setPaused(next: boolean): void {
    paused = next
    if (next && recording) cancel()
    if (next) hotkey.pause()
    else hotkey.resume()
    tray.setPaused(next)
    setState(next ? 'paused' : 'idle')
  }

  // Wire hotkey events to the loop.
  const offStart = hotkey.on('ptt:start', () => void start())
  const offStop = hotkey.on('ptt:stop', () => void stop())
  const offCancel = hotkey.on('cancel', () => cancel())

  return {
    start,
    stop,
    cancel,
    toggle,
    setPaused,
    isRecording: () => recording,
    dispose() {
      offLevel()
      offRecErr()
      offStart()
      offStop()
      offCancel()
      if (resetTimer) clearTimeout(resetTimer)
    }
  }
}
