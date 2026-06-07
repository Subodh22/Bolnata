/**
 * BOL — transcription-service.ts (Agent C)
 *
 * Wraps `@fugood/whisper.node` to load a ggml Whisper model on the GPU (Metal
 * on Apple Silicon) and transcribe 16 kHz mono 16-bit WAV buffers.
 *
 * Runs in the main process. The native module is lazily `require`d inside a
 * try/catch so a missing / unbuildable binary degrades gracefully: `transcribe`
 * rejects with a clear message instead of crashing the process.
 *
 * Verified API (@fugood/whisper.node v1.0.x, lib/binding.ts):
 *   - initWhisper({ filePath, useGpu }): Promise<WhisperContext>
 *   - context.transcribeFile(path, { language, temperature, prompt })
 *       -> { stop(): Promise<void>; promise: Promise<TranscribeResult> }
 *   - TranscribeResult = { language?, result: string,
 *                          segments: { text, t0, t1 }[], isAborted }
 *       (t0/t1 are already in **milliseconds** — the native layer multiplies
 *        whisper.cpp's centiseconds by 10)
 *   - context.release(): Promise<void>
 */

import { writeFile, unlink } from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import { randomUUID } from 'node:crypto'

import type {
  TranscriptionService,
  TranscribeOptions,
  TranscriptionResult,
  TranscriptSegment,
  WhisperModelId
} from '@shared/types'

/* ------------------------------------------------------------------ *\
   Minimal structural types for the lazily-loaded native module. These
   mirror @fugood/whisper.node's exported types without importing it (so the
   file typechecks even before the dependency is installed).
\* ------------------------------------------------------------------ */

interface NativeTranscribeOptions {
  language?: string
  temperature?: number
  prompt?: string
  translate?: boolean
}

interface NativeSegment {
  text: string
  t0: number
  t1: number
}

interface NativeTranscribeResult {
  language?: string
  result: string
  segments?: NativeSegment[]
  isAborted?: boolean
}

interface NativeTranscribeHandle {
  stop: () => Promise<void>
  promise: Promise<NativeTranscribeResult>
}

interface NativeWhisperContext {
  transcribeFile(filePath: string, options?: NativeTranscribeOptions): NativeTranscribeHandle
  transcribeData?(audioData: ArrayBuffer, options?: NativeTranscribeOptions): NativeTranscribeHandle
  release(): Promise<void>
}

interface NativeContextOptions {
  filePath: string
  useGpu?: boolean
}

interface WhisperModule {
  initWhisper(options: NativeContextOptions): Promise<NativeWhisperContext>
}

/** Lazily resolve the `initWhisper` factory. Throws a clear error on failure. */
function loadWhisperModule(): WhisperModule {
  let mod: unknown
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    mod = require('@fugood/whisper.node')
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    throw new Error(
      `Whisper engine unavailable: failed to load @fugood/whisper.node (${detail}). ` +
        'Ensure the native module is installed and rebuilt for this platform.'
    )
  }

  const candidate = mod as { initWhisper?: unknown; default?: { initWhisper?: unknown } }
  const init =
    typeof candidate.initWhisper === 'function'
      ? candidate.initWhisper
      : typeof candidate.default?.initWhisper === 'function'
        ? candidate.default.initWhisper
        : null

  if (!init) {
    throw new Error(
      'Whisper engine unavailable: @fugood/whisper.node did not export initWhisper().'
    )
  }

  return { initWhisper: init as WhisperModule['initWhisper'] }
}

