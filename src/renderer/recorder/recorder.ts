/**
 * BOL — recorder.ts (Agent B, hidden recorder window renderer entry).
 *
 * Runs in a hidden Chromium window. Owns the actual microphone capture:
 *  - getUserMedia(mono) -> AudioContext -> MediaStreamSource -> AudioWorkletNode
 *  - collects Float32 frames from the 'pcm-worklet' processor
 *  - emits RMS level periodically (window.recorder.sendLevel)
 *  - on stop: concatenates frames, downsamples ctx.sampleRate -> 16000 mono
 *    (anti-aliased via libsamplerate-js when available, else linear interp),
 *    encodes a 16-bit PCM mono WAV (44-byte header) and returns it.
 *
 * No Node / electron imports here — only DOM/Web APIs and the window.recorder
 * bridge (RecorderBridge). No exports: this is an entry script.
 */

import type { AudioCaptureOptions } from '@shared/types'
// Worklet source as a raw string (Vite `?raw`); loaded via a Blob URL below to
// sidestep Vite's `.ts`-as-data-URL inlining pitfall for AudioWorklet modules.
import pcmWorkletSource from './pcm-worklet.js?raw'

const TARGET_SAMPLE_RATE = 16000
/** How often (ms) to emit an RMS level update to the HUD while listening. */
const LEVEL_EMIT_INTERVAL_MS = 80

/** Mutable capture session state. Reset between recordings. */
interface CaptureSession {
  stream: MediaStream
  audioContext: AudioContext
  source: MediaStreamAudioSourceNode
  workletNode: AudioWorkletNode
  frames: Float32Array[]
  inputSampleRate: number
  /** Wall-clock start used as a fallback duration measure. */
  startedAt: number
  /** Total samples captured (for accurate duration at the input rate). */
  totalSamples: number
  /** Accumulator for periodic RMS emission. */
  lastLevelEmit: number
}

let session: CaptureSession | null = null
let cancelled = false

/* ------------------------------------------------------------------ *\
   WAV encode + downsample helpers
\* ------------------------------------------------------------------ */

/** Concatenate an array of Float32Array frames into a single Float32Array. */
function concatFrames(frames: Float32Array[]): Float32Array {
  let total = 0
  for (const f of frames) total += f.length
  const out = new Float32Array(total)
  let offset = 0
  for (const f of frames) {
    out.set(f, offset)
    offset += f.length
  }
  return out
}

/**
 * Plain linear-interpolation resampler (fallback). Adequate but not
 * anti-aliased; we prefer libsamplerate-js when it loads.
 */
function resampleLinear(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate || input.length === 0) {
    return input
  }
  const ratio = fromRate / toRate
  const outLength = Math.max(1, Math.round(input.length / ratio))
  const out = new Float32Array(outLength)
  for (let i = 0; i < outLength; i++) {
    const srcPos = i * ratio
    const i0 = Math.floor(srcPos)
    const i1 = Math.min(i0 + 1, input.length - 1)
    const frac = srcPos - i0
    out[i] = input[i0] * (1 - frac) + input[i1] * frac
  }
  return out
}

/**
 * Anti-aliased resample via libsamplerate-js if available, else linear interp.
 * Always returns mono Float32 at `toRate`.
 */
async function resample(
  input: Float32Array,
  fromRate: number,
  toRate: number
): Promise<Float32Array> {
  if (fromRate === toRate || input.length === 0) {
    return input
  }
  try {
    // Lazy dynamic import so a missing/broken WASM build degrades gracefully.
    const lib = (await import('@alexanderolsen/libsamplerate-js')) as {
      create: (
        channels: number,
        inputRate: number,
        outputRate: number,
        options?: { converterType?: number }
      ) => Promise<{ full(data: Float32Array): Float32Array; destroy(): void }>
      ConverterType: { SRC_SINC_BEST_QUALITY: number; SRC_SINC_MEDIUM_QUALITY: number }
    }
    const converterType =
      lib.ConverterType?.SRC_SINC_MEDIUM_QUALITY ?? lib.ConverterType?.SRC_SINC_BEST_QUALITY ?? 1
    const src = await lib.create(1, fromRate, toRate, { converterType })
    try {
      const out = src.full(input)
      // Defensive copy: detach from any internal WASM-backed view.
      return out instanceof Float32Array ? Float32Array.from(out) : resampleLinear(input, fromRate, toRate)
    } finally {
      try {
        src.destroy()
      } catch {
        /* ignore destroy errors */
      }
    }
  } catch (err) {
    console.warn('[recorder] libsamplerate-js unavailable, using linear resample:', err)
    return resampleLinear(input, fromRate, toRate)
  }
}

