/**
 * BOL — Permissions settings tab.
 *
 * Shows the live OS permission status for microphone, accessibility, and input
 * monitoring with a colored badge each. Depending on state it offers a Request
 * (for prompt-able permissions) or an Open System Settings button (which opens
 * the relevant macOS privacy pane). Status updates arrive live via
 * `permissions:changed`. A note reminds the user some grants need an app
 * relaunch to take effect.
 */

import React from 'react'

import type { PermissionKind, PermissionState, PermissionStatus } from '@shared/types'
import { useSettingsStore } from '../store'
import { api } from '../api'
import { TabHeading } from './GeneralTab'

interface PermissionMeta {
  kind: PermissionKind
  label: string
  description: string
}

const PERMISSIONS: readonly PermissionMeta[] = [
  {
    kind: 'microphone',
    label: 'Microphone',
    description: 'Required to capture your voice for transcription.'
  },
  {
    kind: 'accessibility',
    label: 'Accessibility',
    description: 'Required to paste transcribed text into other apps.'
  },
  {
    kind: 'inputMonitoring',
    label: 'Input Monitoring',
    description: 'Required for the global push-to-talk and cancel keys.'
  }
]

const BADGE: Record<PermissionState, { label: string; cls: string }> = {
  granted: {
    label: 'Granted',
    cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
  },
  denied: {
    label: 'Denied',
    cls: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
  },
  'not-determined': {
    label: 'Not requested',
    cls: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
  },
  restricted: {
    label: 'Restricted',
    cls: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
  },
  unsupported: {
    label: 'Not applicable',
    cls: 'bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400'
  }
}

export function PermissionsTab(): JSX.Element {
  const permissions = useSettingsStore((s) => s.permissions)
  const requestPermission = useSettingsStore((s) => s.requestPermission)
  const openPane = useSettingsStore((s) => s.openPermissionPane)
  const refresh = useSettingsStore((s) => s.refreshPermissions)
  const onboardingCompleted = useSettingsStore((s) => s.settings?.general.onboardingCompleted ?? true)

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <TabHeading
          title="Permissions"
          subtitle="BOL needs a few macOS permissions to work."
        />
        <button
          type="button"
          onClick={() => void refresh()}
          className="mt-1 shrink-0 rounded-md border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"
        >
          Refresh
        </button>
      </div>

      <div className="space-y-3">
        {PERMISSIONS.map((meta) => (
          <PermissionRow
            key={meta.kind}
            meta={meta}
            state={statusFor(permissions, meta.kind)}
            onRequest={() => void requestPermission(meta.kind)}
            onOpen={() => void openPane(meta.kind)}
          />
        ))}
      </div>

      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
        Some permissions (especially Accessibility and Input Monitoring) only take effect after
        you quit and relaunch BOL.
      </div>

      {!onboardingCompleted && (
        <button
          type="button"
          onClick={() => void api.app.completeOnboarding()}
          className="w-full rounded-lg bg-brand px-4 py-2.5 text-sm font-medium text-white hover:bg-brand/90"
        >
          Complete Setup
        </button>
      )}
    </div>
  )
}

function statusFor(status: PermissionStatus | null, kind: PermissionKind): PermissionState {
  return status?.[kind] ?? 'not-determined'
}

function PermissionRow({
  meta,
  state,
  onRequest,
  onOpen
}: {
  meta: PermissionMeta
  state: PermissionState
  onRequest: () => void
  onOpen: () => void
}): JSX.Element {
  const badge = BADGE[state]
  // Microphone (and not-determined accessibility/mic) can be prompted directly;
  // a denied/restricted permission must be changed in System Settings.
  const canRequest = state === 'not-determined'
  const showOpen = state === 'denied' || state === 'restricted' || state === 'granted'
  const isUnsupported = state === 'unsupported'

  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium">{meta.label}</span>
          <span
            className={['rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide', badge.cls].join(
              ' '
            )}
          >
            {badge.label}
          </span>
        </div>
        <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">{meta.description}</p>
      </div>

      {!isUnsupported && (
        <div className="flex shrink-0 gap-2">
          {canRequest && (
            <button
              type="button"
              onClick={onRequest}
              className="rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-white hover:bg-brand/90"
            >
              Request
            </button>
          )}
          {showOpen && (
            <button
              type="button"
              onClick={onOpen}
              className="rounded-md border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"
            >
              Open System Settings
            </button>
          )}
        </div>
      )}
    </div>
  )
}
