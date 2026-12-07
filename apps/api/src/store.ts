/**
 * SQLite persistence for Rent & Suites.
 *
 * Uses Node's built-in `node:sqlite` (Node 22+) so there is no native
 * module to compile on Windows or in the deploy image. The table shape is
 * deliberately flat: `listings` stores the listing with its owner as JSON,
 * `enquiries` is normalised because the owner dashboard queries it.
 *
 * The handlers in app.ts never touch SQL — they go through this module, so
 * Postgres can replace it without a frontend or route change.
 */
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type {
  Listing,
  ListingFilters,
  ListingStatus,
  PosterRole,
} from "@rental-suites/shared";
import { matchesFilters } from "@rental-suites/shared";
import { SEED_LISTINGS } from "./seed-data.js";

export interface UserRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: PosterRole;
  passwordHash: string;
  createdAt: string;
}

export interface EnquiryRow {
  id: string;
  listingId: string;
  fromName: string;
  fromPhone: string;
  message: string;
  createdAt: string;
  read: boolean;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS listings (
  id              TEXT PRIMARY KEY,
  type            TEXT NOT NULL,
  title           TEXT NOT NULL,
  photos_json     TEXT NOT NULL,
  city            TEXT NOT NULL,
  address         TEXT NOT NULL,
  lat             REAL,
  lng             REAL,
  landmark        TEXT NOT NULL,
  distance_km     REAL NOT NULL,
  amount          INTEGER NOT NULL,
  period          TEXT,
  bedrooms        INTEGER NOT NULL DEFAULT 0,
  bathrooms       INTEGER NOT NULL DEFAULT 0,
  available_from  TEXT NOT NULL,
  status          TEXT NOT NULL,
  owner_id        TEXT NOT NULL,
  owner_name      TEXT NOT NULL,
  owner_role      TEXT NOT NULL,
  owner_phone     TEXT NOT NULL,
  owner_whatsapp  TEXT,
  owner_email     TEXT,
  posted_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS listings_status_idx ON listings (status);
CREATE INDEX IF NOT EXISTS listings_owner_idx  ON listings (owner_id);

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  phone         TEXT NOT NULL,
  role          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS enquiries (
  id          TEXT PRIMARY KEY,
  listing_id  TEXT NOT NULL,
  from_name   TEXT NOT NULL,
  from_phone  TEXT NOT NULL,
  message     TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  read        INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS enquiries_listing_idx ON enquiries (listing_id);
`;

export interface StoreOptions {
  /** File path, or ":memory:" for tests. */
  databasePath?: string;
  /** Skip seeding so a test can start from nothing. */
  seed?: boolean;
}

export class Store {
  private readonly db: DatabaseSync;
  private listingCounter: number;

  constructor(options: StoreOptions = {}) {
    const databasePath = options.databasePath ?? ":memory:";
    if (databasePath !== ":memory:") {
      mkdirSync(dirname(resolve(databasePath)), { recursive: true });
    }
    this.db = new DatabaseSync(databasePath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.db.exec(SCHEMA);

    // Count before seeding, then keep the counter ahead of every inserted
    // row so nextListingId() never reuses an id the seeds already took.
    this.listingCounter = this.countRows("listings");
    if (options.seed !== false && this.listingCounter === 0) {
      for (const listing of SEED_LISTINGS) {
        this.insertListing(listing);
        this.listingCounter += 1;
      }
    }
  }

  private countRows(table: "listings" | "users" | "enquiries"): number {
    const row = this.db.prepare(`SELECT COUNT(*) AS total FROM ${table}`).get() as {
      total: number;
    };
    return row.total;
  }

  /* ------------------------------------------------------------------ */
  /* Listings                                                             */
  /* ------------------------------------------------------------------ */

  insertListing(listing: Listing): Listing {
    this.db
      .prepare(
        `INSERT INTO listings (
           id, type, title, photos_json, city, address, lat, lng,
           landmark, distance_km, amount, period, bedrooms, bathrooms,
           available_from, status, owner_id, owner_name, owner_role,
           owner_phone, owner_whatsapp, owner_email, posted_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        listing.id,
        listing.type,
        listing.title,
        JSON.stringify(listing.photos),
        listing.location.city,
        listing.location.address,
        listing.location.lat ?? null,
        listing.location.lng ?? null,
        listing.proximity.landmark,
        listing.proximity.distanceKm,
        listing.price.amount,
        listing.price.period ?? null,
        listing.bedrooms,
        listing.bathrooms,
        listing.availableFrom,
        listing.status,
        listing.owner.id,
        listing.owner.name,
        listing.owner.role,
        listing.owner.contact.phone,
        listing.owner.contact.whatsapp ?? null,
        listing.owner.contact.email ?? null,
        listing.postedAt,
      );
    return listing;
  }

  /**
   * Allocates the next sequential listing id (L0006, L0007, …).
   * Derived from the highest id already stored so a fresh process can never
   * reuse one, even if the seed count and the id space drift apart.
   */
  nextListingId(): string {
    const row = this.db
      .prepare("SELECT id FROM listings WHERE id GLOB 'L*' ORDER BY id DESC LIMIT 1")
      .get() as { id: string } | undefined;
    const highest = row ? Number(row.id.slice(1)) : 0;
    const numericId = Math.max(highest, this.listingCounter) + 1;
    this.listingCounter = numericId;
    return `L${String(numericId).padStart(4, "0")}`;
  }

  findListing(id: string): Listing | undefined {
    const row = this.db.prepare("SELECT * FROM listings WHERE id = ?").get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? rowToListing(row) : undefined;
  }

  listListings(filters: ListingFilters): Listing[] {
    const rows = this.db
      .prepare("SELECT * FROM listings ORDER BY posted_at DESC")
      .all() as Array<Record<string, unknown>>;
    return rows.map(rowToListing).filter((listing) => matchesFilters(listing, filters));
  }

  listOwnerListings(ownerId: string): Listing[] {
    const rows = this.db
      .prepare("SELECT * FROM listings WHERE owner_id = ? ORDER BY posted_at DESC")
      .all(ownerId) as Array<Record<string, unknown>>;
    return rows.map(rowToListing);
  }

  updateStatus(id: string, status: ListingStatus): Listing | undefined {
    this.db.prepare("UPDATE listings SET status = ? WHERE id = ?").run(status, id);
    return this.findListing(id);
  }

  /** True when the listing exists and belongs to this owner. */
  ownsListing(listingId: string, ownerId: string): boolean {
    const row = this.db
      .prepare("SELECT owner_id FROM listings WHERE id = ?")
      .get(listingId) as { owner_id: string } | undefined;
    return row?.owner_id === ownerId;
  }

  /* ------------------------------------------------------------------ */
  /* Users                                                                */
  /* ------------------------------------------------------------------ */

  createUser(user: UserRow): UserRow {
    this.db
      .prepare(
        `INSERT INTO users (id, name, email, phone, role, password_hash, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        user.id,
        user.name,
        user.email,
        user.phone,
        user.role,
        user.passwordHash,
        user.createdAt,
      );
    return user;
  }

  findUserByEmail(email: string): UserRow | undefined {
    const row = this.db
      .prepare("SELECT * FROM users WHERE email = ?")
      .get(email.toLowerCase()) as Record<string, unknown> | undefined;
    return row ? rowToUser(row) : undefined;
  }

  findUserById(id: string): UserRow | undefined {
    const row = this.db.prepare("SELECT * FROM users WHERE id = ?").get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? rowToUser(row) : undefined;
  }

  /* ------------------------------------------------------------------ */
  /* Enquiries                                                           */
  /* ------------------------------------------------------------------ */

  createEnquiry(enquiry: EnquiryRow): EnquiryRow {
    this.db
      .prepare(
        `INSERT INTO enquiries (id, listing_id, from_name, from_phone, message, created_at, read)
         VALUES (?, ?, ?, ?, ?, ?, 0)`,
      )
      .run(enquiry.id, enquiry.listingId, enquiry.fromName, enquiry.fromPhone, enquiry.message, enquiry.createdAt);
    return enquiry;
  }

  listEnquiriesForOwner(ownerId: string): Array<EnquiryRow & { listingTitle: string }> {
    const rows = this.db
      .prepare(
        `SELECT enquiries.*, listings.title AS listing_title
           FROM enquiries
           JOIN listings ON listings.id = enquiries.listing_id
          WHERE listings.owner_id = ?
          ORDER BY enquiries.created_at DESC`,
      )
      .all(ownerId) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id),
      listingId: String(row.listing_id),
      listingTitle: String(row.listing_title),
      fromName: String(row.from_name),
      fromPhone: String(row.from_phone),
      message: String(row.message),
      createdAt: String(row.created_at),
      read: Number(row.read) === 1,
    }));
  }

  listEnquiriesForListing(listingId: string): EnquiryRow[] {
    const rows = this.db
      .prepare("SELECT * FROM enquiries WHERE listing_id = ? ORDER BY created_at DESC")
      .all(listingId) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id),
      listingId: String(row.listing_id),
      fromName: String(row.from_name),
      fromPhone: String(row.from_phone),
      message: String(row.message),
      createdAt: String(row.created_at),
      read: Number(row.read) === 1,
    }));
  }

  nextEnquiryId(): string {
    const row = this.db.prepare("SELECT COUNT(*) AS total FROM enquiries").get() as {
      total: number;
    };
    return `E${String(row.total + 1).padStart(4, "0")}`;
  }

  close(): void {
    this.db.close();
  }
}

/* -------------------------------------------------------------------- */
/* Row mapping                                                            */
/* -------------------------------------------------------------------- */

function rowToListing(row: Record<string, unknown>): Listing {
  const photos = JSON.parse(String(row.photos_json)) as string[];
  const period = row.period as string | null;
  return {
    id: String(row.id),
    type: row.type as Listing["type"],
    title: String(row.title),
    photos,
    location: {
      city: String(row.city),
      address: String(row.address),
      ...(row.lat === null ? {} : { lat: Number(row.lat) }),
      ...(row.lng === null ? {} : { lng: Number(row.lng) }),
    },
    proximity: {
      landmark: String(row.landmark),
      distanceKm: Number(row.distance_km),
    },
    price: {
      currency: "NGN",
      amount: Number(row.amount),
      ...(period ? { period: period as "year" | "month" } : {}),
    },
    bedrooms: Number(row.bedrooms),
    bathrooms: Number(row.bathrooms),
    availableFrom: String(row.available_from),
    status: row.status as Listing["status"],
    owner: {
      id: String(row.owner_id),
      name: String(row.owner_name),
      role: row.owner_role as PosterRole,
      contact: {
        phone: String(row.owner_phone),
        ...(row.owner_whatsapp ? { whatsapp: String(row.owner_whatsapp) } : {}),
        ...(row.owner_email ? { email: String(row.owner_email) } : {}),
      },
    },
    postedAt: String(row.posted_at),
  };
}

function rowToUser(row: Record<string, unknown>): UserRow {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    phone: String(row.phone),
    role: row.role as PosterRole,
    passwordHash: String(row.password_hash),
    createdAt: String(row.created_at),
  };
}