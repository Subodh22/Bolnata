import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '@shared/ipc-channels'
import type { RecorderBridge } from '@shared/ipc-channels'
import type { AudioCaptureOptions, RecordedAudio } from '@shared/types'

const bridge: RecorderBridge = {
  onStart(cb: (opts: AudioCaptureOptions) => void) {
    ipcRenderer.on(IPC.REC_START, (_e, opts: AudioCaptureOptions) => cb(opts))
  },
  onStop(cb: () => void) {
    ipcRenderer.on(IPC.REC_STOP, () => cb())
  },
  onCancel(cb: () => void) {
    ipcRenderer.on(IPC.REC_CANCEL, () => cb())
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
