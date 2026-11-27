import { useEffect, useState } from "react";
import { directorySearchToUrl, type DirectorySearch } from "@/lib/directory-search";
import { Button, buttonVariants } from "@/components/ui/button";

type Search = { id: string; name: string; criteria: DirectorySearch | null };
export function SavedSearches() {
  const [items, setItems] = useState<Search[] | null>(null);
  const [message, setMessage] = useState("");
  const [busyId, setBusyId] = useState("");
  async function load() {
    setMessage("");
    try {
      const response = await fetch("/api/saved-searches", { cache: "no-store" });
      if (response.status === 401) {
        setMessage("Sesi berakhir. Masuk kembali untuk melihat pencarian tersimpan.");
        return;
      }
      if (!response.ok) throw new Error();
      setItems((await response.json()) as Search[]);
    } catch {
      setMessage("Pencarian tersimpan tidak dapat dimuat. Coba lagi.");
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function remove(id: string) {
    setBusyId(id);
    setMessage("");
    try {
      const response = await fetch("/api/saved-searches", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (response.status === 401) {
        setMessage("Sesi berakhir. Masuk kembali, lalu coba lagi.");
        return;
      }
      if (!response.ok) throw new Error();
      setItems((current) => current?.filter((item) => item.id !== id) ?? null);
      setMessage("Pencarian dihapus.");
    } catch {
      setMessage("Pencarian gagal dihapus. Coba lagi.");
    } finally {
      setBusyId("");
    }
  }
  return (
    <section className="profile-panel" aria-labelledby="searches-heading">
      <p className="eyebrow">PENCARIAN ANDA</p>
      <h2 id="searches-heading">Pencarian tersimpan</h2>
      <p role="status" aria-live="polite">
        {message || (!items ? "Memuat pencarian…" : "")}
      </p>
      {message.includes("Sesi berakhir") && (
        <a href="/sign-in?redirect_url=%2Fprofile">Masuk kembali</a>
      )}
      {message.includes("tidak dapat dimuat") && (
        <Button type="button" onClick={() => void load()}>
          Coba lagi
        </Button>
      )}
      {items?.length === 0 && (
        <p>
          Belum ada pencarian tersimpan. <a href="/explore">Jelajahi bisnis</a>.
        </p>
      )}
      {items && items.length > 0 && (
        <ul className="saved-search-list">
          {items.map((item) => (
            <li key={item.id}>
              <div>
                <h3>{item.name}</h3>
                {item.criteria ? (
                  <p>
                    {[
                      item.criteria.q,
                      ...item.criteria.category.map((x) => `Industri ${x}`),
                      ...item.criteria.city.map((x) => `Kota ${x}`),
                    ]
                      .filter(Boolean)
                      .join(" · ") || "Semua bisnis"}
                  </p>
                ) : (
                  <p role="alert">
                    Kriteria ini tidak lagi didukung. Hapus pencarian atau buat pencarian baru.
                  </p>
                )}
              </div>
              <div className="saved-search-actions">
                {item.criteria && (
                  <a
                    className={buttonVariants()}
                    href={`/explore${directorySearchToUrl(item.criteria)}`}
                  >
                    Buka pencarian
                  </a>
                )}
                <Button
                  type="button"
                  variant="outline"
                  disabled={busyId === item.id}
                  onClick={() => void remove(item.id)}
                >
                  {busyId === item.id ? "Menghapus…" : "Hapus"}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
