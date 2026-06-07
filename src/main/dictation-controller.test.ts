import { describe, expect, it } from 'vitest'

import { pickInsertStrategy } from './dictation-controller'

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
