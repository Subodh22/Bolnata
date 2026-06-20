/**
 * BOL — Modes settings tab.
 *
 * Two editors:
 *   1. Dictation modes — name, model (from the catalog), language, and insert
 *      strategy. Create / edit / delete; an inline draft row is used to add a
 *      new mode. Ids are generated client-side for new modes and reused for
 *      edits (the main process upserts by id).
 *   2. Per-app rules — map a frontmost-app match (app name, bundle id, or URL
 *      pattern) to a mode. The whole rule list is persisted via setRules.
 */

import React, { useEffect, useState } from 'react'

import type {
  DictationMode,
  PerAppRule,
  InsertStrategy,
  WhisperModelInfo
} from '@shared/types'
import { useSettingsStore } from '../store'
import { TabHeading, Section, inputClass } from './GeneralTab'

const LANGUAGE_OPTIONS = ['en', 'es', 'fr', 'de', 'it', 'pt', 'ja', 'ko', 'zh', 'auto']

function newId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function ModesTab(): JSX.Element {
  const modes = useSettingsStore((s) => s.modes)
  const catalog = useSettingsStore((s) => s.catalog)
  const rules = useSettingsStore((s) => s.rules)
  const upsertMode = useSettingsStore((s) => s.upsertMode)
  const deleteMode = useSettingsStore((s) => s.deleteMode)
  const setRules = useSettingsStore((s) => s.setRules)

  const modelIds = catalog.map((m) => m.id)

  return (
    <div className="space-y-8">
      <TabHeading title="Modes" subtitle="Profiles that pick a model, language, and insertion." />

      <Section title="Dictation modes">
        <div className="space-y-3">
          {modes.length === 0 && (
            <p className="text-sm text-stone-500 dark:text-stone-400">No modes yet.</p>
          )}
          {modes.map((mode) => (
            <ModeRow
              key={mode.id}
              mode={mode}
              catalog={catalog}
              onSave={(m) => void upsertMode(m)}
              onDelete={() => void deleteMode(mode.id)}
            />
          ))}
          <AddModeRow defaultModel={modelIds[0] ?? 'base.en'} onAdd={(m) => void upsertMode(m)} />
        </div>
      </Section>

      <Section title="Per-app rules">
        <PerAppRulesEditor modes={modes} rules={rules} onChange={(r) => void setRules(r)} />
      </Section>
    </div>
  )
}

/* --------------------------- modes --------------------------------- */

function ModeRow({
  mode,
  catalog,
  onSave,
  onDelete
}: {
  mode: DictationMode
  catalog: WhisperModelInfo[]
  onSave: (m: DictationMode) => void
  onDelete: () => void
}): JSX.Element {
  const [draft, setDraft] = useState<DictationMode>(mode)
  const dirty =
    draft.name !== mode.name ||
    draft.model !== mode.model ||
    draft.language !== mode.language ||
    draft.insertStrategy !== mode.insertStrategy

  return (
    <div className="grid grid-cols-12 items-center gap-2 rounded-lg border border-stone-200 p-2 dark:border-stone-800">
      <input
        type="text"
        aria-label="Mode name"
        className={`${inputClass} col-span-3`}
        value={draft.name}
        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
      />
      <select
        aria-label="Model"
        className={`${inputClass} col-span-3`}
        value={draft.model}
        onChange={(e) => setDraft({ ...draft, model: e.target.value })}
      >
        {catalog.length === 0 && <option value={draft.model}>{draft.model}</option>}
        {catalog.map((m) => (
          <option key={m.id} value={m.id}>
            {m.label}
          </option>
        ))}
      </select>
      <select
        aria-label="Language"
        className={`${inputClass} col-span-2`}
        value={draft.language}
        onChange={(e) => setDraft({ ...draft, language: e.target.value })}
      >
        {LANGUAGE_OPTIONS.map((l) => (
          <option key={l} value={l}>
            {l}
          </option>
        ))}
      </select>
      <select
        aria-label="Insert strategy"
        className={`${inputClass} col-span-2`}
        value={draft.insertStrategy}
        onChange={(e) =>
          setDraft({ ...draft, insertStrategy: e.target.value as InsertStrategy })
        }
      >
        <option value="paste">Paste</option>
        <option value="type">Type</option>
      </select>
      <div className="col-span-2 flex justify-end gap-1">
        <button
          type="button"
          disabled={!dirty}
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

function AddModeRow({
  defaultModel,
  onAdd
}: {
  defaultModel: string
  onAdd: (m: DictationMode) => void
}): JSX.Element {
  const catalog = useSettingsStore((s) => s.catalog)
  const [name, setName] = useState('')

  function submit(): void {
    const trimmed = name.trim()
    if (!trimmed) return
    onAdd({
      id: newId('mode'),
      name: trimmed,
      model: defaultModel,
      language: 'en',
      insertStrategy: 'paste'
    })
    setName('')
  }

  return (
    <div className="flex items-center gap-2 rounded-lg border border-dashed border-stone-300 p-2 dark:border-stone-700">
      <input
        type="text"
        className={`${inputClass} flex-1`}
        placeholder="New mode name (uses default model/language)"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') submit()
        }}
      />
      <span className="hidden text-xs text-stone-400 sm:inline">
        {catalog.find((m) => m.id === defaultModel)?.label ?? defaultModel}
      </span>
      <button
        type="button"
        onClick={submit}
        disabled={!name.trim()}
        className="rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
      >
        Add mode
      </button>
    </div>
  )
}

