/**
 * BOL — settings window root component.
 *
 * A two-pane shell: a fixed left sidebar with tab navigation and a scrollable
 * right content area that renders the active tab. On mount it loads all data
 * (`loadAll`) and wires up live push subscriptions (`init`). It also reflects
 * the user's chosen theme by toggling the `dark` class on <html> (Tailwind is
 * configured with `darkMode: 'class'`); `'system'` follows the OS preference.
 *
 * No Node / Electron imports — DOM + the store/api only.
 */

import React, { Component, useEffect, useState } from 'react'

import type { Theme } from '@shared/types'
import { useSettingsStore } from './store'
import { api } from './api'
import { Icon, type IconName } from './icons'
import { Logo } from './Logo'

import { GeneralTab } from './tabs/GeneralTab'
import { ShortcutsTab } from './tabs/ShortcutsTab'
import { AudioTab } from './tabs/AudioTab'
import { ModesTab } from './tabs/ModesTab'
import { DictionaryTab } from './tabs/DictionaryTab'
import { ModelsTab } from './tabs/ModelsTab'
import { HistoryTab } from './tabs/HistoryTab'
import { PermissionsTab } from './tabs/PermissionsTab'
import { AccountTab } from './tabs/AccountTab'

type TabId =
  | 'general'
  | 'shortcuts'
  | 'audio'
  | 'modes'
  | 'dictionary'
  | 'models'
  | 'history'
  | 'permissions'
  | 'account'

interface TabDef {
  id: TabId
  label: string
  icon: IconName
}

const TABS: readonly TabDef[] = [
  { id: 'general', label: 'General', icon: 'general' },
  { id: 'shortcuts', label: 'Shortcuts', icon: 'shortcuts' },
  { id: 'audio', label: 'Audio', icon: 'audio' },
  { id: 'modes', label: 'Modes', icon: 'modes' },
  { id: 'dictionary', label: 'Dictionary', icon: 'dictionary' },
  { id: 'models', label: 'Models', icon: 'models' },
  { id: 'history', label: 'History', icon: 'history' },
  { id: 'permissions', label: 'Permissions', icon: 'permissions' },
  { id: 'account', label: 'Account', icon: 'account' }
]

/** Apply the chosen theme by toggling the `dark` class on <html>. */
function applyTheme(theme: Theme): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const prefersDark =
    theme === 'dark' ||
    (theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: dark)').matches)
  root.classList.toggle('dark', Boolean(prefersDark))
}

export function App(): JSX.Element {
  const [active, setActive] = useState<TabId>('general')
  const [version, setVersion] = useState('v0.1.0')

  const loadAll = useSettingsStore((s) => s.loadAll)
  const init = useSettingsStore((s) => s.init)
  const loading = useSettingsStore((s) => s.loading)
  const error = useSettingsStore((s) => s.error)
  const clearError = useSettingsStore((s) => s.clearError)
  const theme = useSettingsStore((s) => s.settings?.general.theme ?? 'system')

  // Load data + subscribe to live updates once on mount.
  useEffect(() => {
    void loadAll()
    void api.app.version().then((v) => setVersion(`v${v}`)).catch(() => {})
    const unsub = init()
    const unsubNav = api.app.onNavigate((tab) => {
      const lower = tab.toLowerCase() as TabId
      if (TABS.some((t) => t.id === lower)) setActive(lower)
    })
    return () => {
      unsub()
      unsubNav()
    }
  }, [loadAll, init])

  // Reflect the chosen theme; when 'system', also follow live OS changes.
  useEffect(() => {
    applyTheme(theme)
    if (theme !== 'system' || typeof window === 'undefined' || !window.matchMedia) {
      return undefined
    }
    const mql = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (): void => applyTheme('system')
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [theme])

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-cream text-stone-900 dark:bg-stone-950 dark:text-stone-100">
      <Sidebar active={active} onSelect={setActive} version={version} />

      <main className="flex flex-1 flex-col overflow-hidden">
        {/* Draggable title-bar strip (the window has no native title bar). */}
        <div className="drag h-11 shrink-0" />

        <div className="scrollbar-thin relative flex-1 overflow-y-auto">
          {error && <ErrorBanner message={error} onDismiss={clearError} />}

          <div className="mx-auto w-full max-w-3xl px-10 pb-16 pt-2">
            {loading && (
              <div className="mb-4 text-xs font-medium text-stone-400">Loading…</div>
            )}
            <ErrorBoundary>
              <TabContent active={active} />
            </ErrorBoundary>
          </div>
        </div>
      </main>
    </div>
  )
}

