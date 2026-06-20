import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '@shared/ipc-channels'
import type { RecorderBridge } from '@shared/ipc-channels'
import type { AudioCaptureOptions, RecordedAudio } from '@shared/types'

const bridge: RecorderBridge = {
  onStart(cb: (opts: AudioCaptureOptions) => void) {
    const handler = (_e: Electron.IpcRendererEvent, opts: AudioCaptureOptions): void => cb(opts)
    ipcRenderer.on(IPC.REC_START, handler)
    return () => { ipcRenderer.removeListener(IPC.REC_START, handler) }
  },
  onStop(cb: () => void) {
    const handler = (): void => cb()
    ipcRenderer.on(IPC.REC_STOP, handler)
    return () => { ipcRenderer.removeListener(IPC.REC_STOP, handler) }
  },
  onCancel(cb: () => void) {
    const handler = (): void => cb()
    ipcRenderer.on(IPC.REC_CANCEL, handler)
    return () => { ipcRenderer.removeListener(IPC.REC_CANCEL, handler) }
  },
  sendReady() {
    ipcRenderer.send(IPC.REC_READY)
  },
  sendWav(audio: RecordedAudio) {
    ipcRenderer.send(IPC.REC_WAV, audio)
  },
  sendLevel(rms: number) {
    ipcRenderer.send(IPC.REC_LEVEL, { rms })
  },
  sendError(message: string) {
    ipcRenderer.send(IPC.REC_ERROR, { message })
  }
}

contextBridge.exposeInMainWorld('recorder', bridge)
