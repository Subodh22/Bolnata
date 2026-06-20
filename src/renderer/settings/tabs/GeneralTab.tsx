/**
 * BOL — General settings tab.
 *
 * Launch-at-login, start-hidden, default language, default mode (sourced from
 * the configured dictation modes), and the app theme. Every control writes a
 * deep-partial patch straight to the store's `updateSettings`, which persists
 * via the main process and reflects the canonical result back.
 */

import React from 'react'

import type { Theme } from '@shared/types'
import { useSettingsStore } from '../store'

const LANGUAGES: ReadonlyArray<{ code: string; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'it', label: 'Italian' },
  { code: 'pt', label: 'Portuguese' },
  { code: 'nl', label: 'Dutch' },
  { code: 'ja', label: 'Japanese' },
  { code: 'ko', label: 'Korean' },
  { code: 'zh', label: 'Chinese' },
  { code: 'hi', label: 'Hindi' },
  { code: 'ru', label: 'Russian' },
  { code: 'ar', label: 'Arabic' },
  { code: 'auto', label: 'Auto-detect' }
]

const THEMES: ReadonlyArray<{ value: Theme; label: string }> = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' }
]

/**
 * Shared input/select styling, exported so every tab renders consistent form
 * controls without depending on a global `.input` CSS class (the renderer entry
 * and stylesheet are owned by the integrator). Append layout utilities (width,
 * grid spans) when used, e.g. `className={`${inputClass} w-48`}`.
 */
export const inputClass =
  'rounded-lg border border-cream-300 bg-cream-50 px-3 py-2 text-sm text-stone-900 ' +
  'outline-none transition-colors focus:border-brand focus:ring-2 focus:ring-brand/30 ' +
  'disabled:cursor-not-allowed disabled:opacity-50 ' +
  'dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100'

export function GeneralTab(): JSX.Element {
  const settings = useSettingsStore((s) => s.settings)
  const modes = useSettingsStore((s) => s.modes)
  const updateSettings = useSettingsStore((s) => s.updateSettings)

  if (!settings) {
    return <TabHeading title="General" subtitle="Loading…" />
  }

  const g = settings.general

  return (
    <div className="space-y-8">
      <TabHeading title="General" subtitle="App behavior and appearance." />

      <Section title="Startup">
        <ToggleRow
          label="Launch at login"
          description="Start BOL automatically when you log in."
          checked={g.launchAtLogin}
          onChange={(v) => void updateSettings({ general: { launchAtLogin: v } })}
        />
        <ToggleRow
          label="Start hidden"
          description="Launch into the menu bar without showing a window."
          checked={g.startHidden}
          onChange={(v) => void updateSettings({ general: { startHidden: v } })}
        />
      </Section>

      <Section title="Defaults">
        <FieldRow label="Default language" description="Used when a mode has no language set.">
          <select
            className={inputClass}
            value={g.defaultLanguage}
            onChange={(e) => void updateSettings({ general: { defaultLanguage: e.target.value } })}
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </FieldRow>

        <FieldRow label="Default mode" description="Used when no per-app rule matches.">
          <select
            className={inputClass}
            value={g.defaultMode}
            onChange={(e) => void updateSettings({ general: { defaultMode: e.target.value } })}
          >
            {modes.length === 0 && <option value={g.defaultMode}>{g.defaultMode}</option>}
            {modes.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </FieldRow>
      </Section>

      <Section title="Appearance">
        <FieldRow label="Theme">
          <div className="flex gap-2">
            {THEMES.map((t) => (
              <button
                key={t.value}
                type="button"
                onClick={() => void updateSettings({ general: { theme: t.value } })}
                className={[
                  'rounded-lg border px-4 py-2 text-sm font-medium transition-colors',
                  g.theme === t.value
                    ? 'border-brand bg-brand text-cream-50'
                    : 'border-cream-300 text-stone-700 hover:bg-cream-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800'
                ].join(' ')}
              >
                {t.label}
              </button>
            ))}
          </div>
        </FieldRow>
      </Section>
    </div>
  )
}

/* ------------------------------------------------------------------ *\
   Local presentational helpers (kept in-file to avoid extra modules).
   These mirror the shared look used across every settings tab.
\* ------------------------------------------------------------------ */

export function TabHeading({
  title,
  subtitle
}: {
  title: string
  subtitle?: string
}): JSX.Element {
  return (
    <header className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {subtitle && <p className="text-sm text-stone-500 dark:text-stone-400">{subtitle}</p>}
    </header>
  )
}

export function Section({
  title,
  children
}: {
  title?: string
  children: React.ReactNode
}): JSX.Element {
  return (
    <section className="space-y-4">
      {title && (
        <h2 className="text-xs font-semibold uppercase tracking-wider text-gold-600 dark:text-gold">
          {title}
        </h2>
      )}
      <div className="space-y-4 rounded-2xl border border-cream-200 bg-cream-50 p-5 shadow-sm shadow-stone-900/[0.04] dark:border-stone-800 dark:bg-stone-900 dark:shadow-none">
        {children}
      </div>
    </section>
  )
}

let fieldRowCounter = 0

export function FieldRow({
  label,
  description,
  children,
  labelId: externalLabelId
}: {
  label: string
  description?: string
  children: React.ReactNode
  labelId?: string
}): JSX.Element {
  const [autoId] = React.useState(() => externalLabelId ?? `field-label-${++fieldRowCounter}`)
  const labelId = externalLabelId ?? autoId

  return (
    <div className="flex items-center justify-between gap-6">
      <div className="min-w-0">
        <label id={labelId} className="text-sm font-medium">{label}</label>
        {description && (
          <div className="text-xs text-stone-500 dark:text-stone-400">{description}</div>
        )}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

let toggleRowCounter = 0

export function ToggleRow({
  label,
  description,
  checked,
  onChange
}: {
  label: string
  description?: string
  checked: boolean
  onChange: (v: boolean) => void
}): JSX.Element {
  const [labelId] = React.useState(() => `toggle-label-${++toggleRowCounter}`)

  return (
    <FieldRow label={label} description={description} labelId={labelId}>
      <Toggle checked={checked} onChange={onChange} labelledBy={labelId} />
    </FieldRow>
  )
}

export function Toggle({
  checked,
  onChange,
  labelledBy
}: {
  checked: boolean
  onChange: (v: boolean) => void
  labelledBy?: string
}): JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      onClick={() => onChange(!checked)}
      className={[
        'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors',
        'focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2',
        checked ? 'bg-brand' : 'bg-stone-300 dark:bg-stone-700'
      ].join(' ')}
    >
      <span
        className={[
          'inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform',
          checked ? 'translate-x-5' : 'translate-x-0.5'
        ].join(' ')}
      />
    </button>
  )
}