/** Clamp a float sample to [-1, 1] and convert to a signed 16-bit int. */
function floatToInt16(sample: number): number {
  const s = sample < -1 ? -1 : sample > 1 ? 1 : sample
  return s < 0 ? s * 0x8000 : s * 0x7fff
}

/**
 * Encode mono Float32 PCM at `sampleRate` into a 16-bit PCM WAV ArrayBuffer
 * with a standard 44-byte RIFF/WAVE header.
 */
function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const numChannels = 1
  const bitsPerSample = 16
  const bytesPerSample = bitsPerSample / 8
  const blockAlign = numChannels * bytesPerSample
  const byteRate = sampleRate * blockAlign
  const dataSize = samples.length * bytesPerSample
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)

  const writeString = (offset: number, str: string): void => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i))
    }
  }

  // RIFF chunk descriptor
  writeString(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true) // ChunkSize
  writeString(8, 'WAVE')
  // fmt sub-chunk
  writeString(12, 'fmt ')
  view.setUint32(16, 16, true) // Subchunk1Size (16 for PCM)
  view.setUint16(20, 1, true) // AudioFormat (1 = PCM)
  view.setUint16(22, numChannels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, byteRate, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, bitsPerSample, true)
  // data sub-chunk
  writeString(36, 'data')
  view.setUint32(40, dataSize, true)

  // PCM samples
  let offset = 44
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(offset, floatToInt16(samples[i]), true)
    offset += 2
  }

  return buffer
}

/** Compute the root-mean-square amplitude (0..1) of a frame. */
function computeRms(frame: Float32Array): number {
  if (frame.length === 0) return 0
  let sum = 0
  for (let i = 0; i < frame.length; i++) {
    const s = frame[i]
    sum += s * s
  }
  return Math.sqrt(sum / frame.length)
}

/* ------------------------------------------------------------------ *\
   Capture lifecycle
\* ------------------------------------------------------------------ */

function teardownSession(s: CaptureSession): void {
  try {
    s.workletNode.port.onmessage = null
    s.workletNode.disconnect()
  } catch {
    /* ignore */
  }
  try {
    s.source.disconnect()
  } catch {
    /* ignore */
  }
  for (const track of s.stream.getTracks()) {
    try {
      track.stop()
    } catch {
      /* ignore */
    }
  }
  // Closing the context releases the audio HW; ignore failures.
  void s.audioContext.close().catch(() => {
    /* ignore */
  })
}

