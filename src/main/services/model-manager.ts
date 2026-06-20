/**
 * BOL — model-manager.ts (Agent C)
 *
 * Manages the local catalog of ggml Whisper models: enumerating what is
 * installed under `modelsDir`, resolving paths, downloading from the catalog
 * URL with streamed progress, and deleting.
 *
 * Runs in the main process. Uses only Node built-ins (fs / https / http) so it
 * has no native-module dependency and degrades gracefully.
 */

import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  statSync,
  unlinkSync
} from 'node:fs'
import { mkdir, rename, stat, unlink } from 'node:fs/promises'
import * as path from 'node:path'
import * as https from 'node:https'
import * as http from 'node:http'

import type {
  ModelManager,
  WhisperModelInfo,
  WhisperModelId,
  InstalledModel,
  ModelDownloadProgress
} from '@shared/types'
import { MODEL_CATALOG } from '@shared/constants'

/** File name on disk for a given model id, e.g. `ggml-base.en.bin`. */
function fileNameFor(id: WhisperModelId): string {
  return `ggml-${id}.bin`
}

/** Extract the model id from a `ggml-<id>.bin` file name, or null. */
function idFromFileName(name: string): WhisperModelId | null {
  if (!name.startsWith('ggml-') || !name.endsWith('.bin')) return null
  const id = name.slice('ggml-'.length, name.length - '.bin'.length)
  return id.length > 0 ? id : null
}

