import { useCallback, useEffect, useRef, useState } from 'react'
import { api, cacheUser, type User } from '../api'
import { db, exportData, importData } from '../db'
import { pendingCount, syncNow, useSyncStatus } from '../sync'
import { fmtDate } from '../util'
import { isStandalone, viewportLog } from '../viewport'

export default function AccountScreen({ user, onLogout }: { user: User; onLogout: () => void }) {
  const logout = async () => {
    await syncNow()
    const pending = await pendingCount()
    if (pending > 0 && !confirm(`${pending} change(s) haven't reached the server yet (no connection?). Log out anyway and lose them?`)) return
    if (pending === 0 && !confirm('Log out? Your data stays safe on the server.')) return
    await api('/logout', { body: {} }).catch(() => {})
    // Remove this user's data from the device; it is on the server.
    await db.delete()
    cacheUser(null)
    onLogout()
  }

  return (
    <section>
      <h1>Account</h1>
      <div className="card">
        <h3>{user.name}</h3>
        <p className="muted small">{user.email}{user.isAdmin ? ' · Admin' : ''}</p>
      </div>

      <SyncCard />
      {user.isAdmin && <AdminSection me={user} />}
      <DataSection />

      <button className="danger big" onClick={logout}>Log out</button>
      <DeviceInfo />
    </section>
  )
}

/** Small diagnostics line for layout problems on phones. */
function DeviceInfo() {
  const [info, setInfo] = useState('')
  useEffect(() => {
    const probe = document.createElement('div')
    probe.style.cssText =
      'position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)'
    document.body.appendChild(probe)
    const cs = getComputedStyle(probe)
    const app = document.documentElement.style.getPropertyValue('--app-h') || 'auto'
    const vv = window.visualViewport ? Math.round(window.visualViewport.height) : '-'
    setInfo(
      `Display: viewport ${innerHeight} · visual ${vv} · screen ${screen.width}×${screen.height} · app ${app} · ` +
      `safe top ${parseInt(cs.paddingTop)} bottom ${parseInt(cs.paddingBottom)} · ` +
      `${isStandalone() ? 'home-screen app' : 'browser'}` +
      (viewportLog.length ? ` · ${viewportLog.join(', ')} · scrollY ${Math.round(scrollY)}` : ''),
    )
    probe.remove()
  }, [])
  return <p className="muted small center device-info">{info}</p>
}

function SyncCard() {
  const s = useSyncStatus()
  const label = {
    idle: s.lastSync ? `Synced ${new Date(s.lastSync).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}` : 'Not synced yet',
    syncing: 'Syncing…',
    offline: 'Offline. Changes are saved on this device.',
    error: `Sync error: ${s.error}`,
    unauthorized: 'Logged out',
  }[s.state]
  return (
    <div className="card sync-card">
      <div>
        <h3>Sync</h3>
        <p className="muted small">
          {label}
          {s.pending > 0 && s.state !== 'syncing' ? ` · ${s.pending} change(s) waiting` : ''}
        </p>
      </div>
      <button className="secondary" onClick={() => syncNow()} disabled={s.state === 'syncing'}>Sync now</button>
    </div>
  )
}

interface AdminUser { id: string; email: string; name: string; is_admin: number; created_at: number }
interface Invite { id: string; note: string | null; created_at: number; expires_at: number }

