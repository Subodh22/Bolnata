import { describe, expect, it, vi } from 'vitest'

import { createTranscriptionService } from './transcription-service'

describe('transcription-service empty-audio guard', () => {
  it('returns empty text for a header-only WAV without loading the model', async () => {
    const getModelPath = vi.fn(() => '/does/not/matter.bin')
    const svc = createTranscriptionService({ getModelPath })

    // 44 bytes = a valid WAV header with zero audio frames. whisper.cpp would
    // error "failed to read the frames of the audio data"; we short-circuit.
    const result = await svc.transcribe(new ArrayBuffer(44), { model: 'base.en', language: 'en' })

    expect(result.text).toBe('')
    // The guard must run before any model resolution / native load.
    expect(getModelPath).not.toHaveBeenCalled()
  })

  it('also short-circuits a truly empty buffer', async () => {
    const getModelPath = vi.fn(() => '/does/not/matter.bin')
    const svc = createTranscriptionService({ getModelPath })

    const result = await svc.transcribe(new ArrayBuffer(0), { model: 'base.en', language: 'en' })

    expect(result.text).toBe('')
    expect(getModelPath).not.toHaveBeenCalled()
  })
})
