import Dexie, { type EntityTable } from 'dexie'

export interface Exercise {
  id: string
  name: string
  groupId?: string
  /** Show the eccentric % column for this exercise (machines that add load on the lowering phase). */
  eccentric?: boolean
  createdAt: number
}

export interface Group {
  id: string
  name: string
  order: number
}

export interface ProgramItem {
  exerciseId: string
  sets?: number
  reps?: number
}

export interface Program {
  id: string
  name: string
  items: ProgramItem[]
  createdAt: number
}

export interface SetLog {
  weight?: number
  reps?: number
  /** Extra load in % added during the eccentric phase, e.g. 20 = +20%. */
  ecc?: number
  done: boolean
}

export interface SessionEntry {
  id: string
  exerciseId: string
  sets: SetLog[]
}

export interface Session {
  id: string
  name: string
  programId?: string
  startedAt: number
  endedAt?: number
  /** When the current rest period began (set when a set is ticked off, or reset manually). */
  restStartedAt?: number
  entries: SessionEntry[]
}

/** Sync bookkeeping stored on every record. */
export interface SyncMeta {
  updatedAt?: number
  /** 1 = changed on this device and not yet sent to the server. */
  dirty?: 0 | 1
}

export const SYNC_TABLES = ['exercises', 'groups', 'programs', 'sessions'] as const
export type SyncTable = (typeof SYNC_TABLES)[number]

/** Remembers local deletes until the server has been told. */
export interface Tombstone {
  key: string
  table: SyncTable
  id: string
  deletedAt: number
}

export type NextRepDB = Dexie & {
  exercises: EntityTable<Exercise & SyncMeta, 'id'>
  groups: EntityTable<Group & SyncMeta, 'id'>
  programs: EntityTable<Program & SyncMeta, 'id'>
  sessions: EntityTable<Session & SyncMeta, 'id'>
  tombstones: EntityTable<Tombstone, 'key'>
  meta: EntityTable<{ key: string; value: unknown }, 'key'>
}

/**
 * The signed-in user's local database (one IndexedDB per user, so several people
 * can share a device). Assigned by openUserDb() before the app renders.
 */
export let db: NextRepDB

let onLocalChange = () => {}
/** Called (debounced by the caller) after any local edit, so sync can run. */
export function setLocalChangeListener(fn: () => void) {
  onLocalChange = fn
}

const REMOTE = '__nextrepRemote'
const isRemote = (tx: unknown) => !!(tx as Record<string, unknown> | undefined)?.[REMOTE]

/** Run writes that come from the server: they are not marked dirty and leave no tombstones. */
export function remoteTransaction(fn: () => Promise<void>) {
  return db.transaction('rw', [...SYNC_TABLES, 'tombstones', 'meta'], async (tx) => {
    ;(tx as unknown as Record<string, unknown>)[REMOTE] = true
    await fn()
  })
}

export const dbName = (userId: string) => `nextrep-${userId}`

export function openUserDb(userId: string) {
  if (db?.name === dbName(userId)) return db
  db?.close()
  const d = new Dexie(dbName(userId)) as NextRepDB
  d.version(1).stores({
    exercises: 'id, name, groupId, dirty',
    groups: 'id, name, order, dirty',
    programs: 'id, name, dirty',
    sessions: 'id, startedAt, endedAt, dirty',
    tombstones: 'key',
    meta: 'key',
  })
  for (const table of SYNC_TABLES) trackChanges(d, table)
  db = d
  return d
}

/** Mark local creates/updates dirty and record deletes, so the sync engine knows what to send. */
function trackChanges(d: NextRepDB, table: SyncTable) {
  const t = d.table<SyncMeta & { id: string }, string>(table)
  t.hook('creating', function (_pk, obj, tx) {
    if (isRemote(tx)) return
    obj.updatedAt = Date.now()
    obj.dirty = 1
    tx.on('complete', onLocalChange)
  })
  t.hook('updating', function (_mods, _pk, _obj, tx) {
    if (isRemote(tx)) return
    tx.on('complete', onLocalChange)
    return { updatedAt: Date.now(), dirty: 1 }
  })
  t.hook('deleting', function (pk, _obj, tx) {
    if (isRemote(tx)) return
    const tomb: Tombstone = { key: `${table}:${pk}`, table, id: pk, deletedAt: Date.now() }
    tx.on('complete', () => { d.tombstones.put(tomb).then(onLocalChange) })
  })
}

