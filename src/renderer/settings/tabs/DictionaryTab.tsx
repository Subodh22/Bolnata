/**
 * BOL — Dictionary settings tab.
 *
 * Two CRUD lists:
 *   1. Dictionary entries — a correct `term`, an optional `misspelling` that
 *      gets whole-word replaced, and a `boosted` star that adds the term to the
 *      Whisper recognition prompt.
 *   2. Snippets — a spoken `trigger` phrase that expands to `expansion` text.
 *
 * Add forms live inline at the top of each list. Edits are applied per-field;
 * dictionary uses `update`, snippets use `upsert` (so ids are preserved).
 */

import React, { useEffect, useState } from 'react'

import type { DictionaryEntry, Snippet } from '@shared/types'
import { useSettingsStore } from '../store'
import { TabHeading, Section, inputClass } from './GeneralTab'

function newId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function DictionaryTab(): JSX.Element {
  return (
    <div className="space-y-8">
      <TabHeading
        title="Dictionary"
        subtitle="Teach BOL your vocabulary and text expansions."
      />

      <Section title="Vocabulary">
        <DictionaryEditor />
      </Section>

      <Section title="Snippets">
        <SnippetsEditor />
      </Section>
    </div>
  )
}

/* ------------------------- dictionary ------------------------------ */

