import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getActiveSession, uid, type Session } from '../db'
import { fmtDate, fmtDuration, fmtSet, fmtTime, sessionStats } from '../util'

export default function HistoryScreen({ onRepeat }: { onRepeat: () => void }) {
  const sessions = useLiveQuery(
    async () => (await db.sessions.orderBy('startedAt').reverse().toArray()).filter((s) => s.endedAt),
    [],
  ) ?? []
  const exercises = useLiveQuery(() => db.exercises.toArray(), []) ?? []
  const nameOf = (id: string) => exercises.find((e) => e.id === id)?.name ?? 'Unknown exercise'
  const [openId, setOpenId] = useState<string | null>(null)
  const open = sessions.find((s) => s.id === openId)

  if (open) return <SessionDetail session={open} nameOf={nameOf} onBack={() => setOpenId(null)} onRepeat={onRepeat} />

  return (
    <section>
      <h1>History</h1>
      {sessions.length === 0 && <p className="muted">No finished workouts yet.</p>}
      <ul className="list">
        {sessions.map((s) => {
          const { sets, volume } = sessionStats(s)
          return (
            <li key={s.id}>
              <button className="row col" onClick={() => setOpenId(s.id)}>
                <span className="row-top">
                  <strong>{s.name}</strong>
                  <span className="muted small">{fmtDate(s.startedAt)}</span>
                </span>
                <span className="muted small">
                  {s.entries.map((e) => nameOf(e.exerciseId)).join(' · ') || 'No exercises'}
                </span>
                <span className="muted small">
                  {fmtDuration(s.endedAt! - s.startedAt)} · {sets} {sets === 1 ? 'set' : 'sets'}{volume ? ` · ${volume.toLocaleString()} kg` : ''}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function SessionDetail({ session, nameOf, onBack, onRepeat }: {
  session: Session
  nameOf: (id: string) => string
  onBack: () => void
  onRepeat: () => void
}) {
  const { sets, volume } = sessionStats(session)

  const repeat = async () => {
    if (await getActiveSession()) {
      alert('Finish or discard your current workout first.')
      return
    }
    await db.sessions.add({
      id: uid(),
      name: session.name,
      programId: session.programId,
      startedAt: Date.now(),
      entries: session.entries.map((e) => ({
        id: uid(),
        exerciseId: e.exerciseId,
        sets: e.sets.map((s) => ({ weight: s.weight, reps: s.reps, ecc: s.ecc, done: false })),
      })),
    })
    onRepeat()
  }

  const remove = async () => {
    if (!confirm('Delete this workout from history?')) return
    await db.sessions.delete(session.id)
    onBack()
  }

  return (
    <section>
      <button className="ghost back" onClick={onBack}>‹ History</button>
      <h1>{session.name}</h1>
      <p className="muted small">
        {fmtDate(session.startedAt)} · {fmtTime(session.startedAt)}–{fmtTime(session.endedAt!)} ·{' '}
        {fmtDuration(session.endedAt! - session.startedAt)} · {sets} {sets === 1 ? 'set' : 'sets'}
        {volume ? ` · ${volume.toLocaleString()} kg` : ''}
      </p>
      {session.entries.map((e) => {
        const done = e.sets.filter((s) => s.done)
        return (
          <div className="card" key={e.id}>
            <h3>{nameOf(e.exerciseId)}</h3>
            <p className="sets-line">
              {done.length ? done.map((s) => fmtSet(s.weight, s.reps, s.ecc)).join('\n') : <span className="muted">No sets completed</span>}
            </p>
          </div>
        )
      })}
      <div className="actions">
        <button className="danger" onClick={remove}>Delete</button>
        <button className="primary" onClick={repeat}>Repeat workout</button>
      </div>
    </section>
  )
}
