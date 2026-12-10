import { hashPassword, randomToken, safeEqual, sha256, verifyPassword } from './crypto'
import { seedRecords } from './seed'

const SESSION_DAYS = 90
const INVITE_DAYS = 7
const RESET_DAYS = 2
const DAY = 86_400_000
const COOKIE = 'nr_session'
const SYNC_TABLES = new Set(['exercises', 'groups', 'programs', 'sessions'])
const PULL_LIMIT = 500
const MAX_PUSH = 500
const MAX_RECORD_BYTES = 200_000
const LOGIN_MAX_FAILS = 10
const LOGIN_WINDOW = 15 * 60_000

interface User {
  id: string
  email: string
  name: string
  password_hash: string
  is_admin: number
  created_at: number
}

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

const json = (data: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(data), {
    ...init,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...init.headers },
  })

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    if (!url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 })
    try {
      // CSRF: state-changing requests must come from our own origin.
      if (req.method !== 'GET') {
        const origin = req.headers.get('origin')
        if (origin && origin !== url.origin) throw new HttpError(403, 'Bad origin')
      }
      return await route(req, env, url)
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message }, { status: err.status })
      console.error(err)
      return json({ error: 'Server error' }, { status: 500 })
    }
  },
} satisfies ExportedHandler<Env>

async function route(req: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.slice('/api'.length)
  const m = req.method
  let p: RegExpMatchArray | null

  if (m === 'GET' && path === '/status') {
    return json({ needsSetup: !(await anyUser(env)) })
  }
  if (m === 'POST' && path === '/setup') return setup(req, env, url)
  if (m === 'POST' && path === '/login') return login(req, env, url)
  if (m === 'POST' && path === '/logout') return logout(req, env, url)
  if (m === 'GET' && (p = path.match(/^\/invites\/([\w-]+)$/))) return inviteInfo(env, p[1])
  if (m === 'POST' && (p = path.match(/^\/invites\/([\w-]+)\/accept$/))) return acceptInvite(req, env, url, p[1])

  const user = await requireUser(req, env)
  if (m === 'GET' && path === '/me') return json(publicUser(user))
  if (m === 'POST' && path === '/sync') return sync(req, env, user)

  if (!user.is_admin) throw new HttpError(403, 'Admins only')
  if (m === 'GET' && path === '/admin/users') {
    const { results } = await env.DB.prepare(
      'SELECT id, email, name, is_admin, created_at FROM users ORDER BY created_at',
    ).all()
    return json(results)
  }
  if (m === 'DELETE' && (p = path.match(/^\/admin\/users\/([\w-]+)$/))) {
    if (p[1] === user.id) throw new HttpError(400, "You can't remove yourself")
    await env.DB.batch([
      env.DB.prepare('DELETE FROM records WHERE user_id = ?').bind(p[1]),
      env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(p[1]),
      env.DB.prepare('DELETE FROM invites WHERE user_id = ?').bind(p[1]),
      env.DB.prepare('DELETE FROM users WHERE id = ? AND is_admin = 0').bind(p[1]),
    ])
    return json({ ok: true })
  }
  if (m === 'POST' && (p = path.match(/^\/admin\/users\/([\w-]+)\/reset$/))) {
    const target = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(p[1]).first()
    if (!target) throw new HttpError(404, 'No such user')
    return json(await createLink(env, url, user, 'reset', { userId: p[1] }))
  }
  if (m === 'GET' && path === '/admin/invites') {
    const { results } = await env.DB.prepare(
      `SELECT token_hash AS id, note, created_at, expires_at FROM invites
       WHERE kind = 'invite' AND used_at IS NULL AND expires_at > ? ORDER BY created_at DESC`,
    ).bind(Date.now()).all()
    return json(results)
  }
  if (m === 'POST' && path === '/admin/invites') {
    const body = await readJson<{ note?: string }>(req)
    return json(await createLink(env, url, user, 'invite', { note: str(body.note, 0, 100) || null }))
  }
  if (m === 'DELETE' && (p = path.match(/^\/admin\/invites\/([\w-]+)$/))) {
    await env.DB.prepare("DELETE FROM invites WHERE token_hash = ? AND kind = 'invite'").bind(p[1]).run()
    return json({ ok: true })
  }

  throw new HttpError(404, 'Not found')
}

// ---------- auth ----------

async function setup(req: Request, env: Env, url: URL) {
  if (!env.SETUP_CODE) throw new HttpError(500, 'SETUP_CODE is not configured on the server')
  const body = await readJson<{ code?: string; name?: string; email?: string; password?: string }>(req)
  if (await anyUser(env)) throw new HttpError(409, 'Setup is already done')
  if (!(await safeEqual(String(body.code ?? ''), env.SETUP_CODE))) throw new HttpError(403, 'Wrong setup code')
  const user = await createUser(env, body, true)
  return startSession(env, url, user)
}

