import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import { mkdirSync, writeFileSync, createReadStream, existsSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import {
  type Listing,
  type ListingFilters,
  type ListingStatus,
  type PosterRole,
  canTransition,
  formatPrice,
  isVisibleInSearch,
  matchesFilters,
  STATUS_FLOW,
} from "@rental-suites/shared";
import { hashPassword, SessionStore, verifyPassword } from "./auth.js";
import { Store } from "./store.js";

export interface BuildServerOptions {
  store?: Store;
  /** SQLite file for the store to use; defaults to ./data/rental-suites.sqlite. */
  databasePath?: string;
  /** Seed the demo inventory when the database is empty. Defaults to true. */
  seed?: boolean;
  /** Directory uploaded photos are written to; defaults to apps/api/uploads. */
  uploadDir?: string;
  /** Public URL prefix for uploaded photos. Defaults to /uploads. */
  uploadsPrefix?: string;
  now?: () => Date;
}

export interface NewListingInput {
  title: string;
  type: "rent" | "sale";
  photos: string[];
  location: Listing["location"];
  proximity: Listing["proximity"];
  price: { amount: number };
  bedrooms?: number;
  bathrooms?: number;
  availableFrom?: string;
  owner?: Listing["owner"];
}

const PHOTO_CONTENT_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
};

/**
 * Rent & Suites API.
 *
 * Routes talk to the Store, never to SQL, so Postgres can replace SQLite
 * without a route or frontend change.
 */
