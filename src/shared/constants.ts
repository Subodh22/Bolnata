/**
 * BOL — shared constants: default settings, the Whisper model catalog,
 * and built-in dictation modes. Pure data, safe to import from any process.
 */

import type { AppSettings, DictationMode, WhisperModelInfo } from './types'

export const APP_NAME = 'BOL'

/**
 * Default browser-URL substrings that force the `'type'` insertion strategy.
 * claude.ai's ProseMirror composer drops synthetic clipboard pastes but accepts
 * synthesized keystrokes, so we type into it instead of pasting.
 */
export const DEFAULT_TYPE_URL_PATTERNS = ['claude.ai']

/** Hugging Face host for ggml Whisper models (whisper.cpp format). */
const HF = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main'

/**
 * Catalog of downloadable ggml Whisper models. Sizes are approximate.
 * `.en` models are English-only (smaller/faster); the rest are multilingual.
 */
export const MODEL_CATALOG: WhisperModelInfo[] = [
  {
    id: 'tiny.en',
    label: 'Tiny (English)',
    sizeMB: 75,
    speed: 'fastest',
    accuracy: 'low',
    multilingual: false,
    url: `${HF}/ggml-tiny.en.bin`
  },
  {
    id: 'base.en',
    label: 'Base (English)',
    sizeMB: 142,
    speed: 'fast',
    accuracy: 'medium',
    multilingual: false,
    url: `${HF}/ggml-base.en.bin`
  },
  {
    id: 'small.en',
    label: 'Small (English)',
    sizeMB: 466,
    speed: 'balanced',
    accuracy: 'high',
    multilingual: false,
    url: `${HF}/ggml-small.en.bin`
  },
  {
    id: 'base',
    label: 'Base (Multilingual)',
    sizeMB: 142,
    speed: 'fast',
    accuracy: 'medium',
    multilingual: true,
    url: `${HF}/ggml-base.bin`
  },
  {
    id: 'small',
    label: 'Small (Multilingual)',
    sizeMB: 466,
    speed: 'balanced',
    accuracy: 'high',
    multilingual: true,
    url: `${HF}/ggml-small.bin`
  },
  {
    id: 'large-v3-turbo',
    label: 'Large v3 Turbo (Multilingual)',
    sizeMB: 1620,
    speed: 'slow',
    accuracy: 'highest',
    multilingual: true,
    url: `${HF}/ggml-large-v3-turbo.bin`
  },
  {
    id: 'large-v3',
    label: 'Large v3 (Multilingual)',
    sizeMB: 3100,
    speed: 'slowest',
    accuracy: 'highest',
    multilingual: true,
    url: `${HF}/ggml-large-v3.bin`
  }
]

export const DEFAULT_MODE_ID = 'general'

export const DEFAULT_MODES: DictationMode[] = [
  {
    id: 'general',
    name: 'General',
    model: 'base.en',
    language: 'en',
    insertStrategy: 'paste'
  },
  {
    id: 'code',
    name: 'Code',
    model: 'base.en',
    language: 'en',
    insertStrategy: 'paste'
  }
]

export const DEFAULT_SETTINGS: AppSettings = {
  general: {
    launchAtLogin: false,
    startHidden: true,
    defaultLanguage: 'en',
    defaultMode: DEFAULT_MODE_ID,
    theme: 'light',
    onboardingCompleted: false
  },
  hotkeys: {
    pttKey: 'F8',
    toggleAccelerator: 'CommandOrControl+Shift+D',
    cancelKey: 'Escape',
    mode: 'pushToTalk'
  },
  audio: {
    deviceId: undefined,
    soundCues: true,
    cueVolume: 0.5,
    muteOthers: false
  },
  insert: {
    strategy: 'paste',
    restoreDelayMs: 250,
    typeUrlPatterns: [...DEFAULT_TYPE_URL_PATTERNS]
  },
  models: {
    defaultModel: 'base.en',
    keepWarmMs: 60_000
  },
  history: {
    enabled: true,
    storeAudio: false,
    maxDays: undefined,
    maxEntries: 1000,
    excludedApps: []
  },
  hud: {
    show: true,
    position: null,
    showWaveform: true
  }
}

/** Target sample rate for Whisper input (Hz). */
export const WHISPER_SAMPLE_RATE = 16_000

/** Recommended clipboard-restore delay window (ms) after a synthetic paste. */
export const DEFAULT_RESTORE_DELAY_MS = 250