async function login(req: Request, env: Env, url: URL) {
  const body = await readJson<{ email?: string; password?: string }>(req)
  const email = String(body.email ?? '').trim().toLowerCase()
  const keys = [`email:${email}`, `ip:${req.headers.get('cf-connecting-ip') ?? 'local'}`]
  await checkRateLimit(env, keys)

  const user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first<User>()
  const ok = user ? await verifyPassword(String(body.password ?? ''), user.password_hash) : false
  if (!user || !ok) {
    await recordFailure(env, keys)
    throw new HttpError(401, 'Wrong email or password')
  }
  await env.DB.prepare('DELETE FROM login_attempts WHERE key = ?').bind(keys[0]).run()
  return startSession(env, url, user)
}

async function logout(req: Request, env: Env, url: URL) {
  const token = getCookie(req, COOKIE)
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run()
  return json({ ok: true }, { headers: { 'set-cookie': cookie(url, '', 0) } })
}

async function requireUser(req: Request, env: Env): Promise<User> {
  const token = getCookie(req, COOKIE)
  if (!token) throw new HttpError(401, 'Not logged in')
  const hash = await sha256(token)
  const row = await env.DB.prepare(
    `SELECT u.*, s.expires_at AS session_expires FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`,
  ).bind(hash, Date.now()).first<User & { session_expires: number }>()
  if (!row) throw new HttpError(401, 'Not logged in')
  // Sliding expiry: extend sessions that are used, at most once a day.
  if (row.session_expires - Date.now() < (SESSION_DAYS - 1) * DAY) {
    await env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?')
      .bind(Date.now() + SESSION_DAYS * DAY, hash).run()
  }
  return row
}

async function startSession(env: Env, url: URL, user: User) {
  const token = randomToken()
  const now = Date.now()
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
    env.DB.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
      .bind(await sha256(token), user.id, now, now + SESSION_DAYS * DAY),
  ])
  return json(publicUser(user), { headers: { 'set-cookie': cookie(url, token, SESSION_DAYS * 86400) } })
}

async function checkRateLimit(env: Env, keys: string[]) {
  const since = Date.now() - LOGIN_WINDOW
  for (const key of keys) {
    const row = await env.DB.prepare('SELECT count, window_start FROM login_attempts WHERE key = ?')
      .bind(key).first<{ count: number; window_start: number }>()
    if (row && row.window_start > since && row.count >= LOGIN_MAX_FAILS) {
      throw new HttpError(429, 'Too many attempts. Try again in 15 minutes.')
    }
  }
}

async function recordFailure(env: Env, keys: string[]) {
  const now = Date.now()
  await env.DB.batch(keys.map((key) =>
    env.DB.prepare(
      `INSERT INTO login_attempts (key, count, window_start) VALUES (?1, 1, ?2)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN window_start < ?3 THEN 1 ELSE count + 1 END,
         window_start = CASE WHEN window_start < ?3 THEN ?2 ELSE window_start END`,
    ).bind(key, now, now - LOGIN_WINDOW),
  ))
}

// ---------- invites & password resets ----------

