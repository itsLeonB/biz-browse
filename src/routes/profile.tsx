import { UserButton } from "@clerk/tanstack-react-start";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { SavedListings } from "@/components/saved-listings";
import { SavedSearches } from "@/components/saved-searches";

export const Route = createFileRoute("/profile")({ component: Profile });

type Mode = "buyer" | "seller";
function Profile() {
  const [active, setActive] = useState<Mode | null>(null);
  const [buyerTab, setBuyerTab] = useState<"saved" | "searches">("saved");
  const [status, setStatus] = useState("");
  const [signedOut, setSignedOut] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draftError, setDraftError] = useState(false);
  const [draftRetry, setDraftRetry] = useState(0);
  const [sellerDrafts, setSellerDrafts] = useState<
    | {
        id: string;
        business_name: string;
        published: boolean;
        review_status: string;
        review_reason: string | null;
      }[]
    | null
  >(null);
  async function load() {
    setStatus("");
    try {
      const response = await fetch("/api/profile", { cache: "no-store" });
      if (response.status === 401) {
        setSignedOut(true);
        return;
      }
      if (!response.ok) throw new Error();
      const data = (await response.json()) as { active: Mode };
      setActive(data.active);
    } catch {
      setStatus("Profil tidak dapat dimuat. Coba lagi.");
    }
  }
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    if (active !== "seller") return;
    let activeRequest = true;
    setSellerDrafts(null);
    setDraftError(false);
    void fetch("/api/drafts?scope=seller", { cache: "no-store" })
      .then(async (response) => {
        if (response.status === 401 || response.status === 403) {
          if (activeRequest) setSignedOut(true);
          return;
        }
        if (!response.ok) throw new Error();
        const data = (await response.json()) as {
          listings: {
            id: string;
            business_name: string;
            published: boolean;
            review_status: string;
            review_reason: string | null;
          }[];
        };
        if (activeRequest) setSellerDrafts(data.listings);
      })
      .catch(() => {
        if (activeRequest) setDraftError(true);
      });
    return () => {
      activeRequest = false;
    };
  }, [active, draftRetry]);
  async function switchProfile(next: Mode) {
    setBusy(true);
    setStatus("");
    try {
      const response = await fetch("/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: next }),
      });
      if (response.status === 401) {
        setSignedOut(true);
        return;
      }
      if (!response.ok) throw new Error();
      setActive(next);
    } catch {
      setStatus("Profil tidak dapat diganti. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }
  if (signedOut)
    return (
      <main id="main-content" tabIndex={-1} className="page-shell">
        <h1>Masuk ke akun</h1>
        <p>Masuk untuk melihat profil Anda. Anda tetap dapat menjelajahi bisnis tanpa akun.</p>
        <a href="/sign-in?redirect_url=%2Fprofile">Masuk</a> ·{" "}
        <a href="/explore">Jelajahi bisnis</a>
      </main>
    );
  return (
    <main id="main-content" tabIndex={-1} className="page-shell">
      <header className="admin-heading">
        <div>
          <p className="eyebrow">AKUN ANDA</p>
          <h1>Profil {active === "seller" ? "penjual" : "pembeli"}</h1>
          <p>Satu akun untuk membeli dan menjual bisnis.</p>
        </div>
        <UserButton />
      </header>
      <p role="status">{status || (!active ? "Memuat profil…" : "")}</p>
      {!active && status && (
        <Button type="button" onClick={() => void load()}>
          Coba lagi
        </Button>
      )}
      {active && (
        <>
          <div aria-label="Ganti profil" className="profile-switch">
            <Button
              type="button"
              variant={active === "buyer" ? "default" : "outline"}
              aria-pressed={active === "buyer"}
              disabled={busy}
              onClick={() => void switchProfile("buyer")}
            >
              Pembeli
            </Button>
            <Button
              type="button"
              variant={active === "seller" ? "default" : "outline"}
              aria-pressed={active === "seller"}
              disabled={busy}
              onClick={() => void switchProfile("seller")}
            >
              Penjual
            </Button>
          </div>
          {active === "buyer" ? (
            <>
              <div className="profile-tabs" aria-label="Bagian profil pembeli">
                <Button
                  type="button"
                  variant={buyerTab === "saved" ? "default" : "outline"}
                  aria-pressed={buyerTab === "saved"}
                  onClick={() => setBuyerTab("saved")}
                >
                  Bisnis tersimpan
                </Button>
                <Button
                  type="button"
                  variant={buyerTab === "searches" ? "default" : "outline"}
                  aria-pressed={buyerTab === "searches"}
                  onClick={() => setBuyerTab("searches")}
                >
                  Pencarian tersimpan
                </Button>
              </div>
              {buyerTab === "saved" ? <SavedListings /> : <SavedSearches />}
            </>
          ) : (
            <section className="profile-panel">
              <h2>Profil penjual</h2>
              <h3>Listing Anda</h3>
              <p>
                <a href="/sell">Buat atau lanjutkan draf bisnis</a>
              </p>
              {draftError ? (
                <>
                  <p role="alert">Draf tidak dapat dimuat.</p>
                  <Button type="button" onClick={() => setDraftRetry((value) => value + 1)}>
                    Coba lagi
                  </Button>
                </>
              ) : sellerDrafts === null ? (
                <p>Memuat draf Anda…</p>
              ) : sellerDrafts.length ? (
                <ul>
                  {sellerDrafts.map((listing) => (
                    <li key={listing.id}>
                      <a href={`/sell?listing=${encodeURIComponent(listing.id)}`}>
                        {listing.business_name || "Draf tanpa judul"}
                      </a>{" "}
                      —{" "}
                      {listing.review_status === "pending"
                        ? listing.published
                          ? "Revisi menunggu tinjauan; versi saat ini publik"
                          : "Menunggu tinjauan; belum publik"
                        : listing.review_status === "returned"
                          ? `${listing.published ? "Versi saat ini publik. " : ""}Dikembalikan: ${listing.review_reason || "lihat alasan admin"}`
                          : listing.published
                            ? "Publik"
                            : "Draf pribadi"}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Belum ada draf bisnis.</p>
              )}
            </section>
          )}
        </>
      )}
    </main>
  );
}
