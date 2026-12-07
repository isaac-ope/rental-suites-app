/**
 * The shared API client — the web app calls this, and the mobile
 * client (React Native) will call the exact same endpoints.
 * In dev, Vite proxies /api → the Fastify server.
 */
import type { Listing } from "@rental-suites/shared";

export interface ListingCard extends Omit<Listing, "price"> {
  price: Listing["price"];
  priceDisplay: string;
  visibleInSearch: boolean;
  photoUrls: string[];
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: "landlord" | "vacating_tenant";
}

export interface SessionResponse {
  token: string;
  user: AuthUser;
}

export interface Enquiry {
  id: string;
  listingId: string;
  listingTitle?: string;
  fromName: string;
  fromPhone: string;
  message: string;
  createdAt: string;
  read: boolean;
}

const TOKEN_STORAGE_KEY = "rental-suites.token";

/** The bearer token, kept in localStorage so a refresh keeps you signed in. */
export function storedToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Private browsing or a full quota — the session just won't persist.
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = storedToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`/api${path}`, { ...init, headers });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const error = new Error((body as { error?: string }).error ?? `Request failed: ${response.status}`);
    (error as Error & { status?: number }).status = response.status;
    throw error;
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export const api = {
  listListings: (params?: URLSearchParams) =>
    request<ListingCard[]>(`/listings${params && params.toString() ? `?${params}` : ""}`),
  getListing: (id: string) => request<ListingCard>(`/listings/${id}`),
  postListing: (body: unknown) =>
    request<ListingCard>("/listings", { method: "POST", body: JSON.stringify(body) }),
  setStatus: (id: string, status: string) =>
    request<ListingCard>(`/listings/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),

  /** Uploads a photo and returns the URL the listing should store. */
  uploadPhoto: async (file: File): Promise<string> => {
    const formData = new FormData();
    formData.append("photo", file);
    const response = await fetch("/api/uploads", { method: "POST", body: formData });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error((body as { error?: string }).error ?? "Upload failed");
    }
    const result = (await response.json()) as { url: string };
    return result.url;
  },

  register: (body: { name: string; email: string; phone?: string; password: string; role?: string }) =>
    request<SessionResponse>("/auth/register", { method: "POST", body: JSON.stringify(body) }),
  login: (body: { email: string; password: string }) =>
    request<SessionResponse>("/auth/login", { method: "POST", body: JSON.stringify(body) }),
  logout: () => request<void>("/auth/logout", { method: "POST" }),
  me: () => request<{ user: AuthUser }>("/auth/me"),

  myListings: () => request<ListingCard[]>("/mine"),
  enquiries: () => request<Enquiry[]>("/enquiries"),

  sendEnquiry: (listingId: string, body: { name: string; phone: string; message?: string }) =>
    request<Enquiry>(`/listings/${listingId}/enquiries`, { method: "POST", body: JSON.stringify(body) }),
};