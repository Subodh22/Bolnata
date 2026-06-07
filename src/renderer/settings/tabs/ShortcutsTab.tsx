/**
 * BOL — Shortcuts settings tab.
 *
 * Configures the hotkey scheme: the push-to-talk key (held), the toggle
 * accelerator (Electron accelerator string), the cancel key, and the activation
 * mode (push-to-talk vs toggle). Keys are entered as text — the main-process
 * HotkeyManager resolves human-readable names (e.g. 'F8', 'RightAlt') to native
 * key codes — so we keep these as plain inputs with hints.
 */

import React, { useState } from 'react'

import type { HotkeyMode } from '@shared/types'
import { useSettingsStore } from '../store'
import { TabHeading, Section, FieldRow, inputClass } from './GeneralTab'

const PTT_HINTS = ['F8', 'F9', 'RightSuper', 'RightAlt', 'RightControl', 'Space']

export function ShortcutsTab(): JSX.Element {
  const settings = useSettingsStore((s) => s.settings)
  const updateSettings = useSettingsStore((s) => s.updateSettings)
  // Raw text for the type-sites field; null = mirror the persisted value. Held
  // locally so commas survive while typing; committed (split) on blur.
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
          <input
            type="text"
            className={`${inputClass} w-48`}
            value={h.pttKey}
            placeholder="F8"
            onChange={(e) => void updateSettings({ hotkeys: { pttKey: e.target.value } })}
          />
        </FieldRow>

        <FieldRow
          label="Toggle accelerator"
          description="Electron accelerator, e.g. CommandOrControl+Shift+D"
        >
          <input
            type="text"
            className={`${inputClass} w-64`}
            value={h.toggleAccelerator}
            placeholder="CommandOrControl+Shift+D"
            onChange={(e) =>
              void updateSettings({ hotkeys: { toggleAccelerator: e.target.value } })
            }
          />
        </FieldRow>

        <FieldRow label="Cancel key" description="Discards an in-progress dictation, e.g. Escape">
          <input
            type="text"
            className={`${inputClass} w-48`}
            value={h.cancelKey}
            placeholder="Escape"
            onChange={(e) => void updateSettings({ hotkeys: { cancelKey: e.target.value } })}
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
        Monitoring). The toggle accelerator always works. Sites listed under “Text insertion” are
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
