/** Default groups and exercises given to every new account. */
const SEED: Record<string, string[]> = {
  Chest: ['Bench Press', 'Incline Dumbbell Press', 'Dips'],
  Back: ['Deadlift', 'Barbell Row', 'Pull-up', 'Lat Pulldown', 'Seated Cable Row'],
  Legs: ['Squat', 'Front Squat', 'Romanian Deadlift', 'Leg Press', 'Leg Curl', 'Leg Extension', 'Calf Raise', 'Lunge', 'Hip Thrust'],
  Shoulders: ['Overhead Press', 'Lateral Raise'],
  Arms: ['Bicep Curl', 'Tricep Pushdown'],
  Core: ['Plank'],
}

export function seedRecords(now: number) {
  const out: { tbl: string; id: string; data: Record<string, unknown> }[] = []
  let i = 0
  Object.entries(SEED).forEach(([group, exercises], order) => {
    const groupId = crypto.randomUUID()
    out.push({ tbl: 'groups', id: groupId, data: { id: groupId, name: group, order, updatedAt: now } })
    for (const name of exercises) {
      const id = crypto.randomUUID()
      out.push({ tbl: 'exercises', id, data: { id, name, groupId, createdAt: now + i++, updatedAt: now } })
    }
  })
  return out
}
