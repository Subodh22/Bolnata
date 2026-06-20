/**
 * BOL — dictation history store (main process).
 *
 * Backed by better-sqlite3 at `deps.dbPath`. The module is lazily required and
 * wrapped in try/catch: if the native binary fails to load (missing/ABI
 * mismatch), we transparently fall back to an in-memory array-backed store that
 * implements the exact same `HistoryStore` interface so the app keeps running.
 *
 * Search uses an FTS5 virtual table (kept in sync via triggers) when FTS5 is
 * available in the compiled SQLite; otherwise it degrades to a LIKE filter.
 */

import { randomUUID } from 'node:crypto'

import type {
  HistoryEntry,
  HistoryQuery,
  HistoryStore,
  RetentionPolicy
} from '@shared/types'

const DEFAULT_LIMIT = 100

/** Count words in a transcript (whitespace-delimited, trimmed). */
function countWords(text: string): number {
  const trimmed = text.trim()
  if (!trimmed) return 0
  return trimmed.split(/\s+/).length
}

/** Normalize a row from sqlite into a typed HistoryEntry. */
function rowToEntry(row: Record<string, unknown>): HistoryEntry {
  return {
    id: String(row.id),
    ts: Number(row.ts),
    app: row.app === null || row.app === undefined ? null : String(row.app),
    mode: String(row.mode ?? ''),
    language: String(row.language ?? ''),
    text: String(row.text ?? ''),
    durationMs: Number(row.durationMs ?? 0),
    wordCount: Number(row.wordCount ?? 0),
    audioPath:
      row.audioPath === null || row.audioPath === undefined
        ? undefined
        : String(row.audioPath)
  }
}

/* ------------------------------------------------------------------ *\
   In-memory fallback (used when better-sqlite3 cannot be loaded)
\* ------------------------------------------------------------------ */

function createInMemoryHistoryStore(): HistoryStore {
  const rows: HistoryEntry[] = []

  function append(e: Omit<HistoryEntry, 'id'>): HistoryEntry {
    const entry: HistoryEntry = {
      ...e,
      id: randomUUID(),
      app: e.app ?? null,
      wordCount: e.wordCount && e.wordCount > 0 ? e.wordCount : countWords(e.text)
    }
    rows.push(entry)
    return entry
  }

  function query(q: HistoryQuery): HistoryEntry[] {
    const text = q.text?.trim().toLowerCase()
    let result = rows.filter((r) => {
      if (text && !r.text.toLowerCase().includes(text)) return false
      if (q.app !== undefined && (r.app ?? '') !== q.app) return false
      if (q.from !== undefined && r.ts < q.from) return false
      if (q.to !== undefined && r.ts > q.to) return false
      return true
    })
    result = result.sort((a, b) => b.ts - a.ts)
    const offset = q.offset && q.offset > 0 ? q.offset : 0
    const limit = q.limit && q.limit > 0 ? q.limit : DEFAULT_LIMIT
    return result.slice(offset, offset + limit).map((r) => ({ ...r }))
  }

  function get(id: string): HistoryEntry | null {
    const found = rows.find((r) => r.id === id)
    return found ? { ...found } : null
  }

  function remove(id: string): void {
    const idx = rows.findIndex((r) => r.id === id)
    if (idx !== -1) rows.splice(idx, 1)
  }

  function clear(): void {
    rows.length = 0
  }

  function applyRetention(policy: RetentionPolicy): void {
    if (policy.maxDays !== undefined && policy.maxDays > 0) {
      const cutoff = Date.now() - policy.maxDays * 24 * 60 * 60 * 1000
      for (let i = rows.length - 1; i >= 0; i--) {
        if (rows[i].ts < cutoff) rows.splice(i, 1)
      }
    }
    if (policy.maxEntries !== undefined && policy.maxEntries >= 0) {
      if (rows.length > policy.maxEntries) {
        // keep the newest `maxEntries`
        rows.sort((a, b) => b.ts - a.ts)
        rows.splice(policy.maxEntries)
      }
    }
  }

  function close(): void {
    /* nothing to release */
  }

  return { append, query, get, delete: remove, clear, applyRetention, close }
}

