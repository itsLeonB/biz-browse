import { useEffect, useState } from "react";
import { useAuth } from "@clerk/tanstack-react-start";
import { Button } from "@/components/ui/button";
import { FavoriteButton } from "@/components/favorite-button";

type Listing = {
  id: string;
  business_name: string | null;
  asking_price: string | null;
  category: string | null;
  city: string | null;
  photo: string | null;
};
export function SavedListings() {
  const { isLoaded, isSignedIn, sessionId } = useAuth();
  if (!isLoaded) return <p>Memuat listing…</p>;
  if (!isSignedIn || !sessionId)
    return (
      <p>
        Sesi berakhir. <a href="/sign-in?redirect_url=%2Fprofile">Masuk kembali</a>.
      </p>
    );
  return <SavedListingsForSession key={sessionId} sessionId={sessionId} />;
}

function SavedListingsForSession({ sessionId }: { sessionId: string }) {
  const [items, setItems] = useState<Listing[] | null>(null);
  const [error, setError] = useState("");
  const [signedOut, setSignedOut] = useState(false);
  async function load() {
    setError("");
    try {
      const response = await fetch("/api/favorites", { cache: "no-store" });
      if (response.status === 401) {
        setSignedOut(true);
        return;
      }
      if (!response.ok) throw new Error();
      setItems((await response.json()) as Listing[]);
    } catch {
      setError("Listing tersimpan tidak dapat dimuat.");
    }
  }
  useEffect(() => {
    void load();
    const signOut = (event: Event) => {
      const change = (event as CustomEvent<{ session: string; signedOut?: true }>).detail;
      if (change.session === sessionId && change.signedOut) setSignedOut(true);
    };
    window.addEventListener("alihusaha:favorites-change", signOut);
    return () => window.removeEventListener("alihusaha:favorites-change", signOut);
  }, [sessionId]);
  return (
    <section className="profile-panel" aria-labelledby="saved-heading">
      <p className="eyebrow">KOLEKSI ANDA</p>
      <h2 id="saved-heading">Listing tersimpan</h2>
      {signedOut ? (
        <p>
          Sesi berakhir. <a href="/sign-in?redirect_url=%2Fprofile">Masuk kembali</a>.
        </p>
      ) : error ? (
        <>
          <p role="alert">{error}</p>
          <Button onClick={() => void load()}>Coba lagi</Button>
        </>
      ) : !items ? (
        <p>Memuat listing…</p>
      ) : items.length === 0 ? (
        <p>
          Belum ada listing tersimpan. <a href="/explore">Jelajahi bisnis</a>.
        </p>
      ) : (
        <ul className="home-listings">
          {items.map((item) => (
            <li key={item.id}>
              {item.business_name && item.asking_price ? (
                <a href={`/listings/${item.id}`}>
                  {item.photo ? (
                    <img
                      src={`/api/photos/${item.photo}`}
                      alt={`Foto ${item.business_name}`}
                      width="640"
                      height="480"
                    />
                  ) : (
                    <div className="photo-placeholder">Foto belum tersedia</div>
                  )}
                  <div>
                    <p>
                      {item.category} · {item.city}
                    </p>
                    <h3>{item.business_name}</h3>
                    <p>Harga yang diminta pemilik</p>
                    <strong>
                      Rp {new Intl.NumberFormat("id-ID").format(BigInt(item.asking_price))}
                    </strong>
                  </div>
                </a>
              ) : (
                <div>
                  <h3>Listing tidak tersedia</h3>
                  <p>Listing ini tidak lagi tersedia untuk umum.</p>
                </div>
              )}
              <FavoriteButton
                id={item.id}
                initiallySaved
                name={item.business_name ?? "listing tidak tersedia"}
                onRemove={() =>
                  setItems((current) => current?.filter((x) => x.id !== item.id) ?? null)
                }
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
