import type { Session } from './db'

export function fmtDate(ts: number) {
  return new Date(ts).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
}

export function fmtTime(ts: number) {
  return new Date(ts).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}

export function fmtDuration(ms: number) {
  const min = Math.max(0, Math.round(ms / 60000))
  const h = Math.floor(min / 60)
  return h ? `${h}h ${min % 60}m` : `${min}m`
}

/** Stopwatch format: m:ss, or h:mm:ss past an hour. */
export function fmtClock(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

export function sessionStats(s: Session) {
  let sets = 0
  let volume = 0
  for (const e of s.entries) {
    for (const x of e.sets) {
      if (!x.done) continue
      sets++
      volume += (x.weight ?? 0) * (x.reps ?? 0)
    }
  }
  return { sets, volume: Math.round(volume) }
}

export function fmtSet(w?: number, r?: number, ecc?: number) {
  let s = '–'
  if (w != null && r != null) s = `${w}×${r}`
  else if (r != null) s = `${r} reps`
  else if (w != null) s = `${w} kg`
  return ecc ? `${s} +${ecc}% ecc` : s
}

/** Parse a numeric input; empty -> undefined. Accepts comma decimals. */
export function num(v: string): number | undefined {
  const t = v.replace(',', '.').trim()
  if (!t) return undefined
  const n = Number(t)
  return Number.isFinite(n) ? n : undefined
}