/* ------------------------------------------------------------------ *\
   SQLite-backed implementation
\* ------------------------------------------------------------------ */

// Minimal structural types for the bits of better-sqlite3 we use, so this file
// typechecks even though the module is required lazily.
interface SqliteStatement {
  run(...params: unknown[]): { changes: number }
  get(...params: unknown[]): unknown
  all(...params: unknown[]): unknown[]
}
interface SqliteDatabase {
  prepare(sql: string): SqliteStatement
  exec(sql: string): void
  pragma(source: string): unknown
  close(): void
}
type SqliteConstructor = new (path: string, options?: unknown) => SqliteDatabase

function loadBetterSqlite3(): SqliteConstructor | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('better-sqlite3') as unknown
    const ctor =
      (mod as { default?: unknown }).default ?? mod
    return ctor as SqliteConstructor
  } catch (err) {
    console.warn(
      '[history-store] better-sqlite3 unavailable, using in-memory fallback:',
      err instanceof Error ? err.message : err
    )
    return null
  }
}

/** Probe whether the compiled SQLite supports FTS5 (read-only check). */
function detectFts5(db: SqliteDatabase): boolean {
  try {
    const rows = db.pragma('compile_options') as Array<{ compile_option: string }>
    return rows.some((r) => r.compile_option === 'ENABLE_FTS5')
  } catch {
    return false
  }
}

