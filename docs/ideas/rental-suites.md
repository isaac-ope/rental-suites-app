# Rent & Suites — Idea One-Pager

## Problem Statement
How might we let people **find** apartments to rent (or buy) through a showcase that puts photos, location, proximity to expressways/landmarks, and price front and centre — while giving landlords *and* vacating tenants a fast way to **post** the vacancy?

## Target Users
- **Searchers** — renters looking for a place; buyers looking for property for sale.
- **Posters** — landlords managing vacancies; tenants about to vacate who re-post their own unit.

## Success Criteria
- A poster can list a property in under 5 minutes.
- A searcher can judge proximity (expressway/landmark) without leaving the listing.
- Same showcase serves both rent and sale; one listing, one status lifecycle.

## Recommended Direction
Two interfaces, one listing model. A `Listing` is the single core entity:
`type (rent|sale) · photos[] · address · proximity (landmark/expressway, distance) · price · availability · owner (landlord | vacating tenant) · status`.

## Key Assumptions
1. **Rent and sale can share one listing model** — only `type` and price semantics differ. *(Validate: mock both in the demo — done.)*
2. **Vacating tenants are first-class posters**, not an afterthought. *(Validate: does the posting flow feel natural for someone without landlord tooling?)*
3. **Proximity is a filter, not a map product** — users search "near X landmark / expressway", they don't pan maps all day. *(Validate in demo feedback.)*
4. Enquiries can start as simple contact hand-off (phone/WhatsApp/email) before any in-app messaging.

## MVP Scope
- Search grid + filters (rent/sale, price, bedrooms, proximity)
- Listing showcase: photo gallery, location, proximity note, price, enquiry button
- Post-a-vacancy wizard (rent or sale)
- Owner dashboard: list own listings, see enquiries, flip status (Available → Enquired → Reserved → Rented/Sold)
- Basic auth (searcher + poster roles)

## Not Doing (and Why)
- **In-app chat** — email/WhatsApp hand-off is enough to validate demand; chat is a phase-2.
- **Payments / rent collection** — the marketplace is the product; money movement is someone else's problem for now.
- **Full interactive map** — proximity *labels and filters* deliver 90% of the value at 10% of the cost.
- **Agent/multi-agency accounts** — single-owner model first; agencies fit the same model later.
- **Ratings & reviews** — no transaction history yet, so reviews would be hollow.

## Architecture Decision — DECIDED 2026-12-07
**A + C: API-first monorepo.** Web app and mobile client are two frontends over one shared backend.

```
apps/
  web/        Next.js (TypeScript) — search + post interfaces, shareable links, PWA-ready
  mobile/     React Native (Expo) — same screens; phase 2 once web proves the flow
  api/        Node API (Fastify/NestJS) — one listing model, one status lifecycle
packages/
  shared/     TypeScript types + validation schemas for the Listing model (single source of truth)
infra/        Postgres + object storage (S3-compatible, e.g. Cloudflare R2/MinIO for Nigeria-friendly egress)
```

Rationale: mixed/unknown audience → build web first, keep the phone door open; React Native shares the TypeScript listing model and screen logic with web, so native is an incremental step, not a rewrite. Expo makes OTA updates trivial if connectivity is patchy.

## Decisions log
- 2026-12-07 — **Architecture: A + C** (Next.js web + React Native mobile over one API). Audience mixed/unknown → web-first.
- 2026-12-07 — **Launch geography: Nigeria** (currency: ₦ NGN; landmark/expressway seeds: Lekki–Ikate Expressway, Lekki Phase 1, Ikorodu Road, Airport Road, Murtala Muhammad Expressway; major cities: Lagos, Abuja, Port Harcourt, Ibadan).
- 2026-12-07 — **Fees: free at launch** (monetise after supply-side traction; revisit listing fee vs success fee with real data).

## Open Questions
- ~~Launch geography?~~ → Nigeria (resolved 2026-12-07)
- ~~Fee model at launch?~~ → Free (resolved 2026-12-07)
- Does the vacating-tenant flow need a handover-of-condition step (photos of the unit as left)?
- Which cities go live first (Lagos is the natural beachhead given supply density)?

## Artifacts
- Flow diagram + demo: `rental_suites_demo.html` (workspace artifact)