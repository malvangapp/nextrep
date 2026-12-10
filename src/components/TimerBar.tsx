import { useEffect, useState } from 'react'
import { db, type Session } from '../db'
import { fmtClock } from '../util'

/**
 * Fixed bar above the tab bar while a workout is active.
 * Left: rest stopwatch (restarts automatically when a set is ticked off; tap to restart).
 * Right: total workout time (tap to jump to the workout).
 */
export default function TimerBar({ session, onOpen }: { session: Session; onOpen: () => void }) {
  const now = useNow(1000)
  const rest = session.restStartedAt

  return (
    <div className="timerbar">
      <button
        className="timer-rest"
        onClick={() => db.sessions.update(session.id, { restStartedAt: Date.now() })}
        aria-label="Restart rest timer"
      >
        <span className="timer-label">Rest</span>
        <span className="timer-value">{rest ? fmtClock(now - rest) : '0:00'}</span>
        <span className="timer-action">{rest ? '↺ Restart' : '▶ Start'}</span>
      </button>
      <button className="timer-total" onClick={onOpen} aria-label="Open workout">
        <span className="timer-label">Workout</span>
        <span className="timer-total-value">{fmtClock(now - session.startedAt)}</span>
      </button>
    </div>
  )
}

export function useNow(interval: number) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const t = setInterval(tick, interval)
    // Catch up immediately when the app comes back from the background.
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [interval])
  return now
}
