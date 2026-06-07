/**
 * BOL — Account settings tab.
 *
 * BOL is fully local — there is no cloud account, no sign-in, and audio /
 * transcripts never leave the device. This tab explains that and exposes two
 * maintenance actions: re-run the first-launch onboarding, and reset all
 * settings to their defaults (with a confirmation prompt).
 */

import React from 'react'

import { useSettingsStore } from '../store'
import { api } from '../api'
import { TabHeading, Section } from './GeneralTab'

export function AccountTab(): JSX.Element {
  const resetSettings = useSettingsStore((s) => s.resetSettings)

  async function rerunOnboarding(): Promise<void> {
    try {
      await api.app.rerunOnboarding()
    } catch (err) {
      console.error('[AccountTab] rerunOnboarding failed', err)
    }
  }

  function confirmReset(): void {
    if (
      typeof window !== 'undefined' &&
      !window.confirm('Reset all settings to their defaults? This cannot be undone.')
    ) {
      return
    }
    void resetSettings()
  }

  return (
    <div className="space-y-8">
      <TabHeading title="Account" subtitle="BOL runs entirely on your device." />

      <Section title="Privacy">
        <div className="flex items-start gap-3">
          <span aria-hidden="true" className="text-2xl">
            🔒
          </span>
          <div className="space-y-1 text-sm text-stone-600 dark:text-stone-300">
            <p className="font-medium text-stone-900 dark:text-stone-100">No cloud, no account.</p>
            <p>
              All transcription happens locally using on-device Whisper models. Your audio,
              transcripts, dictionary, and history are stored only on this Mac and are never
              uploaded anywhere.
            </p>
          </div>
        </div>
      </Section>

      <Section title="Maintenance">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm">
            <div className="font-medium">Re-run onboarding</div>
            <div className="text-xs text-stone-500 dark:text-stone-400">
              Walk through the first-launch setup again (permissions, model, hotkey).
            </div>
          </div>
          <button
            type="button"
            onClick={() => void rerunOnboarding()}
            className="shrink-0 rounded-md border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"
          >
            Re-run onboarding
          </button>
        </div>

        <div className="flex flex-col gap-3 border-t border-stone-200 pt-4 dark:border-stone-800 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm">
            <div className="font-medium text-red-600 dark:text-red-400">Reset settings</div>
            <div className="text-xs text-stone-500 dark:text-stone-400">
              Restore every preference to its default. Models and history are kept.
            </div>
          </div>
          <button
            type="button"
            onClick={confirmReset}
            className="shrink-0 rounded-md border border-red-300 px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-950/40"
          >
            Reset settings
          </button>
        </div>
      </Section>
    </div>
  )
}
