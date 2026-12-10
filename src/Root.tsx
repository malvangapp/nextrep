import { useCallback, useEffect, useState } from 'react'
import { api, ApiError, cachedUser, cacheUser, type User } from './api'
import { openUserDb } from './db'
import { startSync } from './sync'
import App from './App'
import { InviteScreen, LoginScreen, SetupScreen } from './screens/Auth'

const inviteToken = () => location.pathname.match(/^\/invite\/([\w-]+)$/)?.[1] ?? null

/** Decides between invite / setup / login screens and the app. */
export default function Root() {
  const [user, setUser] = useState<User | null>(() => (inviteToken() ? null : cachedUser()))
  const [invite, setInvite] = useState(inviteToken)

  const login = useCallback((u: User) => {
    cacheUser(u)
    if (inviteToken()) history.replaceState(null, '', '/')
    setInvite(null)
    setUser(u)
  }, [])

  /** Session gone (expired, removed by admin): back to login. Local data stays on the device. */
  const sessionLost = useCallback(() => {
    cacheUser(null)
    setUser(null)
  }, [])

  // Refresh the cached profile when online; drop it if the session is invalid.
  useEffect(() => {
    if (!user) return
    api<User>('/me')
      .then((me) => { cacheUser(me); if (JSON.stringify(me) !== JSON.stringify(user)) setUser(me) })
      .catch((err) => { if (err instanceof ApiError && err.status === 401) sessionLost() })
  }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (invite) {
    return <InviteScreen token={invite} onLogin={login} onCancel={() => { history.replaceState(null, '', '/'); setInvite(null) }} />
  }
  if (!user) return <LoggedOut onLogin={login} />
  return <SignedIn key={user.id} user={user} onLogout={sessionLost} />
}

function SignedIn({ user, onLogout }: { user: User; onLogout: () => void }) {
  openUserDb(user.id)
  useEffect(() => startSync(onLogout), [onLogout])
  return <App user={user} onLogout={onLogout} />
}

function LoggedOut({ onLogin }: { onLogin: (u: User) => void }) {
  const [state, setState] = useState<'loading' | 'setup' | 'login' | 'offline'>('loading')
  const check = useCallback(() => {
    setState('loading')
    api<{ needsSetup: boolean }>('/status')
      .then((s) => setState(s.needsSetup ? 'setup' : 'login'))
      .catch(() => setState('offline'))
  }, [])
  useEffect(check, [check])

  if (state === 'loading') return null
  if (state === 'setup') return <SetupScreen onLogin={onLogin} />
  if (state === 'offline') {
    return (
      <div className="auth">
        <h1>No connection</h1>
        <p className="muted">You need to be online to log in. After that NextRep works offline.</p>
        <button className="primary big" onClick={check}>Try again</button>
      </div>
    )
  }
  return <LoginScreen onLogin={onLogin} />
}
