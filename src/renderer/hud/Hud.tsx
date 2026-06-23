/**
 * BOL — HUD overlay component (renderer).
 *
 * A single, router-less functional component rendered into a transparent,
 * always-on-top overlay window. It subscribes to live recorder state pushed
 * from the main process via `window.hud.onState` and renders a compact,
 * centered UI per state:
 *
 *   idle         → nothing (the overlay window is typically hidden by main)
 *   listening    → pulsing mic dot + a flowing audio waveform (state.level 0..1)
 *   transcribing → small spinner + "Transcribing…"
 *   error        → a red pill with state.message
 *
 * Uses Tailwind utility classes and assumes a transparent <body>. No Node /
 * Electron imports — only the DOM + the `window.hud` bridge.
 */

import React, { useEffect, useRef, useState } from 'react'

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

/** Pulsing mic dot + a flowing audio waveform driven by the input RMS (0..1). */
function ListeningHud({ level }: { level: number }): JSX.Element {
  return (
    <div className="flex h-full w-full items-center justify-center select-none">
      <div className="flex items-center gap-3 rounded-full bg-black/70 px-4 py-2 shadow-lg backdrop-blur-md">
        <span className="relative flex h-3 w-3 items-center justify-center">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-75" />
          <span className="relative inline-flex h-3 w-3 rounded-full bg-red-500" />
        </span>
        <Waveform level={level} />
      </div>
    </div>
  )
}

/**
 * Animated, multi-layered sine waveform whose amplitude reacts to the live
 * input level. The flat level bar it replaces only conveyed loudness; this
 * conveys "I'm actively listening" with continuous motion even during pauses.
 *
 * Implementation notes:
 *  - The `level` prop changes every ~80ms (RMS from the recorder). We mirror it
 *    into a ref so the rAF loop reads the latest value without re-subscribing.
 *  - Amplitude is smoothed frame-to-frame to avoid jitter, and never fully
 *    collapses (a small idle ripple keeps the wave alive during silence).
 *  - Backing store is scaled by devicePixelRatio for crisp lines.
 */
function Waveform({ level }: { level: number }): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const levelRef = useRef(0)

  // CSS pixel size of the wave area (backing store is scaled by DPR below).
  const WIDTH = 112
  const HEIGHT = 28

  // Keep the latest level available to the animation loop.
  levelRef.current = Math.max(0, Math.min(1, Number.isFinite(level) ? level : 0))

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return undefined

    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1))
    canvas.width = Math.round(WIDTH * dpr)
    canvas.height = Math.round(HEIGHT * dpr)
    ctx.scale(dpr, dpr)

    // Three layered waves: bright front + two trailing tints for depth.
    const layers = [
      { color: 'rgba(52, 211, 153, 0.95)', freq: 2.1, speed: 0.16, amp: 1, lineWidth: 2 },
      { color: 'rgba(45, 212, 191, 0.55)', freq: 2.8, speed: -0.11, amp: 0.7, lineWidth: 1.5 },
      { color: 'rgba(167, 243, 208, 0.35)', freq: 1.5, speed: 0.07, amp: 0.5, lineWidth: 1 },
    ]

    let raf = 0
    let phase = 0
    let smoothed = 0
    const mid = HEIGHT / 2
    const maxAmp = mid - 2

    const render = (): void => {
      // Ease toward the live level; keep a faint idle ripple during silence.
      const target = 0.08 + levelRef.current * 0.92
      smoothed += (target - smoothed) * 0.18
      phase += 1

      ctx.clearRect(0, 0, WIDTH, HEIGHT)
      ctx.lineCap = 'round'

      for (const layer of layers) {
        ctx.beginPath()
        ctx.strokeStyle = layer.color
        ctx.lineWidth = layer.lineWidth
        for (let x = 0; x <= WIDTH; x += 1) {
          const t = x / WIDTH
          // Taper the ends so the wave fades into the pill rather than clipping.
          const envelope = Math.sin(Math.PI * t)
          const y =
            mid +
            Math.sin(t * Math.PI * 2 * layer.freq + phase * layer.speed) *
              maxAmp *
              smoothed *
              layer.amp *
              envelope
          if (x === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.stroke()
      }

      raf = window.requestAnimationFrame(render)
    }

    raf = window.requestAnimationFrame(render)
    return () => window.cancelAnimationFrame(raf)
  }, [])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{ width: WIDTH, height: HEIGHT }}
    />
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