function DictionaryEditor(): JSX.Element {
  const dictionary = useSettingsStore((s) => s.dictionary)
  const addEntry = useSettingsStore((s) => s.addDictionaryEntry)
  const updateEntry = useSettingsStore((s) => s.updateDictionaryEntry)
  const deleteEntry = useSettingsStore((s) => s.deleteDictionaryEntry)

  const [term, setTerm] = useState('')
  const [misspelling, setMisspelling] = useState('')
  const [boosted, setBoosted] = useState(true)

  function submit(): void {
    const t = term.trim()
    if (!t) return
    void addEntry({ term: t, misspelling: misspelling.trim() || undefined, boosted })
    setTerm('')
    setMisspelling('')
    setBoosted(true)
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-12 items-center gap-2 rounded-lg border border-dashed border-stone-300 p-2 dark:border-stone-700">
        <input
          type="text"
          className={`${inputClass} col-span-5`}
          placeholder="Term (e.g. BOL)"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
        />
        <input
          type="text"
          className={`${inputClass} col-span-4`}
          placeholder="Heard as (optional)"
          value={misspelling}
          onChange={(e) => setMisspelling(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
        />
        <button
          type="button"
          title={boosted ? 'Boosted (in recognition prompt)' : 'Not boosted'}
          onClick={() => setBoosted((b) => !b)}
          className="col-span-1 text-center text-lg"
        >
          {boosted ? '⭐' : '☆'}
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={!term.trim()}
          className="col-span-2 rounded-md bg-brand px-2 py-1.5 text-xs font-medium text-white disabled:opacity-40"
        >
          Add
        </button>
      </div>

      {dictionary.length === 0 ? (
        <p className="text-sm text-stone-500 dark:text-stone-400">No entries yet.</p>
      ) : (
        <div className="space-y-2">
          {dictionary.map((entry) => (
            <DictionaryRow
              key={entry.id}
              entry={entry}
              onUpdate={(patch) => void updateEntry(entry.id, patch)}
              onDelete={() => void deleteEntry(entry.id)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function DictionaryRow({
  entry,
  onUpdate,
  onDelete
}: {
  entry: DictionaryEntry
  onUpdate: (patch: Partial<DictionaryEntry>) => void
  onDelete: () => void
}): JSX.Element {
  const [term, setTerm] = useState(entry.term)
  const [misspelling, setMisspelling] = useState(entry.misspelling ?? '')

  useEffect(() => {
    setTerm(entry.term)
  }, [entry.term])

  useEffect(() => {
    setMisspelling(entry.misspelling ?? '')
  }, [entry.misspelling])

  function commitTerm(): void {
    const t = term.trim()
    if (t && t !== entry.term) onUpdate({ term: t })
    else setTerm(entry.term)
  }

  function commitMisspelling(): void {
    const m = misspelling.trim()
    if (m !== (entry.misspelling ?? '')) onUpdate({ misspelling: m || undefined })
  }

  return (
    <div className="grid grid-cols-12 items-center gap-2 rounded-lg border border-stone-200 p-2 dark:border-stone-800">
      <input
        type="text"
        aria-label="Term"
        className={`${inputClass} col-span-5`}
        value={term}
        onChange={(e) => setTerm(e.target.value)}
        onBlur={commitTerm}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      <input
        type="text"
        aria-label="Heard as"
        className={`${inputClass} col-span-4`}
        placeholder="—"
        value={misspelling}
        onChange={(e) => setMisspelling(e.target.value)}
        onBlur={commitMisspelling}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      <button
        type="button"
        title={entry.boosted ? 'Boosted' : 'Not boosted'}
        onClick={() => onUpdate({ boosted: !entry.boosted })}
        className="col-span-1 text-center text-lg"
      >
        {entry.boosted ? '⭐' : '☆'}
      </button>
      <div className="col-span-2 flex justify-end">
        <button
          type="button"
          onClick={onDelete}
          className="rounded-md px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
        >
          Delete
        </button>
      </div>
    </div>
  )
}

/* -------------------------- snippets ------------------------------- */

function SnippetsEditor(): JSX.Element {
  const snippets = useSettingsStore((s) => s.snippets)
  const upsert = useSettingsStore((s) => s.upsertSnippet)
  const remove = useSettingsStore((s) => s.deleteSnippet)

  const [trigger, setTrigger] = useState('')
  const [expansion, setExpansion] = useState('')

  function submit(): void {
    const t = trigger.trim()
    const x = expansion.trim()
    if (!t || !x) return
    void upsert({ id: newId('snippet'), trigger: t, expansion: x })
    setTrigger('')
    setExpansion('')
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-12 items-start gap-2 rounded-lg border border-dashed border-stone-300 p-2 dark:border-stone-700">
        <input
          type="text"
          className={`${inputClass} col-span-4`}
          placeholder="Trigger phrase"
          value={trigger}
          onChange={(e) => setTrigger(e.target.value)}
        />
        <input
          type="text"
          className={`${inputClass} col-span-6`}
          placeholder="Expands to…"
          value={expansion}
          onChange={(e) => setExpansion(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
        />
        <button
          type="button"
          onClick={submit}
          disabled={!trigger.trim() || !expansion.trim()}
          className="col-span-2 rounded-md bg-brand px-2 py-1.5 text-xs font-medium text-white disabled:opacity-40"
        >
          Add
        </button>
      </div>

      {snippets.length === 0 ? (
        <p className="text-sm text-stone-500 dark:text-stone-400">No snippets yet.</p>
      ) : (
        <div className="space-y-2">
          {snippets.map((snippet) => (
            <SnippetRow
              key={snippet.id}
              snippet={snippet}
              onSave={(s) => void upsert(s)}
              onDelete={() => void remove(snippet.id)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function SnippetRow({
  snippet,
  onSave,
  onDelete
}: {
  snippet: Snippet
  onSave: (s: Snippet) => void
  onDelete: () => void
}): JSX.Element {
  const [draft, setDraft] = useState<Snippet>(snippet)
  const dirty = draft.trigger !== snippet.trigger || draft.expansion !== snippet.expansion

  return (
    <div className="grid grid-cols-12 items-center gap-2 rounded-lg border border-stone-200 p-2 dark:border-stone-800">
      <input
        type="text"
        aria-label="Trigger"
        className={`${inputClass} col-span-4`}
        value={draft.trigger}
        onChange={(e) => setDraft({ ...draft, trigger: e.target.value })}
      />
      <input
        type="text"
        aria-label="Expansion"
        className={`${inputClass} col-span-6`}
        value={draft.expansion}
        onChange={(e) => setDraft({ ...draft, expansion: e.target.value })}
      />
      <div className="col-span-2 flex justify-end gap-1">
        <button
          type="button"
          disabled={!dirty || !draft.trigger.trim() || !draft.expansion.trim()}
          onClick={() => onSave(draft)}
          className="rounded-md bg-brand px-2 py-1 text-xs font-medium text-white disabled:opacity-40"
        >
          Save
        </button>
        <button
          type="button"
          onClick={onDelete}
          className="rounded-md px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
        >
          Delete
        </button>
      </div>
    </div>
  )
}