export function createModelManager(deps: { modelsDir: string }): ModelManager {
  const { modelsDir } = deps

  /** Best-effort async dir creation (used before downloads). */
  async function ensureDir(): Promise<void> {
    try {
      await mkdir(modelsDir, { recursive: true })
    } catch (err) {
      console.error('[model-manager] failed to create modelsDir:', err)
    }
  }

  // Create the directory eagerly so synchronous scans don't error on first run.
  try {
    mkdirSync(modelsDir, { recursive: true })
  } catch {
    /* created lazily later */
  }

  function pathFor(id: WhisperModelId): string {
    return path.join(modelsDir, fileNameFor(id))
  }

  function catalog(): WhisperModelInfo[] {
    return MODEL_CATALOG
  }

  function isInstalled(id: WhisperModelId): boolean {
    try {
      return existsSync(pathFor(id))
    } catch {
      return false
    }
  }

  function getModelPath(id: WhisperModelId): string | null {
    const p = pathFor(id)
    try {
      return existsSync(p) ? p : null
    } catch {
      return null
    }
  }

  function installed(): InstalledModel[] {
    const out: InstalledModel[] = []
    const seen = new Set<WhisperModelId>()
    let names: string[] = []
    try {
      names = readdirSync(modelsDir)
    } catch {
      return out
    }
    for (const name of names) {
      const id = idFromFileName(name)
      if (id == null || seen.has(id)) continue
      const full = path.join(modelsDir, name)
      try {
        const st = statSync(full)
        if (!st.isFile()) continue
        out.push({ id, path: full, sizeBytes: st.size })
        seen.add(id)
      } catch {
        /* skip unreadable entries */
      }
    }
    return out
  }

  function deleteModel(id: WhisperModelId): void {
    const p = pathFor(id)
    try {
      if (existsSync(p)) unlinkSync(p)
      // Also clean up any orphaned .part file from an aborted download.
      const part = `${p}.part`
      if (existsSync(part)) unlinkSync(part)
    } catch (err) {
      console.error(`[model-manager] delete(${id}) failed:`, err)
    }
  }

  /**
   * Stream `url` to `destPart`, following redirects, reporting progress via
   * `onChunk`. Resolves once the response body is fully written.
   */
  function downloadToFile(
    url: string,
    destPart: string,
    onChunk: (received: number, total: number) => void
  ): Promise<{ received: number; total: number }> {
    return new Promise((resolve, reject) => {
      const MAX_REDIRECTS = 8

      const go = (current: string, redirects: number): void => {
        let parsed: URL
        try {
          parsed = new URL(current)
        } catch {
          reject(new Error(`Invalid download URL: ${current}`))
          return
        }
        const client = parsed.protocol === 'http:' ? http : https
        const req = client.get(
          parsed,
          { headers: { 'User-Agent': 'BOL', Accept: '*/*' } },
          (res) => {
            const status = res.statusCode ?? 0

            // Follow redirects (Hugging Face serves model files via a CDN 302).
            if (status >= 300 && status < 400 && res.headers.location) {
              res.resume() // discard body
              if (redirects >= MAX_REDIRECTS) {
                reject(new Error('Too many redirects while downloading model'))
                return
              }
              const next = new URL(res.headers.location, current).toString()
              go(next, redirects + 1)
              return
            }

            if (status !== 200) {
              res.resume()
              reject(new Error(`Download failed with HTTP ${status}`))
              return
            }

            const totalHeader = res.headers['content-length']
            const total =
              typeof totalHeader === 'string' ? parseInt(totalHeader, 10) || 0 : 0
            let received = 0

            const file = createWriteStream(destPart)
            let settled = false

            const fail = (err: Error): void => {
              if (settled) return
              settled = true
              res.destroy()
              file.destroy()
              reject(err)
            }

            res.on('data', (chunk: Buffer) => {
              received += chunk.length
              onChunk(received, total)
            })
            res.on('error', fail)
            file.on('error', fail)
            file.on('finish', () => {
              if (settled) return
              settled = true
              resolve({ received, total })
            })

            res.pipe(file)
          }
        )
        req.on('error', reject)
        // Generous timeout: large models can take a while to start streaming.
        req.setTimeout(60_000, () => {
          req.destroy(new Error('Download request timed out'))
        })
      }

      go(url, 0)
    })
  }

  /** In-flight downloads keyed by model id — prevents concurrent writes to the same .part file. */
  const downloading = new Map<WhisperModelId, Promise<InstalledModel>>()

  async function download(
    id: WhisperModelId,
    onProgress: (p: ModelDownloadProgress) => void
  ): Promise<InstalledModel> {
    const existing = downloading.get(id)
    if (existing) return existing
    const info = MODEL_CATALOG.find((m) => m.id === id)
    if (!info) {
      const error = `Unknown model id: ${id}`
      onProgress({ id, receivedBytes: 0, totalBytes: 0, done: true, error })
      throw new Error(error)
    }

    const doDownload = (async (): Promise<InstalledModel> => {
      await ensureDir()

      const finalPath = pathFor(id)
      const partPath = `${finalPath}.part`

      // Already installed? Report done immediately.
      if (isInstalled(id)) {
        try {
          const st = await stat(finalPath)
          onProgress({ id, receivedBytes: st.size, totalBytes: st.size, done: true })
          return { id, path: finalPath, sizeBytes: st.size }
        } catch {
          /* fall through and re-download */
        }
      }

      // Remove a stale .part file so we always start fresh.
      try {
        if (existsSync(partPath)) await unlink(partPath)
      } catch {
        /* ignore */
      }

      // Throttle progress emissions to avoid flooding IPC.
      let lastEmit = 0
      const emit = (received: number, total: number): void => {
        const now = Date.now()
        if (now - lastEmit < 120) return
        lastEmit = now
        onProgress({ id, receivedBytes: received, totalBytes: total, done: false })
      }

      onProgress({ id, receivedBytes: 0, totalBytes: 0, done: false })

      let result: { received: number; total: number }
      try {
        result = await downloadToFile(info.url, partPath, emit)
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        try {
          if (existsSync(partPath)) await unlink(partPath)
        } catch {
          /* ignore */
        }
        onProgress({ id, receivedBytes: 0, totalBytes: 0, done: true, error: message })
        throw new Error(`Failed to download model "${id}": ${message}`)
      }

      // Atomically move the completed .part into place.
      try {
        await rename(partPath, finalPath)
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        try {
          if (existsSync(partPath)) await unlink(partPath)
        } catch {
          /* ignore */
        }
        onProgress({
          id,
          receivedBytes: result.received,
          totalBytes: result.total,
          done: true,
          error: message
        })
        throw new Error(`Failed to finalize model "${id}": ${message}`)
      }

      let sizeBytes = result.received
      try {
        const st = await stat(finalPath)
        sizeBytes = st.size
      } catch {
        /* keep streamed byte count */
      }

      const totalBytes = result.total > 0 ? result.total : sizeBytes
      onProgress({ id, receivedBytes: sizeBytes, totalBytes, done: true })

      return { id, path: finalPath, sizeBytes }
    })()

    downloading.set(id, doDownload)
    try {
      return await doDownload
    } finally {
      downloading.delete(id)
    }
  }

  function assertInstalled(id: WhisperModelId): void {
    if (!isInstalled(id)) {
      throw new Error(`Model not installed: ${id}`)
    }
  }

  return {
    catalog,
    installed,
    isInstalled,
    assertInstalled,
    getModelPath,
    download,
    delete: deleteModel
  }
}
