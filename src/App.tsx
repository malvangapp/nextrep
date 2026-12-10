import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './db'
import type { User } from './api'
import TimerBar from './components/TimerBar'
import TrainScreen from './screens/Train'
import HistoryScreen from './screens/History'
import ProgramsScreen from './screens/Programs'
import ExercisesScreen from './screens/Exercises'
import AccountScreen from './screens/Account'

const TABS = [
  { id: 'train', label: 'Train', icon: '▶' },
  { id: 'history', label: 'History', icon: '☰' },
  { id: 'programs', label: 'Programs', icon: '▦' },
  { id: 'exercises', label: 'Exercises', icon: '✚' },
  { id: 'account', label: 'Account', icon: '◉' },
] as const

export type Tab = (typeof TABS)[number]['id']

export default function App({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [tab, setTab] = useState<Tab>('train')
  const active = useLiveQuery(async () => (await db.sessions.toArray()).find((s) => !s.endedAt), [])

  return (
    <div className={active ? 'app has-timer' : 'app'}>
      {active && <TimerBar session={active} onOpen={() => setTab('train')} />}
      <main className="content">
        {tab === 'train' && <TrainScreen />}
        {tab === 'history' && <HistoryScreen onRepeat={() => setTab('train')} />}
        {tab === 'programs' && <ProgramsScreen onStarted={() => setTab('train')} />}
        {tab === 'exercises' && <ExercisesScreen />}
        {tab === 'account' && <AccountScreen user={user} onLogout={onLogout} />}
      </main>
      <nav className="tabbar">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={tab === t.id ? 'tab active' : 'tab'}
            onClick={() => setTab(t.id)}
          >
            <span className="tab-icon">{t.icon}</span>
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}
