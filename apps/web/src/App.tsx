import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ListingFilters, ListingType } from "@rental-suites/shared";
import {
  api,
  setStoredToken,
  storedToken,
  type AuthUser,
  type Enquiry,
  type ListingCard,
} from "./api.js";

type Mode = "browse" | "post" | "dashboard";

const CITIES = ["Lagos", "Abuja", "Port Harcourt", "Ibadan"] as const;
const LANDMARKS = [
  "Lekki-Epe Expressway",
  "Falomo Bridge",
  "Ibadan Expressway",
  "Ikeja City Mall",
  "Ajah Roundabout",
] as const;

/** Every status the owner dashboard offers, with its plain-English label. */
const STATUS_LABELS: Record<string, string> = {
  available: "Available",
  under_enquiry: "Under enquiry",
  reserved: "Reserved",
  rented: "Rented",
  sold: "Sold",
};

export function App() {
  const [mode, setMode] = useState<Mode>("browse");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  // Restore the session on load; a stale token simply leaves you signed out.
  useEffect(() => {
    if (!storedToken()) return;
    api
      .me()
      .then((result) => setUser(result.user))
      .catch(() => setStoredToken(null));
  }, []);

  async function signInAndLoad(path: "login" | "register", values: Record<string, string | undefined>) {
    setAuthBusy(true);
    try {
      const session =
        path === "login"
          ? await api.login({ email: values.email ?? "", password: values.password ?? "" })
          : await api.register({
              name: values.name ?? "",
              email: values.email ?? "",
              phone: values.phone ?? "",
              password: values.password ?? "",
              role: values.role,
            });
      setStoredToken(session.token);
      setUser(session.user);
      return true;
    } catch {
      return false;
    } finally {
      setAuthBusy(false);
    }
  }

  async function signOut() {
    try {
      await api.logout();
    } finally {
      setStoredToken(null);
      setUser(null);
      setMode("browse");
    }
  }

  return (
    <div className="page">
      <header className="hero">
        <p className="eyebrow">Rent &amp; Suites · Nigeria</p>
        <h1>Find a place — or post one in five minutes.</h1>
        <p className="lede">
          One listing model for rent and sale. Photos, location, proximity to the expressway or a
          landmark, and the price — front and centre.
        </p>
        <nav className="actions" aria-label="Interface">
          <button
            className={`action${mode === "browse" ? " is-primary" : ""}`}
            onClick={() => setMode("browse")}
          >
            Find a place
          </button>
          <button
            className={`action${mode === "post" ? " is-primary" : ""}`}
            onClick={() => setMode("post")}
          >
            Post a vacancy
          </button>
          <button
            className={`action${mode === "dashboard" ? " is-primary" : ""}`}
            onClick={() => setMode("dashboard")}
          >
            My listings
          </button>
        </nav>
        {user && (
          <p className="card-meta">
            Signed in as {user.name} ({user.role === "vacating_tenant" ? "vacating tenant" : "landlord"}) ·{" "}
            <button className="action" onClick={signOut}>
              Sign out
            </button>
          </p>
        )}
      </header>
      {mode === "browse" && <BrowseInterface />}
      {mode === "post" && (
        <PostInterface signedInUser={user} authBusy={authBusy} signInAndLoad={signInAndLoad} />
      )}
      {mode === "dashboard" && <DashboardInterface signedInUser={user} authBusy={authBusy} signInAndLoad={signInAndLoad} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Interface 1 — the searcher                                         */
/* ------------------------------------------------------------------ */

function BrowseInterface() {
  const [filters, setFilters] = useState<ListingFilters>({ type: undefined });
  const [listings, setListings] = useState<ListingCard[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enquiryTarget, setEnquiryTarget] = useState<ListingCard | null>(null);

  const params = useMemo(() => {
    const searchParams = new URLSearchParams();
    if (filters.type) searchParams.set("type", filters.type);
    if (filters.city) searchParams.set("city", filters.city);
    if (filters.minPrice !== undefined) searchParams.set("minPrice", String(filters.minPrice));
    if (filters.maxPrice !== undefined) searchParams.set("maxPrice", String(filters.maxPrice));
    if (filters.bedroomsMin !== undefined) searchParams.set("bedroomsMin", String(filters.bedroomsMin));
    if (filters.nearLandmark) searchParams.set("nearLandmark", filters.nearLandmark);
    if (filters.maxDistanceKm !== undefined) searchParams.set("maxDistanceKm", String(filters.maxDistanceKm));
    return searchParams;
  }, [filters]);

  const load = useCallback(async () => {
    setError(null);
    try {
      setListings(await api.listListings(params));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load listings");
    }
  }, [params]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <main>
      <section>
        <p className="eyebrow">Search</p>
        <h2>Browse listings</h2>
        <form className="filters" onSubmit={(event) => event.preventDefault()}>
          <label>
            Type
            <select
              value={filters.type ?? ""}
              onChange={(event) =>
                setFilters((f) => ({ ...f, type: (event.target.value || undefined) as ListingType | undefined }))
              }
            >
              <option value="">Rent &amp; Sale</option>
              <option value="rent">Rent only</option>
              <option value="sale">Sale only</option>
            </select>
          </label>
          <label>
            City
            <select
              value={filters.city ?? ""}
              onChange={(event) => setFilters((f) => ({ ...f, city: event.target.value || undefined }))}
            >
              <option value="">All cities</option>
              {CITIES.map((city) => (
                <option key={city} value={city}>
                  {city}
                </option>
              ))}
            </select>
          </label>
          <label>
            Near landmark
            <select
              value={filters.nearLandmark ?? ""}
              onChange={(event) =>
                setFilters((f) => ({ ...f, nearLandmark: event.target.value || undefined }))
              }
            >
              <option value="">Anywhere</option>
              {LANDMARKS.map((landmark) => (
                <option key={landmark} value={landmark}>
                  {landmark}
                </option>
              ))}
            </select>
          </label>
          <label>
            Min bedrooms
            <input
              type="number"
              min={0}
              max={8}
              value={filters.bedroomsMin ?? ""}
              onChange={(event) =>
                setFilters((f) => ({
                  ...f,
                  bedroomsMin: event.target.value === "" ? undefined : Number(event.target.value),
                }))
              }
            />
          </label>
          <label>
            Max price (₦)
            <input
              type="number"
              min={0}
              step={500_000}
              value={filters.maxPrice ?? ""}
              onChange={(event) =>
                setFilters((f) => ({
                  ...f,
                  maxPrice: event.target.value === "" ? undefined : Number(event.target.value),
                }))
              }
            />
          </label>
        </form>
      </section>

      <section>
        <h2>Results</h2>
        {error && <p className="card" role="alert">{error} — is the API running? (bash scripts/dev.sh)</p>}
        {!error && listings === null && <p className="lede">Loading…</p>}
        {listings !== null && listings.length === 0 && (
          <p className="lede">No listings match those filters. Try widening them.</p>
        )}
        <div className="cards">
          {(listings ?? []).map((listing) => (
            <article className="card" key={listing.id}>
              <span
                className="card-rule"
                style={{ background: listing.type === "rent" ? "#388bfd" : "#3fb950" }}
              />
              {listing.photoUrls[0] && (
                <img
                  className="card-photo"
                  src={listing.photoUrls[0]}
                  alt={listing.title}
                  loading="lazy"
                  onError={(event) => {
                    // Seed inventory references photos that are not on disk
                    // yet — hide the frame rather than show a broken icon.
                    event.currentTarget.style.display = "none";
                  }}
                />
              )}
              <h3>{listing.title}</h3>
              <p>{listing.location.address}</p>
              <p className="card-meta">
                {listing.type === "rent" ? "Rent" : "Sale"} · {listing.bedrooms} bed ·{" "}
                {listing.proximity.distanceKm} km to {listing.proximity.landmark}
              </p>
              <p className="price">{listing.priceDisplay}</p>
              <div className="actions">
                <button className="action is-primary" onClick={() => setEnquiryTarget(listing)}>
                  Enquire
                </button>
                <a
                  className="action"
                  href={`https://wa.me/${listing.owner.contact.whatsapp?.replace(/\D/g, "") ?? ""}`}
                >
                  WhatsApp owner
                </a>
              </div>
              <p className="card-meta">
                Posted by {listing.owner.name} ({listing.owner.role === "vacating_tenant" ? "vacating tenant" : "landlord"})
              </p>
            </article>
          ))}
        </div>
      </section>

      {enquiryTarget && (
        <EnquiryModal
          listing={enquiryTarget}
          onClose={() => setEnquiryTarget(null)}
          onSent={() => {
            setEnquiryTarget(null);
            void load();
          }}
        />
      )}
    </main>
  );
}

/** The enquiry form — a real POST, not a local toggle. */
function EnquiryModal({
  listing,
  onClose,
  onSent,
}: {
  listing: ListingCard;
  onClose: () => void;
  onSent: () => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState(`Is ${listing.title} still available?`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.sendEnquiry(listing.id, { name, phone, message });
      onSent();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not send the enquiry");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" aria-label="Enquiry form">
      <h3>Enquire about {listing.title}</h3>
      <form className="filters" onSubmit={send}>
        <label>
          Your name
          <input required value={name} onChange={(event) => setName(event.target.value)} placeholder="Chidi Nwosu" />
        </label>
        <label>
          Your phone
          <input required type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+234 700 000 0000" />
        </label>
        <label>
          Message
          <textarea rows={3} value={message} onChange={(event) => setMessage(event.target.value)} />
        </label>
        <div className="actions">
          <button className="action is-primary" type="submit" disabled={busy}>
            {busy ? "Sending…" : "Send enquiry"}
          </button>
          <button className="action" type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
      {error && <p className="card card-error" role="alert">{error}</p>}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Interface 2 — the poster                                          */
/* ------------------------------------------------------------------ */

interface PosterInterfaceProps {
  signedInUser: AuthUser | null;
  authBusy: boolean;
  signInAndLoad: (path: "login" | "register", values: Record<string, string | undefined>) => Promise<boolean>;
}

function PostInterface({ signedInUser, authBusy, signInAndLoad }: PosterInterfaceProps) {
  const [title, setTitle] = useState("");
  const [type, setType] = useState<ListingType>("rent");
  const [role, setRole] = useState<"landlord" | "vacating_tenant">("landlord");
  const [city, setCity] = useState<string>("Lagos");
  const [address, setAddress] = useState("");
  const [landmark, setLandmark] = useState<string>("Lekki-Epe Expressway");
  const [distanceKm, setDistanceKm] = useState("1");
  const [amount, setAmount] = useState("");
  const [bedrooms, setBedrooms] = useState("2");
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
   const fileInput = useRef<HTMLInputElement>(null);

   /** Uploads each picked file and appends the returned URL. */
  async function uploadPhotos(fileList: FileList | null) {
    if (!fileList?.length) return;
    setUploadBusy(true);
    try {
      const urls: string[] = [];
      for (const file of Array.from(fileList)) urls.push(await api.uploadPhoto(file));
      setPhotos((previous) => [...previous, ...urls]);
    } catch (caught) {
      setResult({ ok: false, message: caught instanceof Error ? caught.message : "Upload failed" });
    } finally {
      setUploadBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      const created = await api.postListing({
        title,
        type,
        photos: photos.length > 0 ? photos : ["/photos/placeholder.jpg"],
        location: { city, address },
        proximity: { landmark, distanceKm: Number(distanceKm) },
        price: { amount: Number(amount) },
        bedrooms: Number(bedrooms),
        bathrooms: 1,
        owner: { id: signedInUser?.id ?? "U-NEW", name: signedInUser?.name ?? "", role, contact: { phone: signedInUser?.phone ?? "" } },
      });
      setResult({ ok: true, message: `Listed as ${created.id} — live in the search grid.` });
      setTitle("");
      setAmount("");
      setPhotos([]);
    } catch (caught) {
      setResult({ ok: false, message: caught instanceof Error ? caught.message : "Posting failed" });
    } finally {
      setBusy(false);
    }
  }

  const needsAuth = !signedInUser;

  return (
    <main>
      <section>
        <p className="eyebrow">Post</p>
        <h2>Post a vacancy</h2>
        <p className="lede">
          The same five-minute wizard for landlords and for a tenant who is about to vacate and
          wants to re-post their own unit.
        </p>

        {needsAuth && (
          <AuthPanel authBusy={authBusy} signInAndLoad={signInAndLoad} mode="register" />
        )}

        {signedInUser && (
          <form className="filters post-form" onSubmit={submit}>
            <label>
              Listing title
              <input required value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Palm Court Suite 4B, Lekki" />
            </label>
            <label>
              Rent or sale
              <select value={type} onChange={(event) => setType(event.target.value as ListingType)}>
                <option value="rent">Rent</option>
                <option value="sale">Sale</option>
              </select>
            </label>
            <label>
              You are
              <select value={role} onChange={(event) => setRole(event.target.value as typeof role)}>
                <option value="landlord">The landlord</option>
                <option value="vacating_tenant">A tenant about to vacate</option>
              </select>
            </label>
            <label>
              City
              <select value={city} onChange={(event) => setCity(event.target.value)}>
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Address
              <input required value={address} onChange={(event) => setAddress(event.target.value)} placeholder="Estate, street, area" />
            </label>
            <label>
              Nearest landmark / expressway
              <select value={landmark} onChange={(event) => setLandmark(event.target.value)}>
                {LANDMARKS.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Distance to landmark (km)
              <input type="number" min={0} step={0.1} value={distanceKm} onChange={(event) => setDistanceKm(event.target.value)} />
            </label>
            <label>
              {type === "rent" ? "Annual rent (₦)" : "Sale price (₦)"}
              <input required type="number" min={0} value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="2400000" />
            </label>
            <label>
              Bedrooms
              <input type="number" min={0} max={12} value={bedrooms} onChange={(event) => setBedrooms(event.target.value)} />
            </label>
            <fieldset className="photo-field">
              <legend>Photos</legend>
              <input
                ref={fileInput}
                type="file"
                accept="image/*"
                multiple
                onChange={(event) => void uploadPhotos(event.target.files)}
              />
              {uploadBusy && <p className="card-meta">Uploading…</p>}
              {photos.length > 0 && (
                <ul className="photo-list">
                  {photos.map((photo) => (
                    <li key={photo}>
                      <img src={photo} alt="" />
                      <button
                        type="button"
                        onClick={() => setPhotos((previous) => previous.filter((p) => p !== photo))}
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </fieldset>
            <button className="action is-primary" type="submit" disabled={busy}>
              {busy ? "Posting…" : "Publish listing"}
            </button>
          </form>
        )}

        {result && (
          <p className={`card${result.ok ? " card-ok" : " card-error"}`} role="status">
            {result.message}
          </p>
        )}
      </section>
    </main>
  );
}

/* ------------------------------------------------------------------ */
/* Sign-in / register — shared by the post screen and the dashboard      */
/* ------------------------------------------------------------------ */

function AuthPanel({
  mode,
  authBusy,
  signInAndLoad,
}: {
  mode: "login" | "register";
  authBusy: boolean;
  signInAndLoad: (path: "login" | "register", values: Record<string, string | undefined>) => Promise<boolean>;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<"landlord" | "vacating_tenant">("landlord");
  const [error, setError] = useState<string | null>(null);
  const [effectiveMode, setEffectiveMode] = useState(mode);

  return (
    <section className="card" aria-label={effectiveMode === "login" ? "Sign in" : "Create account"}>
      <h3>{effectiveMode === "login" ? "Sign in" : "Create your account"}</h3>
      <p className="card-meta">
        {effectiveMode === "login"
          ? "An existing account — your listings and enquiries are waiting."
          : "Landlords and vacating tenants both post through this account."}
      </p>
      <form
        className="filters"
        onSubmit={async (event) => {
          event.preventDefault();
          setError(null);
          const values =
            effectiveMode === "login"
              ? { email, password }
              : { email, password, name, phone, role };
          const ok = await signInAndLoad(effectiveMode, values);
          if (!ok) {
            setError(
              effectiveMode === "login"
                ? "Wrong email or password."
                : "Could not create that account — check the email and use an 8+ character password.",
            );
          }
        }}
      >
        {effectiveMode === "register" && (
          <>
            <label>
              Your name
              <input required value={name} onChange={(event) => setName(event.target.value)} placeholder="Adaeze Okafor" />
            </label>
            <label>
              Phone
              <input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+234 803 000 0000" />
            </label>
            <label>
              You are
              <select value={role} onChange={(event) => setRole(event.target.value as typeof role)}>
                <option value="landlord">The landlord</option>
                <option value="vacating_tenant">A tenant about to vacate</option>
              </select>
            </label>
          </>
        )}
        <label>
          Email
          <input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.ng" />
        </label>
        <label>
          Password
          <input
            required
            type="password"
            minLength={effectiveMode === "register" ? 8 : undefined}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        <div className="actions">
          <button className="action is-primary" type="submit" disabled={authBusy}>
            {authBusy ? "Working…" : effectiveMode === "login" ? "Sign in" : "Create account"}
          </button>
          <button
            className="action"
            type="button"
            onClick={() => setEffectiveMode(effectiveMode === "login" ? "register" : "login")}
          >
            {effectiveMode === "login" ? "Need an account?" : "I already have one"}
          </button>
        </div>
      </form>
      {error && <p className="card card-error" role="alert">{error}</p>}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Interface 3 — the owner dashboard                                  */
/* ------------------------------------------------------------------ */

function DashboardInterface({
  signedInUser,
  authBusy,
  signInAndLoad,
}: PosterInterfaceProps) {
  const [listings, setListings] = useState<ListingCard[] | null>(null);
  const [enquiries, setEnquiries] = useState<Enquiry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [mine, inbox] = await Promise.all([api.myListings(), api.enquiries()]);
      setListings(mine);
      setEnquiries(inbox);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load your dashboard");
    }
  }, []);

  useEffect(() => {
    // Depends on the signed-in user: signing in re-runs the load, otherwise
    // the dashboard keeps whatever the signed-out mount fetched (a 401).
    if (signedInUser) void load();
  }, [load, signedInUser]);

  async function flip(listing: ListingCard, status: string) {
    try {
      await api.setStatus(listing.id, status);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update the listing");
    }
  }

  if (!signedInUser) {
    return <AuthPanel authBusy={authBusy} signInAndLoad={signInAndLoad} mode="login" />;
  }

  return (
    <main>
      <section>
        <p className="eyebrow">My listings</p>
        <h2>Your dashboard</h2>
        <p className="lede">
          {listings?.length ?? 0} listing{(listings?.length ?? 0) === 1 ? "" : "s"} ·{" "}
          {enquiries?.length ?? 0} enquir{(enquiries?.length ?? 0) === 1 ? "y" : "ies"}
        </p>
        {error && <p className="card card-error" role="alert">{error}</p>}

        <div className="cards">
          {(listings ?? []).map((listing) => (
            <article className="card" key={listing.id}>
              <span
                className="card-rule"
                style={{ background: listing.visibleInSearch ? "#3fb950" : "#6e7681" }}
              />
              <h3>{listing.title}</h3>
              <p className="card-meta">
                {listing.id} · {STATUS_LABELS[listing.status] ?? listing.status}
                {listing.visibleInSearch ? " · visible in search" : " · delisted"}
              </p>
              <p className="price">{listing.priceDisplay}</p>
              <div className="actions">
                {(["available", "under_enquiry", "reserved", listing.type === "rent" ? "rented" : "sold"] as string[])
                  .filter((status) => status !== listing.status)
                  .map((status) => (
                    <button key={status} className="action" onClick={() => void flip(listing, status)}>
                      Mark {STATUS_LABELS[status] ?? status}
                    </button>
                  ))}
              </div>
            </article>
          ))}
        </div>
      </section>

      <section>
        <h2>Enquiry inbox</h2>
        {enquiries === null && <p className="lede">Loading…</p>}
        {enquiries !== null && enquiries.length === 0 && (
          <p className="lede">No enquiries yet. They land here the moment a searcher sends one.</p>
        )}
        <div className="cards">
          {(enquiries ?? []).map((enquiry) => (
            <article className="card" key={enquiry.id}>
              <h3>{enquiry.fromName}</h3>
              <p className="card-meta">
                About <strong>{enquiry.listingTitle}</strong> · {enquiry.fromPhone}
              </p>
              <p>{enquiry.message}</p>
              <p className="card-meta">{new Date(enquiry.createdAt).toLocaleString("en-NG")}</p>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}