function AdminSection({ me }: { me: User }) {
  const [users, setUsers] = useState<AdminUser[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [link, setLink] = useState<{ url: string; title: string } | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const [u, i] = await Promise.all([api<AdminUser[]>('/admin/users'), api<Invite[]>('/admin/invites')])
      setUsers(u)
      setInvites(i)
      setError('')
    } catch (err) {
      setError((err as Error).message)
    }
  }, [])
  useEffect(() => { void load() }, [load])

  const run = async (fn: () => Promise<void>) => {
    try {
      await fn()
      await load()
    } catch (err) {
      alert((err as Error).message)
    }
  }

  const invite = () => run(async () => {
    const note = prompt('Who is this invite for? (optional, only for you)')
    if (note === null) return
    const res = await api<{ url: string }>('/admin/invites', { body: { note } })
    setLink({ url: res.url, title: `Invite link${note ? ` for ${note}` : ''} (valid 7 days, single use)` })
  })

  const resetLink = (u: AdminUser) => run(async () => {
    const res = await api<{ url: string }>(`/admin/users/${u.id}/reset`, { body: {} })
    setLink({ url: res.url, title: `Password reset link for ${u.name} (valid 2 days)` })
  })

  const remove = (u: AdminUser) => run(async () => {
    if (!confirm(`Remove ${u.name} (${u.email})? Their account and all their training data are deleted permanently.`)) return
    await api(`/admin/users/${u.id}`, { method: 'DELETE' })
  })

  const revoke = (i: Invite) => run(async () => {
    if (!confirm('Revoke this invite link?')) return
    await api(`/admin/invites/${i.id}`, { method: 'DELETE' })
  })

  return (
    <div>
      <h2>Admin</h2>
      {error && <p className="error">{error}</p>}
      <button className="secondary big" onClick={invite}>＋ Invite someone</button>
      {link && <LinkBox {...link} onClose={() => setLink(null)} />}

      <h3 className="sub">Users</h3>
      <ul className="list">
        {users.map((u) => (
          <li key={u.id} className="row static">
            <span className="grow">
              {u.name}{u.is_admin ? ' (admin)' : ''}
              <span className="muted small block">{u.email}</span>
            </span>
            {u.id !== me.id && (
              <span className="card-tools">
                <button className="icon" onClick={() => resetLink(u)} aria-label="Password reset link" title="Password reset link">⚿</button>
                <button className="icon" onClick={() => remove(u)} aria-label="Remove user" title="Remove user">✕</button>
              </span>
            )}
          </li>
        ))}
      </ul>

      {invites.length > 0 && (
        <>
          <h3 className="sub">Open invites</h3>
          <ul className="list">
            {invites.map((i) => (
              <li key={i.id} className="row static">
                <span className="grow">
                  {i.note || 'Invite'}
                  <span className="muted small block">Expires {fmtDate(i.expires_at)}</span>
                </span>
                <button className="icon" onClick={() => revoke(i)} aria-label="Revoke invite">✕</button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

function LinkBox({ url, title, onClose }: { url: string; title: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      prompt('Copy this link:', url)
    }
  }
  const share = () => navigator.share?.({ title: 'NextRep', text: title, url }).catch(() => {})
  return (
    <div className="card linkbox">
      <p className="small">{title}. Send it to the person. It's only shown once.</p>
      <input className="search" readOnly value={url} onFocus={(e) => e.target.select()} />
      <div className="actions">
        <button className="primary" onClick={copy}>{copied ? 'Copied ✓' : 'Copy link'}</button>
        {'share' in navigator && <button className="secondary" onClick={share}>Share…</button>}
        <button className="ghost" onClick={onClose}>Done</button>
      </div>
    </div>
  )
}

function DataSection() {
  const fileRef = useRef<HTMLInputElement>(null)

  const doExport = async () => {
    const data = await exportData()
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `nextrep-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const doImport = async (file: File) => {
    try {
      const data = JSON.parse(await file.text())
      if (!confirm('Replace ALL your data with this backup? This also replaces it on the server.')) return
      await importData(data)
      alert('Backup restored.')
    } catch (err) {
      alert(`Import failed: ${(err as Error).message}`)
    }
  }

  return (
    <div className="data">
      <h2>Backup</h2>
      <p className="muted small">Your data syncs to the server. You can also keep your own backup file.</p>
      <div className="actions">
        <button className="secondary" onClick={doExport}>Export backup</button>
        <button className="secondary" onClick={() => fileRef.current?.click()}>Import backup</button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) doImport(f)
          e.target.value = ''
        }}
      />
    </div>
  )
}
