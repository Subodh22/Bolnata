/**
 * BOL — Models settings tab.
 *
 * A table of the Whisper model catalog. Each row shows size, speed, accuracy,
 * and language coverage, plus an installed badge and the current default. While
 * a download is in flight the Download button is replaced by a live progress
 * bar fed from `downloadProgress` (pushed via models:progress). Installed models
 * can be set as the default or deleted.
 */

import React from 'react'

import type { WhisperModelInfo, InstalledModel, ModelDownloadProgress } from '@shared/types'
import { useSettingsStore } from '../store'
import { TabHeading } from './GeneralTab'

function formatMB(mb: number): string {
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`
  return `${Math.round(mb)} MB`
}

function progressPct(p: ModelDownloadProgress): number {
  if (p.totalBytes <= 0) return 0
  return Math.max(0, Math.min(100, Math.round((p.receivedBytes / p.totalBytes) * 100)))
}

export function ModelsTab(): JSX.Element {
  const catalog = useSettingsStore((s) => s.catalog)
  const installed = useSettingsStore((s) => s.installed)
  const downloadProgress = useSettingsStore((s) => s.downloadProgress)
  const defaultModel = useSettingsStore((s) => s.settings?.models.defaultModel)
  const downloadModel = useSettingsStore((s) => s.downloadModel)
  const deleteModel = useSettingsStore((s) => s.deleteModel)
  const selectModel = useSettingsStore((s) => s.selectModel)

  const installedIds = new Set(installed.map((m) => m.id))

  return (
    <div className="space-y-8">
      <TabHeading
        title="Models"
        subtitle="Download Whisper models locally. Larger models are more accurate but slower."
      />

      <div className="overflow-hidden rounded-xl border border-stone-200 dark:border-stone-800">
        <table className="w-full text-left text-sm">
          <thead className="bg-stone-50 text-xs uppercase tracking-wider text-stone-500 dark:bg-stone-900 dark:text-stone-400">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">Model</th>
              <th scope="col" className="px-4 py-3 font-medium">Size</th>
              <th scope="col" className="px-4 py-3 font-medium">Speed</th>
              <th scope="col" className="px-4 py-3 font-medium">Accuracy</th>
              <th scope="col" className="px-4 py-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-200 dark:divide-stone-800">
            {catalog.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-stone-500 dark:text-stone-400">
                  No models in catalog.
                </td>
              </tr>
            )}
            {catalog.map((model) => (
              <ModelRow
                key={model.id}
                model={model}
                installed={installed.find((m) => m.id === model.id) ?? null}
                isInstalled={installedIds.has(model.id)}
                isDefault={defaultModel === model.id}
                progress={downloadProgress[model.id]}
                onDownload={() => void downloadModel(model.id)}
                onDelete={() => void deleteModel(model.id)}
                onSelect={() => void selectModel(model.id)}
              />
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-stone-500 dark:text-stone-400">
        Models are stored on this device. English-only (.en) models are smaller and faster but
        only transcribe English.
      </p>
    </div>
  )
}

function ModelRow({
  model,
  installed,
  isInstalled,
  isDefault,
  progress,
  onDownload,
  onDelete,
  onSelect
}: {
  model: WhisperModelInfo
  installed: InstalledModel | null
  isInstalled: boolean
  isDefault: boolean
  progress: ModelDownloadProgress | undefined
  onDownload: () => void
  onDelete: () => void
  onSelect: () => void
}): JSX.Element {
  const downloading = Boolean(progress) && !progress?.done
  const failed = Boolean(progress?.error)

  return (
    <tr className="bg-white align-middle dark:bg-stone-900/40">
      <td className="px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="font-medium">{model.label}</span>
          {isInstalled && (
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
              Installed
            </span>
          )}
          {isDefault && (
            <span className="rounded-full bg-brand/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-brand">
              Default
            </span>
          )}
        </div>
        <div className="text-xs text-stone-400">
          {model.multilingual ? 'Multilingual' : 'English only'}
          {installed && ` · ${formatMB(installed.sizeBytes / (1024 * 1024))} on disk`}
        </div>
      </td>
      <td className="px-4 py-3 tabular-nums text-stone-500 dark:text-stone-400">
        {formatMB(model.sizeMB)}
      </td>
      <td className="px-4 py-3 capitalize text-stone-500 dark:text-stone-400">{model.speed}</td>
      <td className="px-4 py-3 capitalize text-stone-500 dark:text-stone-400">{model.accuracy}</td>
      <td className="px-4 py-3">
        <div className="flex items-center justify-end gap-2">
          {downloading ? (
            <DownloadProgress progress={progress!} />
          ) : isInstalled ? (
            <>
              {!isDefault && (
                <button
                  type="button"
                  onClick={onSelect}
                  className="rounded-md border border-stone-300 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"
                >
                  Set default
                </button>
              )}
              <button
                type="button"
                onClick={onDelete}
                className="rounded-md px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
              >
                Delete
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onDownload}
              disabled={downloading}
              className="rounded-md bg-brand px-3 py-1 text-xs font-medium text-white hover:bg-brand/90 disabled:opacity-50"
            >
              {failed ? 'Retry' : 'Download'}
            </button>
          )}
        </div>
        {failed && !downloading && (
          <div className="mt-1 text-right text-[11px] text-red-500">{progress?.error}</div>
        )}
      </td>
    </tr>
  )
}

function DownloadProgress({ progress }: { progress: ModelDownloadProgress }): JSX.Element {
  const pct = progressPct(progress)
  const known = progress.totalBytes > 0
  return (
    <div className="flex w-40 items-center gap-2">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-700">
        <div
          className={[
            'h-full rounded-full bg-brand transition-[width] duration-150',
            known ? '' : 'animate-pulse'
          ].join(' ')}
          style={{ width: known ? `${pct}%` : '40%' }}
        />
      </div>
      <span className="w-9 text-right text-[11px] tabular-nums text-stone-500 dark:text-stone-400">
        {known ? `${pct}%` : '…'}
      </span>
    </div>
  )
}
