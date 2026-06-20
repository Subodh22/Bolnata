/**
 * BOL — Shortcuts settings tab.
 *
 * Configures the hotkey scheme: the push-to-talk key (held), the toggle
 * accelerator (Electron accelerator string), the cancel key, and the activation
 * mode (push-to-talk vs toggle). Keys are entered as text — the main-process
 * HotkeyManager resolves human-readable names (e.g. 'F8', 'RightAlt') to native
 * key codes — so we keep these as plain inputs with hints.
 */

import React, { useEffect, useState } from 'react'

import type { HotkeyMode } from '@shared/types'
import { useSettingsStore } from '../store'
import { TabHeading, Section, FieldRow, inputClass } from './GeneralTab'

const PTT_HINTS = ['F8', 'F9', 'RightSuper', 'RightAlt', 'RightControl', 'Space']

/** Known valid key names for hotkey fields. */
const VALID_KEY_NAMES = new Set([
  'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12',
  'F13', 'F14', 'F15', 'F16', 'F17', 'F18', 'F19', 'F20',
  'Space', 'Escape', 'Tab', 'Backspace', 'Delete', 'Enter', 'Return',
  'RightAlt', 'LeftAlt', 'RightControl', 'LeftControl',
  'RightShift', 'LeftShift', 'RightSuper', 'LeftSuper',
  'RightCommand', 'LeftCommand', 'RightMeta', 'LeftMeta'
])

function isValidKeyName(name: string): boolean {
  if (!name.trim()) return true // empty is fine (will use default)
  return VALID_KEY_NAMES.has(name.trim())
}

function isValidAccelerator(accel: string): boolean {
  if (!accel.trim()) return true
  // Electron accelerators: modifier+key combos separated by +
  const parts = accel.trim().split('+')
  return parts.length > 0 && parts.every((p) => p.trim().length > 0)
}

function HotkeyInput({
  value,
  placeholder,
  className,
  validate,
  onCommit
}: {
  value: string
  placeholder: string
  className: string
  validate: (v: string) => boolean
  onCommit: (v: string) => void
}): JSX.Element {
  const [local, setLocal] = useState(value)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setLocal(value)
    setError(null)
  }, [value])

  function commit(): void {
    if (!validate(local)) {
      setError('Invalid key name')
      return
    }
    setError(null)
    if (local !== value) {
      onCommit(local)
    }
  }

  return (
    <div>
      <input
        type="text"
        className={className}
        value={local}
        placeholder={placeholder}
        onChange={(e) => {
          setLocal(e.target.value)
          setError(null)
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            commit()
          }
        }}
      />
      {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
    </div>
  )
}

export function ShortcutsTab(): JSX.Element {
  const settings = useSettingsStore((s) => s.settings)
  const updateSettings = useSettingsStore((s) => s.updateSettings)
  const [typeSitesRaw, setTypeSitesRaw] = useState<string | null>(null)

  if (!settings) {
    return <TabHeading title="Shortcuts" subtitle="Loading…" />
  }

  const h = settings.hotkeys
  const typeSitesValue = typeSitesRaw ?? (settings.insert.typeUrlPatterns ?? []).join(', ')
  const commitTypeSites = (raw: string): void => {
    void updateSettings({
      insert: {
        typeUrlPatterns: raw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      }
    })
  }

  return (
    <div className="space-y-8">
      <TabHeading title="Shortcuts" subtitle="How you start and stop dictation." />

      <Section title="Activation mode">
        <div className="space-y-3">
          <RadioRow
            label="Push to talk"
            description="Hold the key to record; release to transcribe."
            checked={h.mode === 'pushToTalk'}
            onSelect={() => void updateSettings({ hotkeys: { mode: 'pushToTalk' as HotkeyMode } })}
          />
          <RadioRow
            label="Toggle"
            description="Press the accelerator once to start, again to stop."
            checked={h.mode === 'toggle'}
            onSelect={() => void updateSettings({ hotkeys: { mode: 'toggle' as HotkeyMode } })}
          />
        </div>
      </Section>

      <Section title="Keys">
        <FieldRow
          label="Push-to-talk key"
          description={`Held to record. e.g. ${PTT_HINTS.join(', ')}`}
        >
          <HotkeyInput
            value={h.pttKey}
            placeholder="F8"
            className={`${inputClass} w-48`}
            validate={isValidKeyName}
            onCommit={(v) => void updateSettings({ hotkeys: { pttKey: v } })}
          />
        </FieldRow>

        <FieldRow
          label="Toggle accelerator"
          description="Electron accelerator, e.g. CommandOrControl+Shift+D"
        >
          <HotkeyInput
            value={h.toggleAccelerator}
            placeholder="CommandOrControl+Shift+D"
            className={`${inputClass} w-64`}
            validate={isValidAccelerator}
            onCommit={(v) => void updateSettings({ hotkeys: { toggleAccelerator: v } })}
          />
        </FieldRow>

        <FieldRow label="Cancel key" description="Discards an in-progress dictation, e.g. Escape">
          <HotkeyInput
            value={h.cancelKey}
            placeholder="Escape"
            className={`${inputClass} w-48`}
            validate={isValidKeyName}
            onCommit={(v) => void updateSettings({ hotkeys: { cancelKey: v } })}
          />
        </FieldRow>
      </Section>

      <Section title="Text insertion">
        <FieldRow
          label="Type into these sites"
          description="Comma-separated URL fragments that are typed instead of pasted. Some web editors (e.g. claude.ai) ignore a synthetic paste."
        >
          <input
            type="text"
            className={`${inputClass} w-64`}
            value={typeSitesValue}
            placeholder="claude.ai"
            onChange={(e) => setTypeSitesRaw(e.target.value)}
            onBlur={(e) => commitTypeSites(e.target.value)}
          />
        </FieldRow>
      </Section>

      <p className="text-xs text-stone-500 dark:text-stone-400">
        The push-to-talk and cancel keys require the global key hook (Accessibility / Input
        Monitoring). The toggle accelerator always works. Sites listed under "Text insertion" are
        typed character-by-character instead of pasted.
      </p>
    </div>
  )
}

function RadioRow({
  label,
  description,
  checked,
  onSelect
}: {
  label: string
  description?: string
  checked: boolean
  onSelect: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={[
        'flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors',
        checked
          ? 'border-brand bg-brand/5 dark:bg-brand/10'
          : 'border-stone-200 hover:bg-stone-50 dark:border-stone-800 dark:hover:bg-stone-800/50'
      ].join(' ')}
    >
      <span
        className={[
          'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2',
          checked ? 'border-brand' : 'border-stone-400 dark:border-stone-600'
        ].join(' ')}
        aria-hidden="true"
      >
        {checked && <span className="h-2 w-2 rounded-full bg-brand" />}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        {description && (
          <span className="block text-xs text-stone-500 dark:text-stone-400">{description}</span>
        )}
      </span>
    </button>
  )
}