export function createTranscriptionService(deps: {
  getModelPath(id: WhisperModelId): string | null
  getKeepWarmMs?(): number
}): TranscriptionService {
  /** Currently loaded context + the id it was loaded from (null = none). */
  let context: NativeWhisperContext | null = null
  let loadedId: WhisperModelId | null = null
  /** In-flight load promise, to dedupe concurrent loadModel() calls. */
  let loading: Promise<void> | null = null
  /** Pending keep-warm release timer. */
  let warmTimer: ReturnType<typeof setTimeout> | null = null
  /** True while a transcription is running (defer release until it finishes). */
  let transcribing = false

  function clearWarmTimer(): void {
    if (warmTimer) {
      clearTimeout(warmTimer)
      warmTimer = null
    }
  }

  async function release(): Promise<void> {
    clearWarmTimer()
    const ctx = context
    context = null
    loadedId = null
    if (!ctx) return
    try {
      await ctx.release()
    } catch (err) {
      console.error('[transcription-service] release() failed:', err)
    }
  }

  /** After a transcription, free the model per the keep-warm policy. */
  function scheduleKeepWarm(): void {
    clearWarmTimer()
    const ms = (() => {
      try {
        return deps.getKeepWarmMs ? deps.getKeepWarmMs() : 60_000
      } catch {
        return 60_000
      }
    })()

    if (ms <= 0) {
      // Release immediately (but never interrupt an active transcription).
      if (!transcribing) void release()
      return
    }
    warmTimer = setTimeout(() => {
      warmTimer = null
      if (!transcribing) void release()
    }, ms)
    // Don't keep the event loop alive solely for the warm timer.
    if (typeof warmTimer === 'object' && warmTimer && 'unref' in warmTimer) {
      ;(warmTimer as { unref: () => void }).unref()
    }
  }

  async function loadModel(model: WhisperModelId): Promise<void> {
    // Already loaded the right model — just cancel any pending release.
    if (context && loadedId === model) {
      clearWarmTimer()
      return
    }
    // A different model is loading — wait for it, then re-evaluate.
    if (loading) {
      await loading
      if (context && loadedId === model) {
        clearWarmTimer()
        return
      }
    }

    const modelPath = deps.getModelPath(model)
    if (modelPath == null) {
      throw new Error(`Model not installed: ${model}`)
    }

    // Release a previously-loaded (different) model first.
    if (context) await release()

    const doLoad = (async () => {
      const { initWhisper } = loadWhisperModule()
      let ctx: NativeWhisperContext
      try {
        ctx = await initWhisper({ filePath: modelPath, useGpu: true })
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err)
        throw new Error(`Failed to load Whisper model "${model}": ${detail}`)
      }
      context = ctx
      loadedId = model
    })()

    loading = doLoad.then(
      () => {
        loading = null
      },
      (err) => {
        loading = null
        throw err
      }
    )

    await loading
  }

  function isModelLoaded(model: WhisperModelId): boolean {
    return context != null && loadedId === model
  }

  /** Materialize the WAV ArrayBuffer to a temp `.wav` file and return its path. */
  async function writeTempWav(wav: ArrayBuffer): Promise<string> {
    const tmpPath = path.join(os.tmpdir(), `echotype-${randomUUID()}.wav`)
    await writeFile(tmpPath, Buffer.from(wav))
    return tmpPath
  }

  function toSegments(native: NativeSegment[] | undefined): TranscriptSegment[] | undefined {
    if (!native || native.length === 0) return undefined
    // t0/t1 are already milliseconds (native layer multiplies cs by 10).
    return native.map((s) => ({ t0: s.t0, t1: s.t1, text: s.text }))
  }

  async function transcribe(
    wav: ArrayBuffer,
    opts: TranscribeOptions
  ): Promise<TranscriptionResult> {
    // A header-only WAV (<= 44 bytes, no audio frames) makes whisper.cpp fail
    // with "failed to read the frames of the audio data". Treat it as silence.
    if (!wav || wav.byteLength <= 44) {
      return { text: '', durationMs: 0 }
    }

    // Ensure the requested model is loaded (this may throw a clear error if the
    // model isn't installed or the native module can't load).
    await loadModel(opts.model)
    const ctx = context
    if (!ctx) {
      throw new Error('Whisper context is not available after loadModel().')
    }

    const started = Date.now()
    let tmpPath: string | null = null
    transcribing = true
    try {
      tmpPath = await writeTempWav(wav)

      const nativeOpts: NativeTranscribeOptions = {
        language: opts.language,
        temperature: opts.temperature ?? 0
      }
      if (opts.prompt && opts.prompt.trim().length > 0) {
        nativeOpts.prompt = opts.prompt
      }

      let nativeResult: NativeTranscribeResult
      try {
        const handle = ctx.transcribeFile(tmpPath, nativeOpts)
        nativeResult = await handle.promise
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err)
        throw new Error(`Transcription failed: ${detail}`)
      }

      const text = (nativeResult.result ?? '').trim()
      const segments = toSegments(nativeResult.segments)
      const durationMs = Date.now() - started

      return segments ? { text, segments, durationMs } : { text, durationMs }
    } finally {
      transcribing = false
      // Best-effort temp cleanup.
      if (tmpPath) {
        try {
          await unlink(tmpPath)
        } catch {
          /* ignore */
        }
      }
      // Apply keep-warm release policy after each transcription.
      scheduleKeepWarm()
    }
  }

  return {
    loadModel,
    isModelLoaded,
    transcribe,
    release
  }
}