/** Escape a user string into a single FTS5 phrase token. */
function toFtsMatch(text: string): string {
  // Wrap the whole query in double quotes as a phrase, escaping embedded quotes,
  // and append a prefix wildcard on the last token for incremental matching.
  const cleaned = text.replace(/"/g, '""').trim()
  if (!cleaned) return '""'
  return `"${cleaned}"*`
}

function createSqliteHistoryStore(
  Ctor: SqliteConstructor,
  dbPath: string
): HistoryStore | null {
  let db: SqliteDatabase
  try {
    db = new Ctor(dbPath)
    db.pragma('journal_mode = WAL')
  } catch (err) {
    console.warn(
      '[history-store] failed to open sqlite db, falling back to memory:',
      err instanceof Error ? err.message : err
    )
    return null
  }

  const hasFts5 = detectFts5(db)

  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS history (
        id TEXT PRIMARY KEY,
        ts INTEGER NOT NULL,
        app TEXT,
        mode TEXT,
        language TEXT,
        text TEXT,
        durationMs INTEGER,
        wordCount INTEGER,
        audioPath TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_history_ts ON history(ts DESC);
      CREATE INDEX IF NOT EXISTS idx_history_app ON history(app);
    `)

    if (hasFts5) {
      // External-content FTS5 table mirroring history.text, kept in sync via
      // triggers. `content_rowid` links to history.rowid.
      db.exec(`
        CREATE VIRTUAL TABLE IF NOT EXISTS history_fts USING fts5(
          text,
          content='history',
          content_rowid='rowid'
        );

        CREATE TRIGGER IF NOT EXISTS history_ai AFTER INSERT ON history BEGIN
          INSERT INTO history_fts(rowid, text) VALUES (new.rowid, new.text);
        END;

        CREATE TRIGGER IF NOT EXISTS history_ad AFTER DELETE ON history BEGIN
          INSERT INTO history_fts(history_fts, rowid, text)
          VALUES ('delete', old.rowid, old.text);
        END;

        CREATE TRIGGER IF NOT EXISTS history_au AFTER UPDATE ON history BEGIN
          INSERT INTO history_fts(history_fts, rowid, text)
          VALUES ('delete', old.rowid, old.text);
          INSERT INTO history_fts(rowid, text) VALUES (new.rowid, new.text);
        END;
      `)
    }
  } catch (err) {
    console.warn(
      '[history-store] failed to initialize schema, falling back to memory:',
      err instanceof Error ? err.message : err
    )
    try {
      db.close()
    } catch {
      /* ignore */
    }
    return null
  }

  const insertStmt = db.prepare(`
    INSERT INTO history
      (id, ts, app, mode, language, text, durationMs, wordCount, audioPath)
    VALUES
      (@id, @ts, @app, @mode, @language, @text, @durationMs, @wordCount, @audioPath)
  `)
  const getStmt = db.prepare('SELECT * FROM history WHERE id = ?')
  const deleteStmt = db.prepare('DELETE FROM history WHERE id = ?')
  const clearStmt = db.prepare('DELETE FROM history')

  function append(e: Omit<HistoryEntry, 'id'>): HistoryEntry {
    const entry: HistoryEntry = {
      ...e,
      id: randomUUID(),
      app: e.app ?? null,
      wordCount: e.wordCount && e.wordCount > 0 ? e.wordCount : countWords(e.text)
    }
    insertStmt.run({
      id: entry.id,
      ts: entry.ts,
      app: entry.app,
      mode: entry.mode,
      language: entry.language,
      text: entry.text,
      durationMs: entry.durationMs,
      wordCount: entry.wordCount,
      audioPath: entry.audioPath ?? null
    })
    return entry
  }

  function query(q: HistoryQuery): HistoryEntry[] {
    const where: string[] = []
    const params: unknown[] = []
    let joinFts = ''

    const searchText = q.text?.trim()
    if (searchText) {
      if (hasFts5) {
        joinFts =
          'JOIN history_fts ON history_fts.rowid = history.rowid'
        where.push('history_fts MATCH ?')
        params.push(toFtsMatch(searchText))
      } else {
        where.push('history.text LIKE ? ESCAPE \'\\\'')
        const escaped = searchText.replace(/[\\%_]/g, '\\$&')
        params.push(`%${escaped}%`)
      }
    }

    if (q.app !== undefined) {
      where.push('history.app IS ?')
      params.push(q.app)
    }
    if (q.from !== undefined) {
      where.push('history.ts >= ?')
      params.push(q.from)
    }
    if (q.to !== undefined) {
      where.push('history.ts <= ?')
      params.push(q.to)
    }

    const limit = q.limit && q.limit > 0 ? q.limit : DEFAULT_LIMIT
    const offset = q.offset && q.offset > 0 ? q.offset : 0
    params.push(limit, offset)

    const sql = `
      SELECT history.* FROM history
      ${joinFts}
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY history.ts DESC
      LIMIT ? OFFSET ?
    `

    try {
      const stmt = db.prepare(sql)
      const out = stmt.all(...params) as Record<string, unknown>[]
      return out.map(rowToEntry)
    } catch (err) {
      console.error('[history-store] query failed:', err)
      return []
    }
  }

  function get(id: string): HistoryEntry | null {
    const row = getStmt.get(id) as Record<string, unknown> | undefined
    return row ? rowToEntry(row) : null
  }

  function remove(id: string): void {
    try {
      deleteStmt.run(id)
    } catch (err) {
      console.error('[history-store] delete failed:', err)
    }
  }

  function clear(): void {
    try {
      clearStmt.run()
    } catch (err) {
      console.error('[history-store] clear failed:', err)
    }
  }

  function applyRetention(policy: RetentionPolicy): void {
    try {
      if (policy.maxDays !== undefined && policy.maxDays > 0) {
        const cutoff = Date.now() - policy.maxDays * 24 * 60 * 60 * 1000
        db.prepare('DELETE FROM history WHERE ts < ?').run(cutoff)
      }
      if (policy.maxEntries !== undefined && policy.maxEntries >= 0) {
        // Keep the newest `maxEntries` rows, delete the rest.
        db.prepare(
          `DELETE FROM history WHERE id IN (
             SELECT id FROM history ORDER BY ts DESC LIMIT -1 OFFSET ?
           )`
        ).run(policy.maxEntries)
      }
    } catch (err) {
      console.error('[history-store] retention failed:', err)
    }
  }

  function close(): void {
    try {
      db.close()
    } catch (err) {
      console.error('[history-store] close failed:', err)
    }
  }

  return { append, query, get, delete: remove, clear, applyRetention, close }
}

export function createHistoryStore(deps: { dbPath: string }): HistoryStore {
  const Ctor = loadBetterSqlite3()
  if (Ctor) {
    const sqliteStore = createSqliteHistoryStore(Ctor, deps.dbPath)
    if (sqliteStore) return sqliteStore
  }
  console.warn('[history-store] using in-memory history (data will not persist)')
  return createInMemoryHistoryStore()
}
