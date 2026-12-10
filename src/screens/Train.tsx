import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  db, startSession, initialSets, lastPerformance, uid,
  type Exercise, type Session, type SessionEntry, type SetLog,
} from '../db'
import ExercisePicker from '../components/ExercisePicker'
import NumInput from '../components/NumInput'
import { fmtSet } from '../util'

export default function TrainScreen() {
  const active = useLiveQuery(async () => (await db.sessions.toArray()).find((s) => !s.endedAt) ?? null, [])
  if (active === undefined) return null
  return active ? <ActiveSession session={active} /> : <StartSession />
}

function StartSession() {
  const programs = useLiveQuery(() => db.programs.orderBy('name').toArray(), []) ?? []
  return (
    <section>
      <h1>Train</h1>
      <button className="primary big" onClick={() => startSession()}>
        Start empty workout
      </button>
      <p className="muted small center">Add exercises as you go.</p>

      <h2>Start from program</h2>
      {programs.length === 0 && <p className="muted">No programs yet. Create one under Programs.</p>}
      <ul className="list">
        {programs.map((p) => (
          <li key={p.id}>
            <button className="row" onClick={() => startSession(p)}>
              <span>{p.name}</span>
              <span className="muted small">{p.items.length} exercises ▶</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function ActiveSession({ session }: { session: Session }) {
  const exercises = useLiveQuery(() => db.exercises.toArray(), []) ?? []
  const nameOf = (id: string) => exercises.find((e) => e.id === id)?.name ?? 'Unknown exercise'
  const eccOn = (id: string) => !!exercises.find((e) => e.id === id)?.eccentric
  const [picking, setPicking] = useState(false)

  const save = (patch: Partial<Session>) => db.sessions.put({ ...session, ...patch })
  const setEntries = (entries: SessionEntry[]) => save({ entries })
  const updateEntry = (id: string, sets: SetLog[]) => {
    const before = session.entries.find((e) => e.id === id)?.sets.filter((s) => s.done).length ?? 0
    const after = sets.filter((s) => s.done).length
    // Ticking a set off starts a new rest period.
    return save({
      entries: session.entries.map((e) => (e.id === id ? { ...e, sets } : e)),
      ...(after > before ? { restStartedAt: Date.now() } : {}),
    })
  }

  const addExercise = async (ex: Exercise) => {
    setPicking(false)
    const entry = { id: uid(), exerciseId: ex.id, sets: await initialSets(ex.id) }
    await setEntries([...session.entries, entry])
  }

  const finish = async () => {
    const hasDone = session.entries.some((e) => e.sets.some((s) => s.done))
    if (!hasDone && !confirm('No sets are ticked off. Finish anyway?')) return
    await save({ endedAt: Date.now() })
  }

  const discard = async () => {
    if (confirm('Discard this workout? It will not be saved.')) await db.sessions.delete(session.id)
  }

  return (
    <section>
      <div className="session-head">
        <input
          className="title-input"
          defaultValue={session.name}
          onBlur={(e) => e.target.value.trim() && save({ name: e.target.value.trim() })}
        />
      </div>

      {session.entries.length === 0 && (
        <p className="muted center">Empty workout — add your first exercise.</p>
      )}

      {session.entries.map((entry, i) => (
        <EntryCard
          key={entry.id}
          entry={entry}
          sessionId={session.id}
          name={nameOf(entry.exerciseId)}
          ecc={eccOn(entry.exerciseId) || entry.sets.some((s) => s.ecc)}
          onToggleEcc={(on) => db.exercises.update(entry.exerciseId, { eccentric: on })}
          onSets={(sets) => updateEntry(entry.id, sets)}
          onRemove={() => {
            if (confirm(`Remove ${nameOf(entry.exerciseId)}?`))
              setEntries(session.entries.filter((e) => e.id !== entry.id))
          }}
          onMove={(dir) => {
            const j = i + dir
            if (j < 0 || j >= session.entries.length) return
            const next = [...session.entries]
            ;[next[i], next[j]] = [next[j], next[i]]
            setEntries(next)
          }}
        />
      ))}

      <button className="secondary big" onClick={() => setPicking(true)}>＋ Add exercise</button>

      <div className="actions">
        <button className="danger" onClick={discard}>Discard</button>
        <button className="primary" onClick={finish}>Finish workout</button>
      </div>

      {picking && (
        <ExercisePicker
          excludeIds={session.entries.map((e) => e.exerciseId)}
          onPick={addExercise}
          onClose={() => setPicking(false)}
        />
      )}
    </section>
  )
}

function EntryCard({ entry, sessionId, name, ecc, onToggleEcc, onSets, onRemove, onMove }: {
  entry: SessionEntry
  sessionId: string
  name: string
  ecc: boolean
  onToggleEcc: (on: boolean) => void
  onSets: (sets: SetLog[]) => void
  onRemove: () => void
  onMove: (dir: -1 | 1) => void
}) {
  const last = useLiveQuery(() => lastPerformance(entry.exerciseId, sessionId), [entry.exerciseId, sessionId])
  const set = (i: number, patch: Partial<SetLog>) =>
    onSets(entry.sets.map((s, j) => (j === i ? { ...s, ...patch } : s)))

  return (
    <div className="card">
      <div className="card-head">
        <h3>{name}</h3>
        <div className="card-tools">
          <button className="icon" onClick={() => onMove(-1)} aria-label="Move up">↑</button>
          <button className="icon" onClick={() => onMove(1)} aria-label="Move down">↓</button>
          <button className="icon" onClick={onRemove} aria-label="Remove">✕</button>
        </div>
      </div>
      {last && (
        <p className="muted small">Last: {last.map((s) => fmtSet(s.weight, s.reps, s.ecc)).join(', ')}</p>
      )}
      <div className={ecc ? 'set-grid ecc' : 'set-grid'}>
        <span className="muted small">Set</span>
        <span className="muted small">kg</span>
        {ecc && <span className="muted small">Ecc +%</span>}
        <span className="muted small">Reps</span>
        <span />
        <span />
        {entry.sets.map((s, i) => (
          <SetRow
            key={`${entry.sets.length}-${i}`}
            index={i}
            set={s}
            ecc={ecc}
            onChange={(p) => set(i, p)}
            onRemove={() => onSets(entry.sets.filter((_, j) => j !== i))}
          />
        ))}
      </div>
      <div className="card-foot">
        <button
          className="ghost small-btn"
          onClick={() => {
            const prev = entry.sets[entry.sets.length - 1]
            onSets([...entry.sets, { weight: prev?.weight, reps: prev?.reps, ecc: prev?.ecc, done: false }])
          }}
        >
          ＋ Add set
        </button>
        <button
          className={ecc ? 'chip on' : 'chip'}
          onClick={() => {
            if (ecc && entry.sets.some((s) => s.ecc)) {
              if (!confirm('Turn off eccentric % and clear it from these sets?')) return
              onSets(entry.sets.map(({ ecc: _drop, ...s }) => s))
            }
            onToggleEcc(!ecc)
          }}
        >
          Ecc %
        </button>
      </div>
    </div>
  )
}

function SetRow({ index, set, ecc, onChange, onRemove }: {
  index: number
  set: SetLog
  ecc: boolean
  onChange: (p: Partial<SetLog>) => void
  onRemove: () => void
}) {
  return (
    <>
      <span className={set.done ? 'set-no done' : 'set-no'}>{index + 1}</span>
      <NumInput decimal value={set.weight} placeholder="–" onChange={(weight) => onChange({ weight })} />
      {ecc && <NumInput value={set.ecc} placeholder="0" onChange={(e) => onChange({ ecc: e })} />}
      <NumInput value={set.reps} placeholder="–" onChange={(reps) => onChange({ reps })} />
      <button
        className={set.done ? 'check on' : 'check'}
        onClick={() => onChange({ done: !set.done })}
        aria-label="Done"
      >
        ✓
      </button>
      <button className="icon faint" onClick={onRemove} aria-label="Remove set">✕</button>
    </>
  )
}