export async function buildServer(options: BuildServerOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  const store =
    options.store ??
    new Store({
      databasePath: options.databasePath ?? join(process.cwd(), "data", "rental-suites.sqlite"),
      seed: options.seed,
    });
  const sessions = new SessionStore();
  const now = options.now ?? (() => new Date());
  const uploadDir = options.uploadDir ?? process.env.UPLOAD_DIR ?? join(process.cwd(), "uploads");
  const uploadsPrefix = options.uploadsPrefix ?? process.env.UPLOADS_PREFIX ?? "/uploads";
  mkdirSync(uploadDir, { recursive: true });

  await app.register(cors, { origin: true });
  await app.register(multipart, {
    limits: { fileSize: 8 * 1024 * 1024, files: 10 },
  });

  /** Resolves the bearer token to a user id, if one is present. */
  function currentUser(request: FastifyRequest): string | undefined {
    const header = request.headers.authorization;
    if (!header?.startsWith("Bearer ")) return undefined;
    return sessions.userIdFor(header.slice("Bearer ".length));
  }

  function requireUser(request: FastifyRequest, reply: FastifyReply): string | undefined {
    const userId = currentUser(request);
    if (!userId) {
      reply.code(401).send({ error: "Sign in to continue" });
      return undefined;
    }
    return userId;
  }

  /** GET /health — liveness probe for the deploy platform. */
  app.get("/health", async () => ({
    ok: true,
    listings: store.listListings({}).length,
    uptimeSeconds: Math.round(process.uptime()),
  }));

  /* ------------------------------------------------------------------ */
  /* Auth                                                                 */
  /* ------------------------------------------------------------------ */

  app.post<{ Body: { name?: string; email?: string; phone?: string; password?: string; role?: string } }>(
    "/auth/register",
    async (request, reply) => {
      const { name, email, phone, password, role } = request.body ?? {};
      if (!name || !email || !password) {
        return reply.code(400).send({ error: "name, email and password are required" });
      }
      if (password.length < 8) {
        return reply.code(400).send({ error: "password must be at least 8 characters" });
      }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        return reply.code(400).send({ error: "a valid email is required" });
      }
      if (store.findUserByEmail(email)) {
        return reply.code(409).send({ error: "an account with that email already exists" });
      }
      const posterRole = role === "vacating_tenant" ? "vacating_tenant" : "landlord";
      const user = store.createUser({
        id: `U${String(store.listListings({}).length + 1).padStart(4, "0")}${Math.random().toString(36).slice(2, 5)}`,
        name,
        email,
        phone: phone ?? "",
        role: posterRole,
        passwordHash: hashPassword(password),
        createdAt: now().toISOString(),
      });
      const token = sessions.create(user.id);
      reply.code(201);
      return { token, user: publicUser(user) };
    },
  );

  app.post<{ Body: { email?: string; password?: string } }>("/auth/login", async (request, reply) => {
    const { email, password } = request.body ?? {};
    if (!email || !password) return reply.code(400).send({ error: "email and password are required" });
    const user = store.findUserByEmail(email);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return reply.code(401).send({ error: "email or password is incorrect" });
    }
    return { token: sessions.create(user.id), user: publicUser(user) };
  });

  app.post("/auth/logout", async (request, reply) => {
    const header = request.headers.authorization;
    if (header?.startsWith("Bearer ")) sessions.destroy(header.slice("Bearer ".length));
    return reply.code(204).send();
  });

  app.get("/auth/me", async (request, reply) => {
    const userId = requireUser(request, reply);
    if (!userId) return reply;
    const user = store.findUserById(userId);
    if (!user) return reply.code(401).send({ error: "session expired — sign in again" });
    return { user: publicUser(user) };
  });

  /* ------------------------------------------------------------------ */
  /* Listings                                                             */
  /* ------------------------------------------------------------------ */

  /** GET /listings — search grid. Delisted (rented/sold) never appear. */
  app.get<{ Querystring: ListingFilters }>("/listings", async (request) => {
    const filters = request.query;
    return store
      .listListings(filters)
      .filter(isVisibleInSearch)
      .map((listing) => toListingCard(listing, uploadsPrefix));
  });

  /** GET /listings/:id — the showcase. */
  app.get<{ Params: { id: string } }>("/listings/:id", async (request, reply) => {
    const listing = store.findListing(request.params.id);
    if (!listing) return reply.code(404).send({ error: "Listing not found" });
    return toListingCard(listing, uploadsPrefix);
  });

  /** GET /mine — the owner's own listings, including delisted ones. */
  app.get("/mine", async (request, reply) => {
    const userId = requireUser(request, reply);
    if (!userId) return reply;
    return store.listOwnerListings(userId).map((listing) => toListingCard(listing, uploadsPrefix));
  });

  /** POST /listings — the posting wizard submits here. */
  app.post<{ Body: NewListingInput }>("/listings", async (request, reply) => {
    const body = request.body;
    if (!body || (body.type !== "rent" && body.type !== "sale")) {
      return reply.code(400).send({ error: "type must be 'rent' or 'sale'" });
    }
    if (!body.title?.trim()) return reply.code(400).send({ error: "title is required" });
    if (!body.location?.city || !body.location?.address) {
      return reply.code(400).send({ error: "location.city and location.address are required" });
    }
    if (!body.proximity?.landmark) {
      return reply.code(400).send({ error: "proximity.landmark is required" });
    }
    if (body.price?.amount === undefined || body.price.amount <= 0) {
      return reply.code(400).send({ error: "price.amount must be a positive naira figure" });
    }
    if (!body.photos || body.photos.length === 0) {
      return reply.code(400).send({ error: "at least one photo is required" });
    }

    const poster = posterFor(currentUser(request), store.findUserById(currentUser(request) ?? ""), body.owner);
    const listing: Listing = {
      id: store.nextListingId(),
      type: body.type,
      title: body.title.trim(),
      photos: body.photos.map((photo) => absolutePhotoUrl(photo, uploadsPrefix)),
      location: body.location,
      proximity: {
        landmark: body.proximity.landmark,
        distanceKm: Number(body.proximity.distanceKm ?? 0),
      },
      price: {
        currency: "NGN",
        amount: Math.round(body.price.amount),
        ...(body.type === "rent" ? { period: "year" as const } : {}),
      },
      bedrooms: body.bedrooms ?? 0,
      bathrooms: body.bathrooms ?? 0,
      availableFrom: body.availableFrom ?? now().toISOString().slice(0, 10),
      status: "available",
      owner: poster,
      postedAt: now().toISOString(),
    };
    store.insertListing(listing);
    reply.code(201);
    return toListingCard(listing, uploadsPrefix);
  });

  /** PATCH /listings/:id/status — one-tap lifecycle flips from the owner dashboard. */
  app.patch<{ Params: { id: string }; Body: { status?: ListingStatus } }>(
    "/listings/:id/status",
    async (request, reply) => {
      const listing = store.findListing(request.params.id);
      if (!listing) return reply.code(404).send({ error: "Listing not found" });

      const userId = currentUser(request);
      if (userId && store.ownsListing(listing.id, userId)) {
        // Owner flip — permitted.
      } else if (!userId) {
        return reply.code(401).send({ error: "Sign in to update a listing" });
      } else {
        return reply.code(403).send({ error: "this listing belongs to another account" });
      }

      const next = request.body?.status;
      if (!next) return reply.code(400).send({ error: "status is required" });
      if (!canTransition(listing.status, next)) {
        return reply.code(409).send({
          error: `cannot go from '${listing.status}' to '${next}'`,
          allowed: STATUS_FLOW[listing.status],
        });
      }
      const updated = store.updateStatus(listing.id, next);
      return toListingCard(updated!, uploadsPrefix);
    },
  );

  /* ------------------------------------------------------------------ */
  /* Enquiries                                                            */
  /* ------------------------------------------------------------------ */

  app.post<{ Params: { id: string }; Body: { name?: string; phone?: string; message?: string } }>(
    "/listings/:id/enquiries",
    async (request, reply) => {
      const listing = store.findListing(request.params.id);
      if (!listing) return reply.code(404).send({ error: "Listing not found" });
      const { name, phone, message } = request.body ?? {};
      if (!name?.trim() || !phone?.trim()) {
        return reply.code(400).send({ error: "name and phone are required" });
      }
      const enquiry = store.createEnquiry({
        id: store.nextEnquiryId(),
        listingId: listing.id,
        fromName: name.trim(),
        fromPhone: phone.trim(),
        message: message?.trim() ?? "",
        createdAt: now().toISOString(),
        read: false,
      });
      // A listing that receives its first enquiry moves off `available`.
      if (listing.status === "available") store.updateStatus(listing.id, "under_enquiry");
      reply.code(201);
      return enquiry;
    },
  );

  /** GET /listings/:id/enquiries — public count for the showcase. */
  app.get<{ Params: { id: string } }>("/listings/:id/enquiries", async (request, reply) => {
    if (!store.findListing(request.params.id)) return reply.code(404).send({ error: "Listing not found" });
    const rows = store.listEnquiriesForListing(request.params.id);
    return {
      total: rows.length,
      enquiries: rows.map(({ ...row }) => row),
    };
  });

  /** GET /enquiries — the owner's inbox across all their listings. */
  app.get("/enquiries", async (request, reply) => {
    const userId = requireUser(request, reply);
    if (!userId) return reply;
    return store.listEnquiriesForOwner(userId);
  });

  /* ------------------------------------------------------------------ */
  /* Photo uploads                                                        */
  /* ------------------------------------------------------------------ */

  app.post("/uploads", async (request, reply) => {
    const part = await request.file();
    if (!part) return reply.code(400).send({ error: "a photo file is required" });

    const extension = extname(part.filename).toLowerCase();
    if (!PHOTO_CONTENT_TYPES[extension]) {
      return reply.code(415).send({ error: `unsupported photo type '${extension || "none"}'` });
    }
    const buffer = await part.toBuffer();
    const safeName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${extension}`;
    writeFileSync(join(uploadDir, safeName), buffer);

    reply.code(201);
    return { url: `${uploadsPrefix}/${safeName}`, contentType: PHOTO_CONTENT_TYPES[extension] };
  });

  /** Serve uploaded photos straight from disk during local runs. */
  app.get(`${uploadsPrefix}/*`, async (request, reply) => {
    const params = request.params as Record<string, string | undefined>;
    const wildcard = params["*"] ?? "";
    const filePath = join(uploadDir, wildcard);
    if (!existsSync(filePath) || !statSync(filePath).isFile()) {
      return reply.code(404).send({ error: "Photo not found" });
    }
    const extension = extname(filePath).toLowerCase();
    reply.header("Content-Type", PHOTO_CONTENT_TYPES[extension] ?? "application/octet-stream");
    reply.header("Cache-Control", "public, max-age=31536000, immutable");
    return reply.send(createReadStream(filePath));
  });

  return app;
}

/* -------------------------------------------------------------------- */
/* Helpers                                                              */
/* -------------------------------------------------------------------- */

/**
 * Resolves the poster attached to a new listing: a signed-in user wins,
 * then whatever the wizard sent, then an anonymous fallback.
 */
function posterFor(
  userId: string | undefined,
  user: { id: string; name: string; phone: string; role: PosterRole } | undefined,
  provided: Listing["owner"] | undefined,
): Listing["owner"] {
  if (userId && user) {
    return {
      id: user.id,
      name: user.name,
      role: user.role,
      contact: { phone: user.phone },
    };
  }
  if (provided?.name && provided?.contact?.phone) return provided;
  return {
    id: provided?.id ?? "U0000",
    name: provided?.name ?? "Anonymous",
    role: provided?.role ?? "landlord",
    contact: provided?.contact ?? { phone: "" },
  };
}

function publicUser(user: { id: string; name: string; email: string; phone: string; role: string }) {
  return { id: user.id, name: user.name, email: user.email, phone: user.phone, role: user.role };
}

/**
 * The card view: everything a searcher needs, formatted prices included.
 * `allowed` on a 409 is a real array now, so clients can offer the
 * transitions they may actually make.
 */
function toListingCard(listing: Listing, uploadsPrefix: string) {
  return {
    ...listing,
    priceDisplay: formatPrice(listing.price),
    visibleInSearch: isVisibleInSearch(listing),
    photoUrls: listing.photos.map((photo) => absolutePhotoUrl(photo, uploadsPrefix)),
  };
}

/** Seed photos are plain paths; uploaded ones are already prefixed. */
function absolutePhotoUrl(photo: string, uploadsPrefix: string): string {
  if (photo.startsWith("http") || photo.startsWith(uploadsPrefix)) return photo;
  return photo;
}

export { toListingCard };