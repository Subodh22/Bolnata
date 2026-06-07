import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '@shared/ipc-channels'
import type { HudBridge } from '@shared/ipc-channels'
import type { HudState } from '@shared/types'

const bridge: HudBridge = {
  onState(cb: (s: HudState) => void) {
    const listener = (_e: unknown, s: HudState) => cb(s)
    ipcRenderer.on(IPC.HUD_STATE, listener)
    return () => ipcRenderer.removeListener(IPC.HUD_STATE, listener)
  }
}

contextBridge.exposeInMainWorld('hud', bridge)
