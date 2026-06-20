/**
 * BOL — HUD overlay component (renderer).
 *
 * A single, router-less functional component rendered into a transparent,
 * always-on-top overlay window. It subscribes to live recorder state pushed
 * from the main process via `window.hud.onState` and renders a compact,
 * centered UI per state:
 *
 *   idle         → nothing (the overlay window is typically hidden by main)
 *   listening    → pulsing mic dot + a horizontal level bar (state.level 0..1)
 *   transcribing → small spinner + "Transcribing…"
 *   error        → a red pill with state.message
 *
 * Uses Tailwind utility classes and assumes a transparent <body>. No Node /
 * Electron imports — only the DOM + the `window.hud` bridge.
 */

import React, { useEffect, useState } from 'react'

import type { HudState } from '@shared/types'

const INITIAL_STATE: HudState = { state: 'idle' }

export function Hud(): JSX.Element {
  const [hud, setHud] = useState<HudState>(INITIAL_STATE)

  useEffect(() => {
    // Guard against the bridge not being present (e.g. opened outside Electron).
    if (typeof window === 'undefined' || !window.hud?.onState) return undefined
    const unsubscribe = window.hud.onState((s) => setHud(s))
    return () => {
      try {
        unsubscribe?.()
      } catch {
        // Best-effort cleanup; ignore.
      }
    }
  }, [])

  let content: JSX.Element
  switch (hud.state) {
    case 'listening':
      content = <ListeningHud level={hud.level ?? 0} />
      break
    case 'transcribing':
      content = <TranscribingHud />
      break
    case 'error':
      content = <ErrorHud message={hud.message} />
      break
    case 'paused':
    case 'idle':
    default:
      content = <></>
  }

  return <div role="status" aria-live="polite">{content}</div>
}

/** Pulsing mic dot + a level bar driven by the input RMS (0..1). */
function ListeningHud({ level }: { level: number }): JSX.Element {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(level) ? level : 0))
  const widthPct = `${Math.round(clamped * 100)}%`

  return (
    <div className="flex h-full w-full items-center justify-center select-none">
      <div className="flex items-center gap-3 rounded-full bg-black/70 px-4 py-2 shadow-lg backdrop-blur-md">
        <span className="relative flex h-3 w-3 items-center justify-center">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-75" />
          <span className="relative inline-flex h-3 w-3 rounded-full bg-red-500" />
        </span>
        <div className="h-1.5 w-28 overflow-hidden rounded-full bg-white/20">
          <div
            className="h-full rounded-full bg-emerald-400 transition-[width] duration-75 ease-out"
            style={{ width: widthPct }}
          />
        </div>
      </div>
    </div>
  )
}

/** Small spinner + label shown while transcription runs. */
function TranscribingHud(): JSX.Element {
  return (
    <div className="flex h-full w-full items-center justify-center select-none">
      <div className="flex items-center gap-2 rounded-full bg-black/70 px-4 py-2 text-sm text-white shadow-lg backdrop-blur-md">
        <span
          className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white"
          aria-hidden="true"
        />
        <span>Transcribing…</span>
      </div>
    </div>
  )
}

/** Red pill carrying an error message. */
function ErrorHud({ message }: { message?: string }): JSX.Element {
  return (
    <div className="flex h-full w-full items-center justify-center select-none">
      <div className="max-w-xs rounded-full bg-red-600/90 px-4 py-2 text-center text-sm font-medium text-white shadow-lg backdrop-blur-md">
        {message ?? 'Something went wrong'}
      </div>
    </div>
  )
}