function Sidebar({
  active,
  onSelect,
  version
}: {
  active: TabId
  onSelect: (id: TabId) => void
  version: string
}): JSX.Element {
  return (
    <aside className="flex h-full w-56 shrink-0 select-none flex-col border-r border-cream-200 bg-cream-50 dark:border-stone-800 dark:bg-stone-900">
      {/* Brand + draggable region. Top padding clears the macOS traffic lights. */}
      <div className="drag flex items-center gap-2.5 px-4 pb-4 pt-9">
        <Logo className="h-9 w-9 shrink-0" />
        <div className="leading-none">
          <div className="text-[15px] font-semibold tracking-tight text-stone-900 dark:text-cream-100">
            BOL
          </div>
          <div className="mt-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-gold-600 dark:text-gold">
            Dictation
          </div>
        </div>
      </div>

      <nav className="scrollbar-thin flex-1 space-y-0.5 overflow-y-auto px-2.5 pb-2">
        {TABS.map((tab) => {
          const isActive = tab.id === active
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelect(tab.id)}
              className={[
                'group flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                isActive
                  ? 'bg-brand/10 text-brand dark:bg-brand/25 dark:text-cream-100'
                  : 'text-stone-600 hover:bg-cream-100 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800/70 dark:hover:text-stone-100'
              ].join(' ')}
              aria-current={isActive ? 'page' : undefined}
            >
              <Icon
                name={tab.icon}
                className={[
                  'h-[18px] w-[18px] shrink-0 transition-colors',
                  isActive
                    ? 'text-brand dark:text-gold'
                    : 'text-stone-400 group-hover:text-stone-600 dark:text-stone-500 dark:group-hover:text-stone-300'
                ].join(' ')}
              />
              <span>{tab.label}</span>
            </button>
          )
        })}
      </nav>

      <div className="border-t border-cream-200 px-5 py-3.5 text-[11px] font-medium leading-tight text-stone-400 dark:border-stone-800/80 dark:text-stone-600">
        Local-only · {version}
      </div>
    </aside>
  )
}

function TabContent({ active }: { active: TabId }): JSX.Element {
  switch (active) {
    case 'general':
      return <GeneralTab />
    case 'shortcuts':
      return <ShortcutsTab />
    case 'audio':
      return <AudioTab />
    case 'modes':
      return <ModesTab />
    case 'dictionary':
      return <DictionaryTab />
    case 'models':
      return <ModelsTab />
    case 'history':
      return <HistoryTab />
    case 'permissions':
      return <PermissionsTab />
    case 'account':
      return <AccountTab />
    default:
      return <GeneralTab />
  }
}

class ErrorBoundary extends Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }

  render(): React.ReactNode {
    if (this.state.error) {
      return (
        <div className="flex flex-col items-center justify-center gap-4 py-16 text-center">
          <h2 className="text-lg font-semibold text-red-600 dark:text-red-400">
            Something went wrong
          </h2>
          <p className="max-w-md text-sm text-stone-600 dark:text-stone-400">
            {this.state.error.message}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand/90"
          >
            Reload
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

function ErrorBanner({
  message,
  onDismiss
}: {
  message: string
  onDismiss: () => void
}): JSX.Element {
  return (
    <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-red-200 bg-red-50 px-8 py-3 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200">
      <span className="truncate">{message}</span>
      <button
        type="button"
        onClick={onDismiss}
        className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-100 dark:text-red-200 dark:hover:bg-red-900/40"
      >
        Dismiss
      </button>
    </div>
  )
}
