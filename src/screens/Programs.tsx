import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getActiveSession, startSession, uid, type Program } from '../db'
import ExercisePicker from '../components/ExercisePicker'
import NumInput from '../components/NumInput'

export default function ProgramsScreen({ onStarted }: { onStarted: () => void }) {
  const programs = useLiveQuery(() => db.programs.orderBy('name').toArray(), []) ?? []
  const [editing, setEditing] = useState<Program | null>(null)

  if (editing) return <ProgramEditor initial={editing} onDone={() => setEditing(null)} onStarted={onStarted} />

  return (
    <section>
      <h1>Programs</h1>
      <button
        className="secondary big"
        onClick={() => setEditing({ id: uid(), name: '', items: [], createdAt: Date.now() })}
      >
        ＋ New program
      </button>
      {programs.length === 0 && <p className="muted center">Programs are saved workouts you can start with one tap.</p>}
      <ul className="list">
        {programs.map((p) => (
          <li key={p.id}>
            <button className="row" onClick={() => setEditing(p)}>
              <span>{p.name}</span>
              <span className="muted small">{p.items.length} exercises ›</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function ProgramEditor({ initial, onDone, onStarted }: {
  initial: Program
  onDone: () => void
  onStarted: () => void
}) {
  const [p, setP] = useState(initial)
  const [picking, setPicking] = useState(false)
  const exercises = useLiveQuery(() => db.exercises.toArray(), []) ?? []
  const nameOf = (id: string) => exercises.find((e) => e.id === id)?.name ?? 'Unknown exercise'
  const isNew = !useLiveQuery(() => db.programs.get(initial.id), [initial.id])

  const valid = p.name.trim().length > 0
  const save = async () => {
    await db.programs.put({ ...p, name: p.name.trim() })
  }
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir
    if (j < 0 || j >= p.items.length) return
    const items = [...p.items]
    ;[items[i], items[j]] = [items[j], items[i]]
    setP({ ...p, items })
  }

  return (
    <section>
      <button className="ghost back" onClick={onDone}>‹ Programs</button>
      <input
        className="title-input"
        placeholder="Program name (e.g. Push day)"
        autoFocus={isNew}
        value={p.name}
        onChange={(e) => setP({ ...p, name: e.target.value })}
      />

      {p.items.map((item, i) => (
        <div className="card program-item" key={`${p.items.length}-${i}-${item.exerciseId}`}>
          <div className="card-head">
            <h3>{nameOf(item.exerciseId)}</h3>
            <div className="card-tools">
              <button className="icon" onClick={() => move(i, -1)} aria-label="Move up">↑</button>
              <button className="icon" onClick={() => move(i, 1)} aria-label="Move down">↓</button>
              <button
                className="icon"
                onClick={() => setP({ ...p, items: p.items.filter((_, j) => j !== i) })}
                aria-label="Remove"
              >✕</button>
            </div>
          </div>
          <div className="targets">
            <label>
              Sets
              <NumInput value={item.sets} placeholder="3"
                onChange={(sets) => setP((cur) => ({ ...cur, items: cur.items.map((x, j) => (j === i ? { ...x, sets } : x)) }))} />
            </label>
            <span className="muted">×</span>
            <label>
              Reps
              <NumInput value={item.reps} placeholder="–"
                onChange={(reps) => setP((cur) => ({ ...cur, items: cur.items.map((x, j) => (j === i ? { ...x, reps } : x)) }))} />
            </label>
          </div>
        </div>
      ))}

      <button className="secondary big" onClick={() => setPicking(true)}>＋ Add exercise</button>

      <div className="actions">
        {!isNew && (
          <button
            className="danger"
            onClick={async () => {
              if (!confirm(`Delete program “${initial.name}”?`)) return
              await db.programs.delete(initial.id)
              onDone()
            }}
          >Delete</button>
        )}
        <button className="secondary" disabled={!valid} onClick={async () => { await save(); onDone() }}>
          Save
        </button>
        <button
          className="primary"
          disabled={!valid || p.items.length === 0}
          onClick={async () => {
            if (await getActiveSession()) {
              alert('Finish or discard your current workout first.')
              return
            }
            await save()
            await startSession({ ...p, name: p.name.trim() })
            onStarted()
          }}
        >Start</button>
      </div>

      {picking && (
        <ExercisePicker
          excludeIds={p.items.map((x) => x.exerciseId)}
          onPick={(ex) => {
            setPicking(false)
            setP((cur) => ({ ...cur, items: [...cur.items, { exerciseId: ex.id }] }))
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </section>
  )
}
