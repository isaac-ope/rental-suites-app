# Deploying Rent & Suites

Two artefacts deploy separately: the **API** (Fastify + SQLite + photo uploads)
and the **web app** (static React bundle). The mobile client will talk to the
same API, so this document is also the mobile backend's contract.

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3001` | The port the API listens on |
| `HOST` | `0.0.0.0` | Bind address |
| `DATABASE_URL` | `apps/api/data/rental-suites.sqlite` | SQLite file. Point it at a persistent volume in production |
| `UPLOAD_DIR` | `apps/api/uploads` | Where uploaded photos are written |
| `UPLOADS_PREFIX` | `/uploads` | Public URL prefix for those photos |

## The two things that must survive a redeploy

1. **The SQLite file.** On Fly.io or Render, attach a volume and set
   `DATABASE_URL` to it. Without a volume, every deploy starts from the seed
   inventory and real listings disappear.
2. **The uploads directory.** Same reasoning — or move photos to object storage
   (Cloudflare R2 or S3) and serve them from a CDN instead. The `POST /uploads`
   handler is the only code that changes; nothing else knows where photos live.

## Recommended setup

**API — Fly.io (free tier fits):**
```bash
fly launch                      # from apps/api, once
fly volumes create rs_data --size 1
# set DATABASE_URL=/data/rental-suites.sqlite in fly.toml
fly deploy
```

**Web — Vercel or Netlify:**
```bash
bash scripts/build.sh            # outputs apps/web/dist
# point the host at apps/web/dist, SPA rewrite to index.html
```
Set the API origin so `/api/*` proxies to the Fly.io URL.

**Both together — Cloudflare Workers + Pages:** the monorepo already carries
`wrangler` at the root, so `npx wrangler dev` works if you would rather run
one platform for both.

## Before each deploy

```bash
bash scripts/test.sh    # API smoke test — 14 checks, includes restart survival
bash scripts/build.sh    # typecheck + bundle every package
```

Both must pass. The smoke test deliberately reopens a second server against the
same database file, so a persistence regression fails the suite rather than
surfacing in production.

## Scaling past SQLite

The handlers only ever talk to `Store` (`apps/api/src/store.ts`). Replacing
SQLite with Postgres means reimplementing that one class — the routes, the
shared listing model and both frontends stay exactly as they are.