import { describe, expect, it } from 'vitest'

import { pickInsertStrategy, wavRms } from './dictation-controller'

const CLAUDE = 'https://claude.ai/chat/abc-123'
const GMAIL = 'https://mail.google.com/mail/u/0/#inbox'

describe('pickInsertStrategy', () => {
  it('types into claude.ai (paste is dropped there) by default', () => {
    expect(pickInsertStrategy('paste', CLAUDE, ['claude.ai'])).toBe('type')
  })

  it('keeps pasting in other web apps', () => {
    expect(pickInsertStrategy('paste', GMAIL, ['claude.ai'])).toBe('paste')
  })

  it('keeps pasting for native targets with no URL', () => {
    expect(pickInsertStrategy('paste', undefined, ['claude.ai'])).toBe('paste')
  })

  it('leaves an already-typing mode untouched', () => {
    expect(pickInsertStrategy('type', GMAIL, ['claude.ai'])).toBe('type')
  })

  it('matches case-insensitively', () => {
    expect(pickInsertStrategy('paste', 'https://CLAUDE.AI/new', ['claude.ai'])).toBe('type')
  })

  it('falls back to the default pattern list when undefined', () => {
    expect(pickInsertStrategy('paste', CLAUDE, undefined)).toBe('type')
  })

  it('respects an empty list as "disable the override"', () => {
    expect(pickInsertStrategy('paste', CLAUDE, [])).toBe('paste')
  })

  it('honours additional user-supplied patterns', () => {
    expect(pickInsertStrategy('paste', 'https://app.example.com', ['example.com'])).toBe('type')
  })
})

/** Build a minimal 16-bit PCM mono WAV buffer filled with a constant sample value. */
function makeWav(sampleValue: number, sampleCount: number): ArrayBuffer {
  const buf = new ArrayBuffer(44 + sampleCount * 2)
  const view = new DataView(buf)
  for (let i = 0; i < sampleCount; i++) {
    view.setInt16(44 + i * 2, sampleValue, true)
  }
  return buf
}

describe('wavRms', () => {
  it('returns 0 for a header-only WAV', () => {
    expect(wavRms(new ArrayBuffer(44))).toBe(0)
  })

  it('returns 0 for all-zero (digital silence) samples', () => {
    expect(wavRms(makeWav(0, 1000))).toBe(0)
  })

  it('returns ~1 for full-scale samples', () => {
    const rms = wavRms(makeWav(32767, 1000))
    expect(rms).toBeGreaterThan(0.99)
    expect(rms).toBeLessThanOrEqual(1)
  })

  it('returns a low value for near-silent samples', () => {
    // Sample value of 10 out of 32768 => ~0.0003 RMS, well below threshold
    const rms = wavRms(makeWav(10, 1000))
    expect(rms).toBeLessThan(0.0015)
  })

  it('returns a measurable value for moderate samples', () => {
    // Sample value of 3000 => ~0.09 RMS, clearly above threshold
    const rms = wavRms(makeWav(3000, 1000))
    expect(rms).toBeGreaterThan(0.05)
  })
})