async function createLink(env: Env, url: URL, admin: User, kind: 'invite' | 'reset', opts: { note?: string | null; userId?: string }) {
  const token = randomToken()
  const now = Date.now()
  const expires = now + (kind === 'invite' ? INVITE_DAYS : RESET_DAYS) * DAY
  await env.DB.prepare(
    `INSERT INTO invites (token_hash, kind, note, user_id, created_by, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).bind(await sha256(token), kind, opts.note ?? null, opts.userId ?? null, admin.id, now, expires).run()
  return { url: `${url.origin}/invite/${token}`, expiresAt: expires }
}

async function findLink(env: Env, token: string) {
  return env.DB.prepare(
    `SELECT i.*, u.name AS user_name, u.email AS user_email FROM invites i
     LEFT JOIN users u ON u.id = i.user_id
     WHERE i.token_hash = ? AND i.used_at IS NULL AND i.expires_at > ?`,
  ).bind(await sha256(token), Date.now()).first<{
    token_hash: string; kind: 'invite' | 'reset'; user_id: string | null; user_name: string | null; user_email: string | null
  }>()
}

async function inviteInfo(env: Env, token: string) {
  const link = await findLink(env, token)
  if (!link) throw new HttpError(404, 'This link is invalid, used or expired.')
  return json({ kind: link.kind, name: link.user_name, email: link.user_email })
}

async function acceptInvite(req: Request, env: Env, url: URL, token: string) {
  const link = await findLink(env, token)
  if (!link) throw new HttpError(404, 'This link is invalid, used or expired.')
  const body = await readJson<{ name?: string; email?: string; password?: string }>(req)

  // Mark used first (only one request can win), then do the work.
  const claim = await env.DB.prepare('UPDATE invites SET used_at = ? WHERE token_hash = ? AND used_at IS NULL')
    .bind(Date.now(), link.token_hash).run()
  if (!claim.meta.changes) throw new HttpError(404, 'This link has already been used.')

  try {
    if (link.kind === 'reset') {
      const password = checkPassword(body.password)
      await env.DB.batch([
        env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(password), link.user_id),
        env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(link.user_id),
      ])
      const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(link.user_id).first<User>()
      return startSession(env, url, user!)
    }
    const user = await createUser(env, body, false)
    return startSession(env, url, user)
  } catch (err) {
    // Let the person fix their input and retry with the same link.
    await env.DB.prepare('UPDATE invites SET used_at = NULL WHERE token_hash = ?').bind(link.token_hash).run()
    throw err
  }
}

async function createUser(env: Env, body: { name?: string; email?: string; password?: string }, isAdmin: boolean) {
  const name = str(body.name, 1, 60)
  if (!name) throw new HttpError(400, 'Enter your name')
  const email = String(body.email ?? '').trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw new HttpError(400, 'Enter a valid email')
  const password = checkPassword(body.password)
  if (await env.DB.prepare('SELECT 1 FROM users WHERE email = ?').bind(email).first()) {
    throw new HttpError(409, 'An account with this email already exists')
  }
  const now = Date.now()
  const user: User = {
    id: crypto.randomUUID(), email, name, password_hash: await hashPassword(password), is_admin: isAdmin ? 1 : 0, created_at: now,
  }
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id, email, name, password_hash, is_admin, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(user.id, user.email, user.name, user.password_hash, user.is_admin, user.created_at),
    ...seedRecords(now).map((r, i) =>
      env.DB.prepare('INSERT INTO records (user_id, tbl, id, data, deleted, updated_at, rev) VALUES (?, ?, ?, ?, 0, ?, ?)')
        .bind(user.id, r.tbl, r.id, JSON.stringify(r.data), now, i + 1),
    ),
  ])
  return user
}

function checkPassword(pw: unknown) {
  const password = String(pw ?? '')
  if (password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters')
  if (password.length > 200) throw new HttpError(400, 'Password is too long')
  return password
}

// ---------- sync ----------

interface Change {
  table: string
  id: string
  data: unknown
  deleted: boolean
  updatedAt: number
}

/**
 * Push local changes (last write wins by updatedAt), then return everything
 * changed since the client's cursor.
 */
async function sync(req: Request, env: Env, user: User) {
  const body = await readJson<{ since?: number; changes?: Change[] }>(req)
  const changes = Array.isArray(body.changes) ? body.changes : []
  if (changes.length > MAX_PUSH) throw new HttpError(413, 'Too many changes in one request')

  const stmts = changes.map((c) => {
    if (!SYNC_TABLES.has(c.table) || typeof c.id !== 'string' || !c.id || c.id.length > 100) {
      throw new HttpError(400, 'Bad change')
    }
    const updatedAt = Number(c.updatedAt)
    if (!Number.isFinite(updatedAt)) throw new HttpError(400, 'Bad updatedAt')
    const data = c.deleted ? null : JSON.stringify(c.data)
    if (data && data.length > MAX_RECORD_BYTES) throw new HttpError(413, 'Record too large')
    return env.DB.prepare(
      `INSERT INTO records (user_id, tbl, id, data, deleted, updated_at, rev)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, (SELECT COALESCE(MAX(rev), 0) + 1 FROM records WHERE user_id = ?1))
       ON CONFLICT(user_id, tbl, id) DO UPDATE SET
         data = excluded.data, deleted = excluded.deleted, updated_at = excluded.updated_at, rev = excluded.rev
       WHERE excluded.updated_at > records.updated_at`,
    ).bind(user.id, c.table, c.id, data, c.deleted ? 1 : 0, updatedAt)
  })
  if (stmts.length) await env.DB.batch(stmts)

  const since = Number(body.since) || 0
  const { results } = await env.DB.prepare(
    `SELECT tbl, id, data, deleted, updated_at, rev FROM records
     WHERE user_id = ? AND rev > ? ORDER BY rev LIMIT ?`,
  ).bind(user.id, since, PULL_LIMIT).all<{ tbl: string; id: string; data: string | null; deleted: number; updated_at: number; rev: number }>()

  return json({
    changes: results.map((r) => ({
      table: r.tbl, id: r.id, data: r.data ? JSON.parse(r.data) : null, deleted: !!r.deleted, updatedAt: r.updated_at,
    })),
    cursor: results.length ? results[results.length - 1].rev : since,
    more: results.length === PULL_LIMIT,
  })
}

// ---------- helpers ----------

async function anyUser(env: Env) {
  return !!(await env.DB.prepare('SELECT 1 FROM users LIMIT 1').first())
}

function publicUser(u: User) {
  return { id: u.id, email: u.email, name: u.name, isAdmin: !!u.is_admin }
}

async function readJson<T>(req: Request): Promise<T> {
  if (!req.headers.get('content-type')?.includes('application/json')) throw new HttpError(415, 'Expected JSON')
  try {
    const v = await req.json()
    if (!v || typeof v !== 'object') throw new Error()
    return v as T
  } catch {
    throw new HttpError(400, 'Invalid JSON')
  }
}

function str(v: unknown, min: number, max: number) {
  const s = String(v ?? '').trim()
  return s.length >= min && s.length <= max ? s : ''
}

function getCookie(req: Request, name: string) {
  const header = req.headers.get('cookie') ?? ''
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=')
    if (k === name) return v.join('=')
  }
  return null
}

function cookie(url: URL, value: string, maxAge: number) {
  const secure = url.protocol === 'https:' ? '; Secure' : ''
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`
}
