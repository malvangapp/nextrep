import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { api, type User } from '../api'

function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="auth">
      <img src="/favicon.svg" alt="" className="auth-logo" />
      <h1>{title}</h1>
      {subtitle && <p className="muted">{subtitle}</p>}
      {children}
    </div>
  )
}

function useSubmit(fn: () => Promise<void>) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, onSubmit }
}

function Field(props: { label: string; type?: string; value: string; onChange: (v: string) => void; autoComplete?: string; autoFocus?: boolean }) {
  return (
    <label className="field">
      <span>{props.label}</span>
      <input
        type={props.type ?? 'text'}
        value={props.value}
        autoComplete={props.autoComplete}
        autoFocus={props.autoFocus}
        onChange={(e) => props.onChange(e.target.value)}
        required
      />
    </label>
  )
}

export function LoginScreen({ onLogin }: { onLogin: (u: User) => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const { busy, error, onSubmit } = useSubmit(async () => {
    onLogin(await api<User>('/login', { body: { email, password } }))
  })
  return (
    <AuthLayout title="NextRep" subtitle="Log in to continue.">
      <form onSubmit={onSubmit} className="auth-form">
        <Field label="Email" type="email" value={email} onChange={setEmail} autoComplete="username" autoFocus />
        <Field label="Password" type="password" value={password} onChange={setPassword} autoComplete="current-password" />
        {error && <p className="error">{error}</p>}
        <button className="primary big" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
      </form>
      <p className="muted small center">NextRep is invite only. Ask the admin for an invite link.</p>
    </AuthLayout>
  )
}

export function SetupScreen({ onLogin }: { onLogin: (u: User) => void }) {
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const { busy, error, onSubmit } = useSubmit(async () => {
    onLogin(await api<User>('/setup', { body: { code, name, email, password } }))
  })
  return (
    <AuthLayout title="Set up NextRep" subtitle="Create the admin account. You need the setup code configured on the server.">
      <form onSubmit={onSubmit} className="auth-form">
        <Field label="Setup code" type="password" value={code} onChange={setCode} autoComplete="off" autoFocus />
        <Field label="Your name" value={name} onChange={setName} autoComplete="name" />
        <Field label="Email" type="email" value={email} onChange={setEmail} autoComplete="username" />
        <Field label="Password (min. 8 characters)" type="password" value={password} onChange={setPassword} autoComplete="new-password" />
        {error && <p className="error">{error}</p>}
        <button className="primary big" disabled={busy}>{busy ? 'Creating…' : 'Create admin account'}</button>
      </form>
    </AuthLayout>
  )
}

export function InviteScreen({ token, onLogin, onCancel }: { token: string; onLogin: (u: User) => void; onCancel: () => void }) {
  const [info, setInfo] = useState<{ kind: 'invite' | 'reset'; name?: string; email?: string } | null>(null)
  const [loadError, setLoadError] = useState('')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  useEffect(() => {
    api<{ kind: 'invite' | 'reset'; name?: string; email?: string }>(`/invites/${encodeURIComponent(token)}`)
      .then(setInfo)
      .catch((err) => setLoadError(err.message))
  }, [token])

  const { busy, error, onSubmit } = useSubmit(async () => {
    onLogin(await api<User>(`/invites/${encodeURIComponent(token)}/accept`, { body: { name, email, password } }))
  })

  if (loadError) {
    return (
      <AuthLayout title="Link not valid" subtitle={loadError}>
        <button className="secondary big" onClick={onCancel}>Go to login</button>
      </AuthLayout>
    )
  }
  if (!info) return <AuthLayout title="NextRep" subtitle="Checking link…">{null}</AuthLayout>

  if (info.kind === 'reset') {
    return (
      <AuthLayout title="Choose a new password" subtitle={`For ${info.name} (${info.email})`}>
        <form onSubmit={onSubmit} className="auth-form">
          <Field label="New password (min. 8 characters)" type="password" value={password} onChange={setPassword} autoComplete="new-password" autoFocus />
          {error && <p className="error">{error}</p>}
          <button className="primary big" disabled={busy}>{busy ? 'Saving…' : 'Save and log in'}</button>
        </form>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout title="You're invited to NextRep" subtitle="Create your account.">
      <form onSubmit={onSubmit} className="auth-form">
        <Field label="Your name" value={name} onChange={setName} autoComplete="name" autoFocus />
        <Field label="Email" type="email" value={email} onChange={setEmail} autoComplete="username" />
        <Field label="Password (min. 8 characters)" type="password" value={password} onChange={setPassword} autoComplete="new-password" />
        {error && <p className="error">{error}</p>}
        <button className="primary big" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
      </form>
    </AuthLayout>
  )
}
