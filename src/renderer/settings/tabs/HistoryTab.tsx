/**
 * BOL — History settings tab.
 *
 * A searchable list of past transcriptions. The search box runs a debounced
 * `history:query` against the main process (text match). Each row shows the
 * timestamp, source app, mode/language, and the transcript, with per-row Copy
 * (clipboard), Re-insert (re-paste at the current cursor), and Delete. A Clear
 * all button wipes the store.
 */

import React, { useEffect, useRef, useState } from 'react'

import type { HistoryEntry } from '@shared/types'
import { useSettingsStore } from '../store'
import { TabHeading, inputClass } from './GeneralTab'

function formatTimestamp(ts: number): string {
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    })
  } catch {
    return new Date(ts).toISOString()
  }
}

export function HistoryTab(): JSX.Element {
  const history = useSettingsStore((s) => s.history)
  const refreshHistory = useSettingsStore((s) => s.refreshHistory)
  const deleteEntry = useSettingsStore((s) => s.deleteHistoryEntry)
  const reinsertEntry = useSettingsStore((s) => s.reinsertHistoryEntry)
  const clearHistory = useSettingsStore((s) => s.clearHistory)

  const [search, setSearch] = useState('')
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Debounce search → re-query the main process.
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      const text = search.trim()
      void refreshHistory({ limit: 200, text: text || undefined })
    }, 250)
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [search, refreshHistory])

  async function copy(text: string): Promise<void> {
    try {
      await navigator.clipboard?.writeText(text)
    } catch (err) {
      console.error('[HistoryTab] clipboard write failed', err)
    }
  }

  const [confirmingClear, setConfirmingClear] = useState(false)

  function confirmClear(): void {
    setConfirmingClear(true)
  }

  function handleConfirmYes(): void {
    setConfirmingClear(false)
    void clearHistory()
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <TabHeading title="History" subtitle="Your past dictations, stored locally." />
        {confirmingClear ? (
          <div className="mt-1 flex shrink-0 items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-xs dark:border-red-900/50 dark:bg-red-950/40">
            <span className="font-medium text-red-600 dark:text-red-400">Are you sure?</span>
            <button
              type="button"
              onClick={handleConfirmYes}
              className="font-medium text-red-700 underline hover:text-red-900 dark:text-red-300 dark:hover:text-red-100"
            >
              Yes
            </button>
            <button
              type="button"
              onClick={() => setConfirmingClear(false)}
              className="font-medium text-stone-600 underline hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-200"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={confirmClear}
            disabled={history.length === 0}
            className="mt-1 shrink-0 rounded-md border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-40 dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-950/40"
          >
            Clear all
          </button>
        )}
      </div>

      <input
        type="search"
        className={`${inputClass} w-full`}
        placeholder="Search transcripts…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      {history.length === 0 ? (
        <p className="py-8 text-center text-sm text-stone-500 dark:text-stone-400">
          {search.trim() ? 'No matching dictations.' : 'No dictations yet.'}
        </p>
      ) : (
        <ul className="space-y-2">
          {history.map((entry) => (
            <HistoryRow
              key={entry.id}
              entry={entry}
              onCopy={() => void copy(entry.text)}
              onReinsert={() => void reinsertEntry(entry.id)}
              onDelete={() => void deleteEntry(entry.id)}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

function HistoryRow({
  entry,
  onCopy,
  onReinsert,
  onDelete
}: {
  entry: HistoryEntry
  onCopy: () => void
  onReinsert: () => void
  onDelete: () => void
}): JSX.Element {
  const [copied, setCopied] = useState(false)

  function handleCopy(): void {
    onCopy()
    setCopied(true)
    setTimeout(() => setCopied(false), 1200)
  }

  return (
    <li className="group rounded-xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
      <div className="mb-1.5 flex items-center gap-2 text-xs text-stone-400">
        <span>{formatTimestamp(entry.ts)}</span>
        {entry.app && (
          <>
            <span aria-hidden="true">·</span>
            <span className="truncate">{entry.app}</span>
          </>
        )}
        <span aria-hidden="true">·</span>
        <span>{entry.mode}</span>
        <span aria-hidden="true">·</span>
        <span className="uppercase">{entry.language}</span>
        <span aria-hidden="true">·</span>
        <span>{entry.wordCount} words</span>
      </div>

      <p className="whitespace-pre-wrap break-words text-sm text-stone-800 dark:text-stone-100">
        {entry.text}
      </p>

      <div className="mt-2 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        <RowButton onClick={handleCopy}>{copied ? 'Copied' : 'Copy'}</RowButton>
        <RowButton onClick={onReinsert}>Re-insert</RowButton>
        <RowButton onClick={onDelete} danger>
          Delete
        </RowButton>
      </div>
    </li>
  )
}

function RowButton({
  onClick,
  danger,
  children
}: {
  onClick: () => void
  danger?: boolean
  children: React.ReactNode
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        'rounded-md px-2 py-1 text-xs font-medium transition-colors',
        danger
          ? 'text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40'
          : 'text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800'
      ].join(' ')}
    >
      {children}
    </button>
  )
}