/* --------------------------- rules --------------------------------- */

function PerAppRulesEditor({
  modes,
  rules,
  onChange
}: {
  modes: DictationMode[]
  rules: PerAppRule[]
  onChange: (rules: PerAppRule[]) => void
}): JSX.Element {
  function updateRule(id: string, patch: Partial<PerAppRule>): void {
    onChange(rules.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  }

  function updateMatch(id: string, matchPatch: Partial<PerAppRule['match']>): void {
    onChange(
      rules.map((r) => (r.id === id ? { ...r, match: { ...r.match, ...matchPatch } } : r))
    )
  }

  function removeRule(id: string): void {
    onChange(rules.filter((r) => r.id !== id))
  }

  function addRule(): void {
    onChange([
      ...rules,
      { id: newId('rule'), match: { appName: '' }, modeId: modes[0]?.id ?? '' }
    ])
  }

  return (
    <div className="space-y-3">
      {rules.length === 0 && (
        <p className="text-sm text-stone-500 dark:text-stone-400">
          No per-app rules. The default mode is used everywhere.
        </p>
      )}

      {rules.map((rule) => (
        <div
          key={rule.id}
          className="space-y-2 rounded-lg border border-stone-200 p-3 dark:border-stone-800"
        >
          <div className="grid grid-cols-3 gap-2">
            <LabeledInput
              label="App name"
              value={rule.match.appName ?? ''}
              placeholder="Slack"
              onChange={(v) => updateMatch(rule.id, { appName: v || undefined })}
            />
            <LabeledInput
              label="Bundle ID"
              value={rule.match.bundleId ?? ''}
              placeholder="com.tinyspeck.slackmacgap"
              onChange={(v) => updateMatch(rule.id, { bundleId: v || undefined })}
            />
            <LabeledInput
              label="URL pattern"
              value={rule.match.urlPattern ?? ''}
              placeholder="github.com/*"
              onChange={(v) => updateMatch(rule.id, { urlPattern: v || undefined })}
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-sm">
              <span className="text-stone-500 dark:text-stone-400">Use mode</span>
              <select
                className={inputClass}
                value={rule.modeId}
                onChange={(e) => updateRule(rule.id, { modeId: e.target.value })}
              >
                {modes.length === 0 && <option value="">(no modes)</option>}
                {modes.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => removeRule(rule.id)}
              className="rounded-md px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
            >
              Remove
            </button>
          </div>
        </div>
      ))}

      <button
        type="button"
        onClick={addRule}
        disabled={modes.length === 0}
        className="rounded-lg border border-dashed border-stone-300 px-3 py-2 text-sm font-medium text-stone-600 hover:bg-stone-50 disabled:opacity-40 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800/50"
      >
        + Add rule
      </button>
    </div>
  )
}

function LabeledInput({
  label,
  value,
  placeholder,
  onChange
}: {
  label: string
  value: string
  placeholder?: string
  onChange: (v: string) => void
}): JSX.Element {
  const [local, setLocal] = useState(value)

  useEffect(() => {
    setLocal(value)
  }, [value])

  function commit(): void {
    if (local !== value) onChange(local)
  }

  return (
    <label className="block space-y-1">
      <span className="block text-xs font-medium text-stone-500 dark:text-stone-400">{label}</span>
      <input
        type="text"
        className={`${inputClass} w-full`}
        value={local}
        placeholder={placeholder}
        onChange={(e) => setLocal(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            commit()
          }
        }}
      />
    </label>
  )
}
