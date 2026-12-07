/**
 * Smoke test for the API — exercises every route without a network stack.
 * Run: npm test -w apps/api
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildServer, type NewListingInput } from "./app.js";
import { Store } from "./store.js";

/** A real database file, so check 13 can prove survival across a restart. */
const tempDirectory = mkdtempSync(join(tmpdir(), "rental-suites-"));
const sharedDatabase = join(tempDirectory, "test.sqlite");

const server = await buildServer({ databasePath: sharedDatabase });

async function run() {
  // 1. Health
  const health = await server.inject({ method: "GET", url: "/health" });
  assert.equal(health.statusCode, 200);

  // 2. Search grid returns only visible listings (4 of 5 — L0004 is reserved… actually reserved IS visible; rented/sold are hidden). Seed has no rented/sold, so all 5.
  const all = await server.inject({ method: "GET", url: "/listings" });
  assert.equal(all.statusCode, 200);
  assert.equal(all.json().length, 5);

  // 3. Filters: sales only
  const sales = await server.inject({ method: "GET", url: "/listings?type=sale" });
  assert.equal(sales.json().length, 2);
  for (const s of sales.json()) assert.equal(s.type, "sale");

  // 4. Filters: near a landmark within a distance
  const nearFalomo = await server.inject({
    method: "GET",
    url: "/listings?nearLandmark=Falomo&maxDistanceKm=1",
  });
  assert.equal(nearFalomo.json().length, 1);
  assert.equal(nearFalomo.json()[0].title, "Marina Heights 22B");

  // 5. Filters: max price excludes the ₦85m sale
  const cheap = await server.inject({ method: "GET", url: "/listings?type=sale&maxPrice=50000000" });
  assert.equal(cheap.json().length, 1);
  assert.equal(cheap.json()[0].title, "Oakfield Duplex, Ibadan Express");

  // 6. Showcase detail
  const detail = await server.inject({ method: "GET", url: "/listings/L0001" });
  assert.equal(detail.statusCode, 200);
  assert.equal(detail.json().priceDisplay, "₦2,400,000 / year");
  assert.ok(detail.json().photos.length >= 1);
  assert.ok(detail.json().proximity.landmark.includes("Lekki"));

  // 7. Missing listing → 404
  const missing = await server.inject({ method: "GET", url: "/listings/L9999" });
  assert.equal(missing.statusCode, 404);

  // 8. Post a new vacancy — signed in, so the owner is the real account.
  const registered = await server.inject({
    method: "POST",
    url: "/auth/register",
    body: { name: "Tester", email: "tester@example.ng", phone: "+234 800 000 0000", password: "hunter2hunter2", role: "landlord" },
  });
  assert.equal(registered.statusCode, 201, `register failed: ${registered.body}`);
  const token = registered.json().token as string;
  const authHeader = { Authorization: `Bearer ${token}` };

  const postBody: NewListingInput = {
    title: "Test Flat, Yaba",
    type: "rent",
    photos: ["/photos/test-1.jpg"],
    location: { city: "Lagos", address: "Herbert Macaulay Way, Yaba" },
    proximity: { landmark: "Yaba Market", distanceKm: 0.5 },
    price: { amount: 900_000 },
    bedrooms: 1,
    bathrooms: 1,
    owner: { id: "U9", name: "Tester", role: "landlord", contact: { phone: "+234 800 000 0000" } },
  };
  const posted = await server.inject({
    method: "POST",
    url: "/listings",
    headers: authHeader,
    body: postBody,
  });
  assert.equal(posted.statusCode, 201, `post failed: ${posted.body}`);
  const created = posted.json();
  assert.equal(created.status, "available");

  // 9. Posting validation: no photos → 400
  const noPhotos = await server.inject({
    method: "POST",
    url: "/listings",
    body: { ...postBody, photos: [] },
  });
  assert.equal(noPhotos.statusCode, 400);

  // 10. Session identity, then the lifecycle: available → under_enquiry → reserved → rented
  const whoAmI = await server.inject({ method: "GET", url: "/auth/me", headers: authHeader });
  assert.equal(whoAmI.statusCode, 200);
  assert.equal(whoAmI.json().user.email, "tester@example.ng");
  assert.equal(whoAmI.json().user.role, "landlord");

  // Duplicate email → 409
  const duplicate = await server.inject({
    method: "POST",
    url: "/auth/register",
    body: { name: "Tester", email: "tester@example.ng", password: "hunter2hunter2" },
  });
  assert.equal(duplicate.statusCode, 409);

  // Wrong password → 401
  const badLogin = await server.inject({
    method: "POST",
    url: "/auth/login",
    body: { email: "tester@example.ng", password: "wrong-password" },
  });
  assert.equal(badLogin.statusCode, 401);

  // An owner posting without a session is anonymous; with one, the account is the owner.
  const mine = await server.inject({ method: "GET", url: "/mine", headers: authHeader });
  assert.equal(mine.statusCode, 200);

  const toEnquiry = await server.inject({
    method: "PATCH",
    url: `/listings/${created.id}/status`,
    headers: authHeader,
    body: { status: "under_enquiry" },
  });
  assert.equal(toEnquiry.statusCode, 200, `flip failed: ${toEnquiry.body}`);
  const toReserved = await server.inject({
    method: "PATCH",
    url: `/listings/${created.id}/status`,
    headers: authHeader,
    body: { status: "reserved" },
  });
  assert.equal(toReserved.statusCode, 200);
  const toRented = await server.inject({
    method: "PATCH",
    url: `/listings/${created.id}/status`,
    headers: authHeader,
    body: { status: "rented" },
  });
  assert.equal(toRented.statusCode, 200);
  assert.equal(toRented.json().visibleInSearch, false);

  // 11. Terminal state: rented → available is illegal, and the 409 carries a
  //     real `allowed` array the client can render.
  const backwards = await server.inject({
    method: "PATCH",
    url: `/listings/${created.id}/status`,
    headers: authHeader,
    body: { status: "available" },
  });
  assert.equal(backwards.statusCode, 409);
  assert.deepEqual(backwards.json().allowed, []);

  // A signed-in user who does not own the listing is refused.
  const intruder = await server.inject({
    method: "POST",
    url: "/auth/register",
    body: { name: "Other", email: "other@example.ng", password: "hunter2hunter2" },
  });
  const intruderHeader = { Authorization: `Bearer ${intruder.json().token as string}` };
  const forbidden = await server.inject({
    method: "PATCH",
    url: `/listings/${created.id}/status`,
    headers: intruderHeader,
    body: { status: "available" },
  });
  assert.equal(forbidden.statusCode, 403);

  // 12. Rented listing disappears from the search grid (6 total, 5 visible)
  const afterRental = await server.inject({ method: "GET", url: "/listings" });
  assert.equal(afterRental.json().length, 5);

  // 13. Persistence: a listing written here survives a NEW server on the same
  //     database file — this is the check that proves it is not in-memory.
  await server.close();
  const reopened = await buildServer({ databasePath: sharedDatabase });
  const reread = await reopened.inject({ method: "GET", url: "/listings" });
  assert.equal(reread.statusCode, 200);
  assert.equal(reread.json().length, 5, "listings did not survive the restart");
  const rereadRented = await reopened.inject({ method: "GET", url: `/listings/${created.id}` });
  assert.equal(rereadRented.json().status, "rented");

  // 14. Enquiries land on the owner's inbox.
  const enquired = await reopened.inject({
    method: "POST",
    url: `/listings/L0001/enquiries`,
    body: { name: "Chidi", phone: "+234 700 000 0000", message: "Is the Lekki unit still available?" },
  });
  assert.equal(enquired.statusCode, 201);
  const enquiryCount = await reopened.inject({ method: "GET", url: "/listings/L0001/enquiries" });
  assert.equal(enquiryCount.statusCode, 200);
  assert.equal(enquiryCount.json().total, 1);

  await reopened.close();
  console.log("✓ API smoke test: all 14 checks passed");
}

await run();