# ATOM.md — workspace task state

## COMPLETED
- Flow diagram, demo page, one-pager, architecture decision (A+C) VERIFIED
- Monorepo: `packages/shared`, `apps/api` (Fastify), `apps/web` (React+Vite) VERIFIED
- **SQLite persistence** via `apps/api/src/store.ts` on node:sqlite — no native compile VERIFIED (restart-survival check 13, plus a live restart: L0006 survived)
- **Auth**: scrypt passwords, register/login/logout/me, owner-scoped `/mine` VERIFIED (smoke checks 10; browser sign-in)
- **Photo uploads**: `POST /uploads` + static `/uploads/*` serving VERIFIED (curl upload returned a URL; browser upload path wired)
- **Enquiries**: post/list/inbox, auto-flip to `under_enquiry` VERIFIED (2 enquiries rendered in the browser inbox)
- **409 bug fixed**: `allowed` is now a real array, not a dropped function VERIFIED (deepEqual check 11)
- **Owner dashboard** with status flips VERIFIED (flipped L0006 to Reserved in the browser; allowed-transition buttons updated live)
- Smoke test extended 12 → **14 checks**, all passing; `scripts/build.sh` typechecks every package
- `DEPLOY.md` written; `.gitignore` excludes the db and uploads
- **Photo pipeline fixed** VERIFIED in the browser: `/uploads` proxied in vite.config, real 320×180 PNG served (naturalWidth=320), missing seed photos hide their frames via onError; console clean
- Git commits `bfde01d` + `e66c9f2`

## ACTIVE
- Dev servers running: API :3001, web :5174 (5173 was taken)

## BLOCKED
- (nothing blocked)

## NEXT
- Mobile client: init Expo app in `apps/mobile` (the stub's plan stands)
- Object storage (R2/S3) instead of the local uploads dir, when deploying
- Hosted deploy: Fly.io for the API, Vercel for web (see DEPLOY.md)
- Enquiry reply path — inbox is read-only today
- Vacating-tenant handover-of-condition step (open question)

## RELEVANT FILES
- `packages/shared/src/index.ts` — the single listing model
- `apps/api/src/store.ts` — SQLite layer (the Postgres swap point)
- `apps/api/src/auth.ts` — scrypt hashing + session store
- `apps/api/src/app.ts` — all routes
- `apps/api/src/smoke-test.ts` — 14 checks
- `apps/web/src/App.tsx` — browse / post / dashboard interfaces
- `DEPLOY.md` — env vars, volume warnings, platform recipes

## DECISIONS
- Rent and sale share ONE listing model; `type` field only
- Vacating tenants are first-class posters (role: `vacating_tenant`)
- Architecture: A+C — web app + native mobile over one shared API
- Launch geography: Nigeria (₦, Lagos/Abuja/PH/Ibadan seeds)
- Fees: free at launch
- SQLite over better-sqlite3 — node:sqlite is built in, so no compile step
- Sessions are opaque in-memory tokens; swap for JWT/Redis when scaling out

## CONSTRAINTS
- Workspace path contains "&" → npm lifecycle scripts break under cmd.exe; use `scripts/*.sh` wrappers. Also breaks `curl -F` with relative paths from that cwd — run such probes from /tmp
- Windows 10, Python 3.11.9, Node 24.18.0, bash = Git Bash

## ENVIRONMENT
- Node 24.18.0 exposes `node:sqlite` (DatabaseSync) natively — confirmed

## DISCOVERIES & GOTCHAS
- `&` in folder name splits npm scripts and curl's `-F` file args
- `ui_verify` click/assert need `selector`; text matching is unsupported
- Managed browser snapshots race React renders — wait ~2.5s then re-read
- `Record<string,string>` widened globally by perl also hit unrelated maps; scope such edits

## OPEN QUESTIONS
- Which cities go live first? (Lagos suggested)
- Handover-of-condition step for vacating tenants?
- Fee model after launch?