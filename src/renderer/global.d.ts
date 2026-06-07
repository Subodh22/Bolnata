/// <reference types="vite/client" />

import type { BOLBridge, RecorderBridge, HudBridge } from '@shared/ipc-channels'

declare global {
  interface Window {
    /** Exposed by settings-preload.ts (settings window). */
    echotype: BOLBridge
    /** Exposed by recorder-preload.ts (hidden recorder window). */
    recorder: RecorderBridge
    /** Exposed by hud-preload.ts (HUD overlay window). */
    hud: HudBridge
  }
}

export {}
