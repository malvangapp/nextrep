import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  db, createExercise, createGroup, deleteGroup,
  type Exercise, type Group,
} from '../db'

export default function ExercisesScreen() {
  const [q, setQ] = useState('')
  const [newGroupId, setNewGroupId] = useState('')
  const groups = useLiveQuery(() => db.groups.orderBy('order').toArray(), []) ?? []
  const all = useLiveQuery(() => db.exercises.orderBy('name').toArray(), []) ?? []
  const query = q.trim().toLowerCase()
  const list = all.filter((e) => !query || e.name.toLowerCase().includes(query))
  const exact = all.some((e) => e.name.toLowerCase() === query)
  const known = new Set(groups.map((g) => g.id))

  const sections: { group?: Group; items: Exercise[] }[] = [
    ...groups.map((g) => ({ group: g, items: list.filter((e) => e.groupId === g.id) })),
    { group: undefined, items: list.filter((e) => !e.groupId || !known.has(e.groupId)) },
  ].filter((s) => s.items.length > 0 || (s.group && !query))

  const rename = async (ex: Exercise) => {
    const name = prompt('Rename exercise', ex.name)?.trim()
    if (name && name !== ex.name) await db.exercises.update(ex.id, { name })
  }

  const remove = async (ex: Exercise) => {
    const sessions = await db.sessions.toArray()
    const programs = await db.programs.toArray()
    const used =
      sessions.some((s) => s.entries.some((e) => e.exerciseId === ex.id)) ||
      programs.some((p) => p.items.some((i) => i.exerciseId === ex.id))
    if (used) {
      alert(`“${ex.name}” is used in workouts or programs and can't be deleted. You can rename it.`)
      return
    }
    if (confirm(`Delete “${ex.name}”?`)) await db.exercises.delete(ex.id)
  }

  const addGroup = async () => {
    const name = prompt('New group name')?.trim()
    if (name) await createGroup(name)
  }

  const renameGroup = async (g: Group) => {
    const name = prompt('Rename group', g.name)?.trim()
    if (name && name !== g.name) await db.groups.update(g.id, { name })
  }

  const removeGroup = async (g: Group) => {
    if (confirm(`Delete group “${g.name}”? Its exercises are kept and moved to Other.`)) await deleteGroup(g.id)
  }

  return (
    <section>
      <h1>Exercises</h1>
      <input
        className="search"
        placeholder="Search or add exercise…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {query && !exact && (
        <div className="create-with-group">
          <button
            className="create-row"
            onClick={async () => { await createExercise(q, newGroupId || undefined); setQ('') }}
          >
            ＋ Create “{q.trim()}”
          </button>
          <GroupSelect groups={groups} value={newGroupId} onChange={setNewGroupId} label="in group" />
        </div>
      )}

      {sections.map((s) => (
        <div key={s.group?.id ?? 'other'}>
          <div className="section-title">
            <h2>{s.group?.name ?? 'Other'}</h2>
            {s.group && (
              <span className="card-tools">
                <button className="icon" onClick={() => renameGroup(s.group!)} aria-label="Rename group">✎</button>
                <button className="icon" onClick={() => removeGroup(s.group!)} aria-label="Delete group">✕</button>
              </span>
            )}
          </div>
          {s.items.length === 0 && <p className="muted small">No exercises in this group.</p>}
          <ul className="list">
            {s.items.map((e) => (
              <li key={e.id} className="row static">
                <span className="grow">{e.name}</span>
                <GroupSelect
                  groups={groups}
                  value={e.groupId && known.has(e.groupId) ? e.groupId : ''}
                  onChange={(groupId) => db.exercises.update(e.id, { groupId: groupId || undefined })}
                />
                <span className="card-tools">
                  <button className="icon" onClick={() => rename(e)} aria-label="Rename">✎</button>
                  <button className="icon" onClick={() => remove(e)} aria-label="Delete">✕</button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}

      {!query && <button className="secondary big" onClick={addGroup}>＋ New group</button>}
    </section>
  )
}

function GroupSelect({ groups, value, onChange, label }: {
  groups: Group[]
  value: string
  onChange: (groupId: string) => void
  label?: string
}) {
  return (
    <select
      className="group-select"
      aria-label={label ?? 'Group'}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">{label ? `${label}: Other` : 'Other'}</option>
      {groups.map((g) => <option key={g.id} value={g.id}>{label ? `${label}: ${g.name}` : g.name}</option>)}
    </select>
  )
}
