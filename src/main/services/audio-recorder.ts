/**
 * BOL — audio-recorder.ts (Agent B, main side).
 *
 * A thin proxy to the hidden recorder window. The actual capture, downsampling
 * and WAV encoding happen in the renderer (see src/renderer/recorder/*); this
 * service just forwards commands over IPC and resolves promises / fan-outs
 * subscribers from the recorder's replies.
 *
 * IPC ownership: this module registers the `ipcMain.on` listeners for ALL
 * `REC_*` channels. The generic ipc-router must NOT touch them.
 */

import { ipcMain } from 'electron'
import type { IpcMainEvent, WebContents } from 'electron'

import { IPC } from '@shared/ipc-channels'
import type { RecLevelPayload, RecErrorPayload } from '@shared/ipc-channels'
import type { AudioCaptureOptions, AudioRecorder, RecordedAudio, Unsubscribe } from '@shared/types'

interface AudioRecorderDeps {
  getWebContents(): WebContents | null
}

export function createAudioRecorder(deps: AudioRecorderDeps): AudioRecorder {
  const levelSubscribers = new Set<(rms: number) => void>()
  const errorSubscribers = new Set<(message: string) => void>()

  /** Pending `stop()` callers waiting for the next REC_WAV from our recorder. */
  const wavWaiters: Array<{
    resolve: (audio: RecordedAudio) => void
    reject: (err: Error) => void
  }> = []

  let recording = false

  /** True only for events coming from the window we currently proxy. */
  function isOurSender(event: IpcMainEvent): boolean {
    const wc = deps.getWebContents()
    return wc !== null && !wc.isDestroyed() && event.sender === wc
  }

  function emitError(message: string): void {
    for (const cb of errorSubscribers) {
      try {
        cb(message)
      } catch (err) {
        console.error('[audio-recorder] onError subscriber threw:', err)
      }
    }
  }

  // --- IPC listeners (owned by this module) ------------------------------

  const onReady = (event: IpcMainEvent): void => {
    if (!isOurSender(event)) return
    // The recorder window finished initializing. Nothing to do here other than
    // note it; integration can probe readiness by other means if needed.
  }

  const onWav = (event: IpcMainEvent, audio: RecordedAudio): void => {
    if (!isOurSender(event)) return
    recording = false
    const waiter = wavWaiters.shift()
    if (waiter) {
      waiter.resolve(audio)
    }
  }

  const onLevel = (event: IpcMainEvent, payload: RecLevelPayload): void => {
    if (!isOurSender(event)) return
    const rms = typeof payload?.rms === 'number' ? payload.rms : 0
    for (const cb of levelSubscribers) {
      try {
        cb(rms)
      } catch (err) {
        console.error('[audio-recorder] onLevel subscriber threw:', err)
      }
    }
  }

  const onRecError = (event: IpcMainEvent, payload: RecErrorPayload): void => {
    if (!isOurSender(event)) return
    const message =
      payload && typeof payload.message === 'string' ? payload.message : 'Unknown recorder error'
    recording = false
    // Fail any in-flight stop() so the caller doesn't hang forever.
    const waiter = wavWaiters.shift()
    if (waiter) {
      waiter.reject(new Error(message))
    }
    emitError(message)
  }

  ipcMain.on(IPC.REC_READY, onReady)
  ipcMain.on(IPC.REC_WAV, onWav)
  ipcMain.on(IPC.REC_LEVEL, onLevel)
  ipcMain.on(IPC.REC_ERROR, onRecError)

  // --- AudioRecorder interface -------------------------------------------

  async function start(opts: AudioCaptureOptions): Promise<void> {
    const wc = deps.getWebContents()
    if (!wc || wc.isDestroyed()) {
      const msg = 'Recorder window is not available'
      emitError(msg)
      throw new Error(msg)
    }
    recording = true
    wc.send(IPC.REC_START, opts)
  }

  function stop(): Promise<RecordedAudio> {
    const wc = deps.getWebContents()
    if (!wc || wc.isDestroyed()) {
      recording = false
      return Promise.reject(new Error('Recorder window is not available'))
    }
    // Safety cap: if waiters have piled up without resolution, reject stale ones.
    if (wavWaiters.length > 2) {
      while (wavWaiters.length > 0) {
        const stale = wavWaiters.shift()
        stale?.reject(new Error('Stale wav waiter cleared'))
      }
    }
    const promise = new Promise<RecordedAudio>((resolve, reject) => {
      wavWaiters.push({ resolve, reject })
    })
    wc.send(IPC.REC_STOP)
    return promise
  }

  function cancel(): void {
    recording = false
    const wc = deps.getWebContents()
    if (wc && !wc.isDestroyed()) {
      wc.send(IPC.REC_CANCEL)
    }
    // Reject any pending stop() waiters — a cancel means no WAV is coming.
    while (wavWaiters.length > 0) {
      const waiter = wavWaiters.shift()
      waiter?.reject(new Error('Recording cancelled'))
    }
  }

  function isRecording(): boolean {
    return recording
  }

  function onLevelSub(cb: (rms: number) => void): Unsubscribe {
    levelSubscribers.add(cb)
    return () => {
      levelSubscribers.delete(cb)
    }
  }

  function onErrorSub(cb: (message: string) => void): Unsubscribe {
    errorSubscribers.add(cb)
    return () => {
      errorSubscribers.delete(cb)
    }
  }

  function dispose(): void {
    ipcMain.removeListener(IPC.REC_READY, onReady)
    ipcMain.removeListener(IPC.REC_WAV, onWav)
    ipcMain.removeListener(IPC.REC_LEVEL, onLevel)
    ipcMain.removeListener(IPC.REC_ERROR, onRecError)
    while (wavWaiters.length > 0) {
      const waiter = wavWaiters.shift()
      waiter?.reject(new Error('AudioRecorder disposed'))
    }
    levelSubscribers.clear()
    errorSubscribers.clear()
  }

  return {
    start,
    stop,
    cancel,
    isRecording,
    onLevel: onLevelSub,
    onError: onErrorSub,
    dispose
  }
}
