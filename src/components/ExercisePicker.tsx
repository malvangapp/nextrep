import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, createExercise, type Exercise } from '../db'

interface Props {
  title?: string
  excludeIds?: string[]
  onPick: (ex: Exercise) => void
  onClose: () => void
}

/** Ungrouped exercises are shown under this pseudo-group. */
const NONE = '__none__'

/**
 * Full-screen sheet. Step 1: choose a group (or search across all exercises).
 * Step 2: pick an exercise in that group, or create a new one in it.
 */
export default function ExercisePicker({ title = 'Add exercise', excludeIds = [], onPick, onClose }: Props) {
  const [q, setQ] = useState('')
  const [groupId, setGroupId] = useState<string | null>(null)
  /** Name of a new exercise waiting for a group to be chosen (created from the top-level search). */
  const [pendingName, setPendingName] = useState<string | null>(null)

  const groups = useLiveQuery(() => db.groups.orderBy('order').toArray(), []) ?? []
  const all = useLiveQuery(() => db.exercises.orderBy('name').toArray(), []) ?? []
  const groupName = (id?: string) => groups.find((g) => g.id === id)?.name
  const inGroup = (e: Exercise, id: string) => (id === NONE ? !groupName(e.groupId) : e.groupId === id)
  const ungroupedCount = all.filter((e) => !groupName(e.groupId)).length

  const query = q.trim().toLowerCase()
  const exact = all.some((e) => e.name.toLowerCase() === query)

  const create = async (gid?: string) => {
    const name = pendingName ?? q
    onPick(await createExercise(name, gid && gid !== NONE ? gid : undefined))
  }

  const back = () => {
    if (pendingName != null) setPendingName(null)
    else { setGroupId(null); setQ('') }
  }

  // Choosing a group for a new exercise
  if (pendingName != null) {
    return (
      <Sheet title={`Group for “${pendingName}”`} onBack={back} onClose={onClose}>
        <ul className="list">
          {groups.map((g) => (
            <li key={g.id}><button className="row" onClick={() => create(g.id)}>{g.name}</button></li>
          ))}
          <li><button className="row muted" onClick={() => create()}>No group</button></li>
        </ul>
      </Sheet>
    )
  }

  // Inside a group
  if (groupId) {
    const list = all.filter((e) => inGroup(e, groupId) && (!query || e.name.toLowerCase().includes(query)))
    return (
      <Sheet title={groupName(groupId) ?? 'Other'} onBack={back} onClose={onClose}>
        <input
          className="search"
          placeholder="Search or type a new exercise…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {query && !exact && (
          <button className="create-row" onClick={() => create(groupId)}>＋ Create “{q.trim()}”</button>
        )}
        <ExerciseList list={list} excludeIds={excludeIds} onPick={onPick} />
        {list.length === 0 && !query && <p className="muted center">No exercises here yet. Type a name to create one.</p>}
      </Sheet>
    )
  }

  // Top level: groups, or search results across all groups
  const results = query ? all.filter((e) => e.name.toLowerCase().includes(query)) : []
  return (
    <Sheet title={title} onClose={onClose}>
      <input
        className="search"
        placeholder="Search all exercises…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {query ? (
        <>
          {!exact && (
            <button className="create-row" onClick={() => setPendingName(q.trim())}>＋ Create “{q.trim()}”</button>
          )}
          <ExerciseList list={results} excludeIds={excludeIds} onPick={onPick} groupName={groupName} />
        </>
      ) : (
        <ul className="list">
          {groups.map((g) => (
            <li key={g.id}>
              <button className="row" onClick={() => setGroupId(g.id)}>
                <span>{g.name}</span>
                <span className="muted small">{all.filter((e) => e.groupId === g.id).length} ›</span>
              </button>
            </li>
          ))}
          {ungroupedCount > 0 && (
            <li>
              <button className="row" onClick={() => setGroupId(NONE)}>
                <span>Other</span>
                <span className="muted small">{ungroupedCount} ›</span>
              </button>
            </li>
          )}
        </ul>
      )}
    </Sheet>
  )
}

function Sheet({ title, onBack, onClose, children }: {
  title: string
  onBack?: () => void
  onClose: () => void
  children: React.ReactNode
}) {
  return (
    <div className="sheet">
      <header className="sheet-head">
        {onBack ? <button className="ghost" onClick={onBack}>‹ Back</button> : <span />}
        <button className="ghost" onClick={onClose}>Close</button>
      </header>
      <h2 className="sheet-title">{title}</h2>
      {children}
    </div>
  )
}

function ExerciseList({ list, excludeIds, onPick, groupName }: {
  list: Exercise[]
  excludeIds: string[]
  onPick: (ex: Exercise) => void
  groupName?: (id?: string) => string | undefined
}) {
  return (
    <ul className="list">
      {list.map((e) => (
        <li key={e.id}>
          <button className="row" onClick={() => onPick(e)}>
            <span>
              {e.name}
              {groupName && <span className="muted small"> · {groupName(e.groupId) ?? 'Other'}</span>}
            </span>
            {excludeIds.includes(e.id) && <span className="muted small">added</span>}
          </button>
        </li>
      ))}
    </ul>
  )
}
