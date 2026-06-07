import Store from 'electron-store'
import { randomUUID } from 'node:crypto'
import type { DictationMode, PerAppRule } from '@shared/types'
import { DEFAULT_MODES } from '@shared/constants'

export interface ModesStore {
  listModes(): DictationMode[]
  upsertMode(m: DictationMode): DictationMode
  deleteMode(id: string): void
  getRules(): PerAppRule[]
  setRules(rules: PerAppRule[]): void
}

interface Schema {
  modes: DictationMode[]
  rules: PerAppRule[]
}

/**
 * Persists user dictation modes and per-app activation rules. Owned by the
 * integration layer (not a leaf module) since several services read from it.
 */
export function createModesStore(): ModesStore {
  const store = new Store<Schema>({
    name: 'modes',
    defaults: { modes: DEFAULT_MODES, rules: [] }
  })

  return {
    listModes() {
      const modes = store.get('modes')
      return modes && modes.length ? modes : DEFAULT_MODES
    },
    upsertMode(m: DictationMode) {
      const modes = store.get('modes') ?? []
      const id = m.id || randomUUID()
      const next = { ...m, id }
      const idx = modes.findIndex((x) => x.id === id)
      if (idx >= 0) modes[idx] = next
      else modes.push(next)
      store.set('modes', modes)
      return next
    },
    deleteMode(id: string) {
      store.set(
        'modes',
        (store.get('modes') ?? []).filter((m) => m.id !== id)
      )
    },
    getRules() {
      return store.get('rules') ?? []
    },
    setRules(rules: PerAppRule[]) {
      store.set('rules', rules)
    }
  }
}
