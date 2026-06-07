/**
 * BOL — Audio settings tab.
 *
 * Sound cues + volume, "mute other audio while dictating", and the text-insert
 * behavior (paste vs type) plus the clipboard-restore delay used after a
 * synthetic paste.
 */

import React from 'react'

import type { InsertStrategy } from '@shared/types'
import { useSettingsStore } from '../store'
import { TabHeading, Section, FieldRow, ToggleRow, inputClass } from './GeneralTab'

export function AudioTab(): JSX.Element {
  const settings = useSettingsStore((s) => s.settings)
  const updateSettings = useSettingsStore((s) => s.updateSettings)

  if (!settings) {
    return <TabHeading title="Audio" subtitle="Loading…" />
  }

  const audio = settings.audio
  const insert = settings.insert

  return (
    <div className="space-y-8">
      <TabHeading title="Audio" subtitle="Cues, focus, and how text is inserted." />

      <Section title="Cues">
        <ToggleRow
          label="Sound cues"
          description="Play a short sound when recording starts and stops."
          checked={audio.soundCues}
          onChange={(v) => void updateSettings({ audio: { soundCues: v } })}
        />

        <FieldRow label="Cue volume">
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={audio.cueVolume}
              disabled={!audio.soundCues}
              onChange={(e) =>
                void updateSettings({ audio: { cueVolume: Number(e.target.value) } })
              }
              className="h-2 w-48 cursor-pointer accent-brand disabled:cursor-not-allowed disabled:opacity-50"
            />
            <span className="w-10 text-right text-sm tabular-nums text-stone-500 dark:text-stone-400">
              {Math.round(audio.cueVolume * 100)}%
            </span>
          </div>
        </FieldRow>

        <ToggleRow
          label="Mute other audio"
          description="Temporarily lower other apps' audio while dictating."
          checked={audio.muteOthers}
          onChange={(v) => void updateSettings({ audio: { muteOthers: v } })}
        />
      </Section>

      <Section title="Text insertion">
        <FieldRow
          label="Insert strategy"
          description="How transcribed text reaches the focused app."
        >
          <div className="flex gap-2">
            <StrategyButton
              label="Paste"
              active={insert.strategy === 'paste'}
              onClick={() => void updateSettings({ insert: { strategy: 'paste' as InsertStrategy } })}
            />
            <StrategyButton
              label="Type"
              active={insert.strategy === 'type'}
              onClick={() => void updateSettings({ insert: { strategy: 'type' as InsertStrategy } })}
            />
          </div>
        </FieldRow>

        <FieldRow
          label="Clipboard restore delay"
          description="How long to wait before restoring your clipboard after a paste."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={0}
              max={5000}
              step={50}
              value={insert.restoreDelayMs}
              disabled={insert.strategy !== 'paste'}
              onChange={(e) =>
                void updateSettings({
                  insert: { restoreDelayMs: clampMs(e.target.value) }
                })
              }
              className={`${inputClass} w-24`}
            />
            <span className="text-sm text-stone-500 dark:text-stone-400">ms</span>
          </div>
        </FieldRow>
      </Section>
    </div>
  )
}

function clampMs(raw: string): number {
  const n = Number(raw)
  if (!Number.isFinite(n)) return 250
  return Math.max(0, Math.min(5000, Math.round(n)))
}

function StrategyButton({
  label,
  active,
  onClick
}: {
  label: string
  active: boolean
  onClick: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        'rounded-lg border px-4 py-2 text-sm font-medium transition-colors',
        active
          ? 'border-brand bg-brand text-white'
          : 'border-stone-300 text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800'
      ].join(' ')}
    >
      {label}
    </button>
  )
}
