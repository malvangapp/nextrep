import { useSyncExternalStore } from 'react'
import { api, ApiError } from './api'
import { db, remoteTransaction, setLocalChangeListener, SYNC_TABLES, type SyncMeta, type SyncTable } from './db'

/**
 * Local-first sync: the app always reads/writes IndexedDB. This pushes dirty
 * records + deletes to the server and pulls everything changed since the last
 * cursor. Conflicts: last write wins (by updatedAt).
 */

interface Change {
  table: SyncTable
  id: string
  data: (SyncMeta & { id: string }) | null
  deleted: boolean
  updatedAt: number
}

export interface SyncStatus {
  state: 'idle' | 'syncing' | 'offline' | 'error' | 'unauthorized'
  lastSync?: number
  pending: number
  error?: string
}

const BATCH = 400

let status: SyncStatus = { state: 'idle', pending: 0 }
const listeners = new Set<() => void>()
function setStatus(patch: Partial<SyncStatus>) {
  status = { ...status, ...patch }
  listeners.forEach((l) => l())
}

export function useSyncStatus() {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l) },
    () => status,
  )
}

let onUnauthorized = () => {}
let timer: ReturnType<typeof setTimeout> | undefined
let running: Promise<void> | null = null
let again = false

export function scheduleSync(delay = 2000) {
  clearTimeout(timer)
  timer = setTimeout(() => void syncNow(), delay)
}

export async function syncNow(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    setStatus({ state: 'syncing' })
    try {
      do {
        again = false
        await syncRound()
      } while (again)
      setStatus({ state: 'idle', lastSync: Date.now(), error: undefined })
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setStatus({ state: 'unauthorized' })
        onUnauthorized()
      } else if (err instanceof ApiError && err.status === 0) {
        setStatus({ state: 'offline' })
      } else {
        setStatus({ state: 'error', error: (err as Error).message })
      }
    } finally {
      running = null
      await refreshPending()
    }
  })()
  return running
}

async function syncRound() {
  for (;;) {
    const since = ((await db.meta.get('cursor'))?.value as number | undefined) ?? 0
    const changes = await collectChanges()
    const res = await api<{ changes: Change[]; cursor: number; more: boolean }>('/sync', {
      body: { since, changes },
    })
    await remoteTransaction(async () => {
      await applyRemote(res.changes)
      await markSent(changes)
      await db.meta.put({ key: 'cursor', value: res.cursor })
    })
    if (!res.more && changes.length < BATCH) return
  }
}

async function collectChanges(): Promise<Change[]> {
  const out: Change[] = []
  for (const table of SYNC_TABLES) {
    if (out.length >= BATCH) break
    const rows = await db.table(table).where('dirty').equals(1).limit(BATCH - out.length).toArray()
    for (const { dirty: _d, ...data } of rows) {
      out.push({ table, id: data.id, data, deleted: false, updatedAt: data.updatedAt ?? Date.now() })
    }
  }
  if (out.length < BATCH) {
    for (const t of await db.tombstones.limit(BATCH - out.length).toArray()) {
      out.push({ table: t.table, id: t.id, data: null, deleted: true, updatedAt: t.deletedAt })
    }
  }
  return out
}

async function applyRemote(changes: Change[]) {
  for (const c of changes) {
    if (!SYNC_TABLES.includes(c.table)) continue
    const table = db.table(c.table)
    const local = (await table.get(c.id)) as SyncMeta | undefined
    // Local edit newer than the server's copy: keep it (it will be pushed).
    if (local && (local.updatedAt ?? 0) > c.updatedAt) continue
    const tomb = await db.tombstones.get(`${c.table}:${c.id}`)
    if (c.deleted) {
      if (local) await table.delete(c.id)
      if (tomb && tomb.deletedAt <= c.updatedAt) await db.tombstones.delete(tomb.key)
    } else {
      // Deleted here after the server's version: keep it deleted.
      if (tomb && tomb.deletedAt >= c.updatedAt) continue
      await table.put({ ...c.data, id: c.id, updatedAt: c.updatedAt, dirty: 0 })
    }
  }
}

/** Clear the dirty flag / tombstone for what was sent, unless it changed again meanwhile. */
async function markSent(sent: Change[]) {
  for (const c of sent) {
    if (c.deleted) {
      const tomb = await db.tombstones.get(`${c.table}:${c.id}`)
      if (tomb?.deletedAt === c.updatedAt) await db.tombstones.delete(tomb.key)
    } else {
      const table = db.table(c.table)
      const local = (await table.get(c.id)) as SyncMeta | undefined
      if (local?.dirty && local.updatedAt === c.updatedAt) await table.update(c.id, { dirty: 0 })
    }
  }
}

export async function pendingCount() {
  let n = await db.tombstones.count()
  for (const t of SYNC_TABLES) n += await db.table(t).where('dirty').equals(1).count()
  return n
}

async function refreshPending() {
  try {
    setStatus({ pending: await pendingCount() })
  } catch {
    /* db closed (logged out) */
  }
}

/** Start background sync for the open user DB. Returns a stop function. */
export function startSync(handleUnauthorized: () => void) {
  onUnauthorized = handleUnauthorized
  setStatus({ state: 'idle', pending: 0, lastSync: undefined, error: undefined })
  setLocalChangeListener(() => {
    void refreshPending()
    scheduleSync()
  })
  const onVisible = () => document.visibilityState === 'visible' && scheduleSync(0)
  const onOnline = () => scheduleSync(0)
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('online', onOnline)
  const interval = setInterval(() => scheduleSync(0), 60_000)
  scheduleSync(0)
  return () => {
    clearTimeout(timer)
    clearInterval(interval)
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('online', onOnline)
    setLocalChangeListener(() => {})
    onUnauthorized = () => {}
  }
}
