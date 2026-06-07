/**
 * BOL — pcm-worklet.js (AudioWorklet scope).
 *
 * Authored as plain JS (NOT .ts) and loaded by recorder.ts via a `?raw` import
 * + Blob URL. This deliberately avoids Vite's `new URL('./x.ts', import.meta.url)`
 * path, which inlines a `.ts` file as a `data:video/mp2t` URL of untranspiled
 * TypeScript that `audioWorklet.addModule()` cannot parse.
 *
 * Runs inside the AudioWorkletGlobalScope (no DOM/window). Receives raw mono
 * Float32 frames on the realtime audio thread and posts a *copy* of each frame
 * back to recorder.ts. The engine recycles the input buffer between calls, so
 * copying (`.slice(0)`) before transfer is mandatory.
 */
class PcmWorklet extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0]
    if (input && input.length > 0) {
      const channel = input[0]
      if (channel && channel.length > 0) {
        const copy = channel.slice(0)
        // Transfer the buffer to avoid a structured-clone copy on postMessage.
        this.port.postMessage(copy, [copy.buffer])
      }
    }
    // Keep the processor alive until the node is disconnected / GC'd.
    return true
  }
}

registerProcessor('pcm-worklet', PcmWorklet)
