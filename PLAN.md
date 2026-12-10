# NextRep — plan

A simple, installable (PWA) training log. Works offline, hosted on Cloudflare, code on GitHub.

## Features (v1)

| Area | What it does |
|---|---|
| **Exercises** | Exercises sorted into **groups** (Chest, Back, Legs, … seeded). Add, rename, delete, move between groups; add/rename/delete groups. Search. When adding an exercise to a workout or program you pick the group first. |
| **Programs** | Named templates = ordered list of exercises with optional target sets × reps. Create, edit, delete. |
| **Train** | Start a session either **empty** (ad-hoc) or **from a program**. During a session: add exercises from the list at any time, or **create a new exercise on the spot**. Log sets (weight × reps), tick them off, add/remove sets. Shows what you did last time for each exercise. Finish or discard. An unfinished session survives reloads/app closes. While a workout runs, a **timer bar** stays above the tabs on every screen: rest stopwatch (auto-restarts when a set is ticked, tap to restart) + total workout time. |
| **History** | List of finished sessions (date, duration, exercises, total sets/volume). Open one to see details, delete it. Optionally "repeat this workout". |

## Tech choices

- **Vite + React + TypeScript** — small, fast, standard.
- **vite-plugin-pwa** — manifest + service worker (offline, "Add to Home Screen" on iOS/Android).
- **Dexie (IndexedDB)** — the app reads/writes a local database (one per user on the device), so it works offline at the gym.
- **Cloudflare Worker + D1** — `/api/*` handles login, invites, admin and sync; D1 stores users and each user's data. Static files are served by Workers assets.
- **Sync** — local changes are marked dirty (deletes leave a tombstone) and pushed in the background; the server returns everything changed since the client's cursor. Last write wins.
- **Export / import JSON** — extra personal backup (Account tab).

## Login (invite only)

- **First admin:** when the database has no users, the app shows a setup screen that needs the `SETUP_CODE` secret.
- **Invites:** the admin creates single-use links (valid 7 days) on the Account tab. Only people with a link can create an account.
- **Admin tools:** list users, remove a user (deletes their data), create a password-reset link for a user (valid 2 days), revoke open invites.
- **Security:** PBKDF2 password hashes, random session tokens stored only as SHA-256 hashes, HttpOnly SameSite cookie (90 days, sliding),
  origin check on writes, login rate limit (10 failures / 15 min per email and per IP), invite/reset tokens stored hashed.

## Data model

```
Group     { id, name, order }
Exercise  { id, name, groupId?, eccentric?, createdAt }  // no groupId = "Other"; eccentric = show Ecc % column
Program   { id, name, items: [{ exerciseId, sets?, reps? }], createdAt }
Session   { id, name, programId?, startedAt, endedAt?, restStartedAt?,
            entries: [{ id, exerciseId, sets: [{ weight?, reps?, ecc?, done }] }] }
                                        // ecc = extra % load on the eccentric phase (dynamic machines)
```
A session with no `endedAt` is the active session (max one).

## Screens (bottom tab bar)

1. **Train** — start empty / pick a program → active session view
2. **History** — finished sessions → session detail
3. **Programs** — list → editor
4. **Exercises** — grouped list with search, add/rename/delete, groups
5. **Account** — sync status, admin (invites, users, reset links), backup export/import, log out

## Phases

1. **v1 (now, local):** everything above, runs with `npm run dev` (Vite + the Worker + a local D1).
2. **Ship:** `git init`, push to GitHub, then deploy (see below). Custom domain optional.
3. **Later (optional):** progress charts per exercise, rest-timer target with alert, change-own-password screen.

## Commands

```
npm install
npm run db:migrate:local   # create the local D1 tables (once, and after new migrations)
npm run dev                # app + API on http://localhost:5173 (setup code in .dev.vars)
npm run build              # production build to dist/
npm run preview            # serve the build (test PWA/offline)
```

### First deploy to Cloudflare

```
npx wrangler login
npx wrangler d1 create nextrep          # copy the database_id into wrangler.jsonc
npm run db:migrate:remote               # create the tables in the real database
npx wrangler secret put SETUP_CODE      # a long random code only you know
npm run deploy
```
Then open the site, enter the setup code and create your admin account. After that the setup screen is gone for good.