export async function createGroup(name: string): Promise<Group> {
  const trimmed = name.trim()
  const all = await db.groups.toArray()
  const existing = all.find((g) => g.name.toLowerCase() === trimmed.toLowerCase())
  if (existing) return existing
  const g = { id: uid(), name: trimmed, order: Math.max(-1, ...all.map((x) => x.order)) + 1 }
  await db.groups.add(g)
  return g
}

/** Deletes a group; its exercises become ungrouped. */
export async function deleteGroup(id: string) {
  await db.transaction('rw', db.groups, db.exercises, async () => {
    await db.exercises.where('groupId').equals(id).modify((ex) => { delete ex.groupId })
    await db.groups.delete(id)
  })
}

export function uid() {
  return crypto.randomUUID()
}

export async function createExercise(name: string, groupId?: string): Promise<Exercise> {
  const trimmed = name.trim()
  const existing = (await db.exercises.toArray()).find(
    (e) => e.name.toLowerCase() === trimmed.toLowerCase(),
  )
  if (existing) return existing
  const ex = { id: uid(), name: trimmed, groupId, createdAt: Date.now() }
  await db.exercises.add(ex)
  return ex
}

export async function getActiveSession() {
  return (await db.sessions.toArray()).find((s) => !s.endedAt)
}

export async function startSession(program?: Program): Promise<Session> {
  const active = await getActiveSession()
  if (active) return active
  const entries: SessionEntry[] = []
  for (const item of program?.items ?? []) {
    entries.push({
      id: uid(),
      exerciseId: item.exerciseId,
      sets: await initialSets(item.exerciseId, item.sets, item.reps),
    })
  }
  const session: Session = {
    id: uid(),
    name: program?.name ?? 'Workout',
    programId: program?.id,
    startedAt: Date.now(),
    entries,
  }
  await db.sessions.add(session)
  return session
}

/** Sets for an exercise added to a session: use program targets, else copy last time's sets. */
export async function initialSets(exerciseId: string, sets?: number, reps?: number): Promise<SetLog[]> {
  const last = await lastPerformance(exerciseId)
  const count = sets ?? last?.length ?? 3
  return Array.from({ length: count }, (_, i) => {
    const prev = last?.[Math.min(i, (last?.length ?? 1) - 1)]
    return { weight: prev?.weight, reps: reps ?? prev?.reps, ecc: prev?.ecc, done: false }
  })
}

/** Completed sets from the most recent finished session containing this exercise. */
export async function lastPerformance(exerciseId: string, excludeSessionId?: string) {
  const sessions = await db.sessions.orderBy('startedAt').reverse().toArray()
  for (const s of sessions) {
    if (!s.endedAt || s.id === excludeSessionId) continue
    const entry = s.entries.find((e) => e.exerciseId === exerciseId)
    const done = entry?.sets.filter((x) => x.done)
    if (done && done.length) return done
  }
  return undefined
}

export async function exportData() {
  return {
    app: 'nextrep',
    version: 2,
    exportedAt: new Date().toISOString(),
    groups: await db.groups.toArray(),
    exercises: await db.exercises.toArray(),
    programs: await db.programs.toArray(),
    sessions: await db.sessions.toArray(),
  }
}

export async function importData(data: Awaited<ReturnType<typeof exportData>>) {
  if (data?.app !== 'nextrep') throw new Error('Not a NextRep backup file')
  const strip = <T extends object>(rows: T[] = []) => rows.map(({ dirty: _d, updatedAt: _u, ...r }: T & SyncMeta) => r)
  await db.transaction('rw', [db.groups, db.exercises, db.programs, db.sessions], async () => {
    // Delete one by one (not clear()) so the deletes are synced too.
    for (const t of [db.groups, db.exercises, db.programs, db.sessions] as const) {
      await (t as Dexie.Table).bulkDelete(await t.toCollection().primaryKeys())
    }
    await db.groups.bulkAdd(strip(data.groups) as Group[])
    await db.exercises.bulkAdd(strip(data.exercises) as Exercise[])
    await db.programs.bulkAdd(strip(data.programs) as Program[])
    await db.sessions.bulkAdd(strip(data.sessions) as Session[])
  })
}
