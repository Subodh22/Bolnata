/**
 * BOL — dictionary & snippets store (main process).
 *
 * Persists custom-vocabulary entries and text snippets via electron-store under
 * the `dictionary` and `snippets` keys. Provides:
 *  - post-transcription whole-word replacements (misspelling -> term)
 *  - a Whisper "initial prompt" built from boosted terms
 *  - whole-phrase snippet expansion (trigger -> expansion)
 *
 * NOTE: electron-store v10 is ESM-only; default-export interop is handled by
 * `import Store from 'electron-store'`, per the contract.
 */

import { randomUUID } from 'node:crypto'

import Store from 'electron-store'

import type {
  DictionaryEntry,
  DictionaryStore,
  Snippet,
  SnippetStore
} from '@shared/types'

const DICT_KEY = 'dictionary'
const SNIPPET_KEY = 'snippets'

interface DictionarySchema {
  dictionary: DictionaryEntry[]
  snippets: Snippet[]
}

/** Escape a string for safe literal use inside a RegExp. */
function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Build a whole-word, case-insensitive replacement regex for `word`. Uses
 * lookaround boundaries (rather than `\b`) so multi-word and unicode-ish phrases
 * still match at word edges, and so trailing/leading non-word chars are honored.
 */
function wholeWordRegex(word: string): RegExp {
  const escaped = escapeRegExp(word)
  // (?<![\p... ]) style boundaries kept simple/portable: not preceded/followed
  // by a word character. This treats the phrase as a contiguous token.
  return new RegExp(`(?<![A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])`, 'gi')
}

export function createDictionaryStore(): DictionaryStore {
  const store = new Store<DictionarySchema>({
    name: 'dictionary',
    defaults: { dictionary: [], snippets: [] }
  })

  function readEntries(): DictionaryEntry[] {
    const raw = store.get(DICT_KEY)
    return Array.isArray(raw) ? raw : []
  }

  function writeEntries(entries: DictionaryEntry[]): void {
    store.set(DICT_KEY, entries)
  }

  function readSnippets(): Snippet[] {
    const raw = store.get(SNIPPET_KEY)
    return Array.isArray(raw) ? raw : []
  }

  function writeSnippets(snippets: Snippet[]): void {
    store.set(SNIPPET_KEY, snippets)
  }

  /* ---------------- dictionary entries ---------------- */

  function list(): DictionaryEntry[] {
    return readEntries()
  }

  function add(e: Omit<DictionaryEntry, 'id'>): DictionaryEntry {
    const entry: DictionaryEntry = { ...e, id: randomUUID() }
    const entries = readEntries()
    entries.push(entry)
    writeEntries(entries)
    return entry
  }

  function update(id: string, patch: Partial<DictionaryEntry>): void {
    const entries = readEntries()
    const idx = entries.findIndex((e) => e.id === id)
    if (idx === -1) return
    // never let a patch overwrite the id
    const { id: _ignored, ...rest } = patch
    entries[idx] = { ...entries[idx], ...rest, id: entries[idx].id }
    writeEntries(entries)
  }

  function remove(id: string): void {
    const entries = readEntries()
    const next = entries.filter((e) => e.id !== id)
    if (next.length !== entries.length) writeEntries(next)
  }

  function applyReplacements(text: string): string {
    if (!text) return text
    let out = text
    const seen = new Set<string>()

    for (const entry of readEntries()) {
      const misspelling = entry.misspelling?.trim()
      if (!misspelling || !entry.term) continue
      // one rule per word: first match wins, skip duplicate misspellings
      const dedupeKey = misspelling.toLowerCase()
      if (seen.has(dedupeKey)) continue
      seen.add(dedupeKey)

      try {
        out = out.replace(wholeWordRegex(misspelling), entry.term)
      } catch (err) {
        console.error('[dictionary-store] replacement failed for', misspelling, err)
      }
    }

    return out
  }

  function boostPrompt(): string {
    return readEntries()
      .filter((e) => e.boosted && e.term && e.term.trim().length > 0)
      .map((e) => e.term.trim())
      .join(' ')
  }

  /* ---------------- snippets ---------------- */

  const snippets: SnippetStore = {
    list(): Snippet[] {
      return readSnippets()
    },

    upsert(s: Snippet): Snippet {
      const result: Snippet = {
        ...s,
        id: s.id && s.id.length > 0 ? s.id : randomUUID()
      }
      const all = readSnippets()
      const idx = all.findIndex((existing) => existing.id === result.id)
      if (idx === -1) {
        all.push(result)
      } else {
        all[idx] = result
      }
      writeSnippets(all)
      return result
    },

    delete(id: string): void {
      const all = readSnippets()
      const next = all.filter((s) => s.id !== id)
      if (next.length !== all.length) writeSnippets(next)
    },

    expand(text: string): string {
      if (!text) return text
      let out = text
      // Longer triggers first so a longer phrase wins over a shorter substring.
      const sorted = [...readSnippets()].sort(
        (a, b) => (b.trigger?.length ?? 0) - (a.trigger?.length ?? 0)
      )
      for (const snippet of sorted) {
        const trigger = snippet.trigger?.trim()
        if (!trigger) continue
        try {
          out = out.replace(wholeWordRegex(trigger), snippet.expansion ?? '')
        } catch (err) {
          console.error('[dictionary-store] snippet expand failed for', trigger, err)
        }
      }
      return out
    }
  }

  return {
    list,
    add,
    update,
    delete: remove,
    applyReplacements,
    boostPrompt,
    snippets
  }
}
