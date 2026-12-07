# apps/mobile — React Native client (phase 2)

The mobile client will import `@rental-suites/shared` and call the same
Fastify endpoints the web app uses (`/listings`, `/listings/:id`,
`POST /listings`, `PATCH /listings/:id/status`). Because the listing model
and screen logic are shared TypeScript, the mobile build is a frontend
over the existing API — not a rewrite.

## Plan
1. Expo SDK (managed workflow) with TypeScript.
2. Screens: search grid, showcase, post wizard, owner dashboard.
3. Photo capture on-device → object storage upload.
4. Push notifications for enquiry events (web doesn't need this — the API already emits status changes).

Nothing here builds yet; the app runs first on web and proves the flow.