/**
 * @rental-suites/shared — the single listing model.
 *
 * Both the web app and the mobile client import from here, so a listing
 * posted on one frontend renders identically on the other. One listing
 * serves both rent and sale; `type` is the only difference.
 */

export type ListingType = "rent" | "sale";

export type ListingStatus = "available" | "under_enquiry" | "reserved" | "rented" | "sold";

export type PosterRole = "landlord" | "vacating_tenant";

/** Currency at launch: Nigerian Naira. */
export type Currency = "NGN";

export interface Proximity {
  /** Name of the expressway or landmark, e.g. "Lekki-Epe Expressway". */
  landmark: string;
  /** Distance in kilometres from the property to that landmark. */
  distanceKm: number;
}

export interface PriceAmount {
  currency: Currency;
  /**
   * Rent is quoted per year (₦/yr), sale as a flat amount.
   * Integer naira — no kobo at launch.
   */
  amount: number;
  /** Only set when type === "rent". */
  period?: "year" | "month";
}

export interface Listing {
  id: string;
  type: ListingType;
  title: string;
  photos: string[];
  location: {
    city: string;
    address: string;
    /** Optional map coordinates for future map features. */
    lat?: number;
    lng?: number;
  };
  proximity: Proximity;
  price: PriceAmount;
  bedrooms: number;
  bathrooms: number;
  availableFrom: string; // ISO date
  status: ListingStatus;
  owner: {
    id: string;
    name: string;
    role: PosterRole;
    contact: { phone: string; whatsapp?: string; email?: string };
  };
  postedAt: string; // ISO date
}

/** Legal status transitions. Rented/Sold are terminal (auto-delisted from search). */
export const STATUS_FLOW: Record<ListingStatus, ListingStatus[]> = {
  available: ["under_enquiry", "reserved"],
  under_enquiry: ["available", "reserved"],
  reserved: ["under_enquiry", "rented", "sold"],
  rented: [],
  sold: [],
};

export function canTransition(from: ListingStatus, to: ListingStatus): boolean {
  return STATUS_FLOW[from].includes(to);
}

/** A listing is visible in the search grid only while it has not been let or sold. */
export function isVisibleInSearch(listing: Listing): boolean {
  return listing.status !== "rented" && listing.status !== "sold";
}

export interface ListingFilters {
  type?: ListingType;
  city?: string;
  minPrice?: number;
  maxPrice?: number;
  bedroomsMin?: number;
  nearLandmark?: string;
  maxDistanceKm?: number;
}

export function matchesFilters(listing: Listing, filters: ListingFilters): boolean {
  if (filters.type && listing.type !== filters.type) return false;
  if (filters.city && listing.location.city !== filters.city) return false;
  if (filters.minPrice !== undefined && listing.price.amount < filters.minPrice) return false;
  if (filters.maxPrice !== undefined && listing.price.amount > filters.maxPrice) return false;
  if (filters.bedroomsMin !== undefined && listing.bedrooms < filters.bedroomsMin) return false;
  if (filters.nearLandmark) {
    const needle = filters.nearLandmark.toLowerCase();
    if (!listing.proximity.landmark.toLowerCase().includes(needle)) return false;
    if (filters.maxDistanceKm !== undefined && listing.proximity.distanceKm > filters.maxDistanceKm) return false;
  }
  return true;
}

/** ₦ formatting shared by both frontends. */
export function formatPrice(price: PriceAmount): string {
  const naira = new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0,
  }).format(price.amount);
  if (price.period) return `${naira} / ${price.period}`;
  return naira;
}