async function startCapture(opts: AudioCaptureOptions): Promise<void> {
  // If somehow already capturing, tear the old one down first.
  if (session) {
    teardownSession(session)
    session = null
  }
  cancelled = false

  let stream: MediaStream
  try {
    const audioConstraints: MediaTrackConstraints = {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: false
    }
    if (opts?.deviceId) {
      audioConstraints.deviceId = { exact: opts.deviceId }
    }
    stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints })
  } catch (err) {
    const message =
      err instanceof Error ? `Microphone access failed: ${err.message}` : 'Microphone access failed'
    window.recorder.sendError(message)
    return
  }

  let audioContext: AudioContext
  try {
    audioContext = new AudioContext()
    // Resume in case the context starts suspended (autoplay policy).
    if (audioContext.state === 'suspended') {
      await audioContext.resume().catch(() => {
        /* best effort */
      })
    }

    // Load the worklet from a Blob URL built from its raw JS source. Reliable in
    // dev, production build, and packaged file:// alike.
    const workletBlob = new Blob([pcmWorkletSource], { type: 'text/javascript' })
    const workletUrl = URL.createObjectURL(workletBlob)
    try {
      await audioContext.audioWorklet.addModule(workletUrl)
    } finally {
      URL.revokeObjectURL(workletUrl)
    }

    const source = audioContext.createMediaStreamSource(stream)
    const workletNode = new AudioWorkletNode(audioContext, 'pcm-worklet', {
      numberOfInputs: 1,
      numberOfOutputs: 0,
      channelCount: 1,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers'
    })

    const newSession: CaptureSession = {
      stream,
      audioContext,
      source,
      workletNode,
      frames: [],
      inputSampleRate: audioContext.sampleRate, // ALWAYS use the real rate.
      startedAt: performance.now(),
      totalSamples: 0,
      lastLevelEmit: 0
    }

    workletNode.port.onmessage = (event: MessageEvent): void => {
      if (cancelled || session !== newSession) return
      const data = event.data
      if (!(data instanceof Float32Array) || data.length === 0) return
      newSession.frames.push(data)
      newSession.totalSamples += data.length

      // Periodic RMS level emission (throttled).
      const now = performance.now()
      if (now - newSession.lastLevelEmit >= LEVEL_EMIT_INTERVAL_MS) {
        newSession.lastLevelEmit = now
        try {
          window.recorder.sendLevel(computeRms(data))
        } catch {
          /* ignore bridge errors */
        }
      }
    }

    workletNode.onprocessorerror = (e) => {
      console.error('PCM worklet error:', e)
    }

    // Connect mic -> worklet ONLY (no destination, so we never echo to speakers).
    source.connect(workletNode)

    session = newSession
  } catch (err) {
    // Clean up whatever we opened so the mic indicator turns off.
    for (const track of stream.getTracks()) {
      try {
        track.stop()
      } catch {
        /* ignore */
      }
    }
    const message =
      err instanceof Error ? `Audio setup failed: ${err.message}` : 'Audio setup failed'
    window.recorder.sendError(message)
  }
}

async function stopCapture(): Promise<void> {
  const s = session
  session = null
  if (!s) {
    // Nothing was recording; return an empty WAV so callers don't hang.
    const empty = encodeWav(new Float32Array(0), TARGET_SAMPLE_RATE)
    window.recorder.sendWav({ wav: empty, durationMs: 0, sampleRate: TARGET_SAMPLE_RATE })
    return
  }

  // Detach the message handler before teardown so no late frames slip in.
  s.workletNode.port.onmessage = null

  const inputRate = s.inputSampleRate
  const merged = concatFrames(s.frames)
  // Duration computed from captured samples at the *input* rate (accurate).
  const durationMs =
    inputRate > 0 ? Math.round((s.totalSamples / inputRate) * 1000) : Math.round(performance.now() - s.startedAt)

  teardownSession(s)

  try {
    const downsampled = await resample(merged, inputRate, TARGET_SAMPLE_RATE)
    const wav = encodeWav(downsampled, TARGET_SAMPLE_RATE)
    window.recorder.sendWav({ wav, durationMs, sampleRate: TARGET_SAMPLE_RATE })
  } catch (err) {
    const message =
      err instanceof Error ? `WAV encode failed: ${err.message}` : 'WAV encode failed'
    window.recorder.sendError(message)
  }
}

function cancelCapture(): void {
  cancelled = true
  const s = session
  session = null
  if (s) {
    s.workletNode.port.onmessage = null
    teardownSession(s)
  }
  // Discard everything; no WAV is sent for a cancel.
}

/* ------------------------------------------------------------------ *\
   Bridge wiring
\* ------------------------------------------------------------------ */

function init(): void {
  if (typeof window === 'undefined' || !window.recorder) {
    console.error('[recorder] window.recorder bridge is not available')
    return
  }

  window.recorder.onStart((opts: AudioCaptureOptions) => {
    void startCapture(opts)
  })

  window.recorder.onStop(() => {
    void stopCapture()
  })

  window.recorder.onCancel(() => {
    cancelCapture()
  })

  // Signal that the recorder window is initialized and ready to capture.
  try {
    window.recorder.sendReady()
  } catch (err) {
    console.error('[recorder] failed to send ready:', err)
  }
}

init()
