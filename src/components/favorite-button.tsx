import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

export function FavoriteButton({
  id,
  name,
  onRemove,
}: {
  id: string;
  name: string;
  onRemove?: () => void;
}) {
  const [saved, setSaved] = useState<boolean | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function load() {
    setError("");
    try {
      const response = await fetch("/api/favorites", { cache: "no-store" });
      if (response.status === 401) {
        setSignedOut(true);
        return;
      }
      if (!response.ok) throw new Error();
      const items = (await response.json()) as { id: string }[];
      setSaved(items.some((item) => item.id === id));
    } catch {
      setError("Status simpan tidak dapat dimuat.");
    }
  }
  useEffect(() => {
    void load();
  }, [id]);
  async function toggle() {
    if (saved === null) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/favorites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, saved: !saved }),
      });
      if (response.status === 401) {
        setSignedOut(true);
        return;
      }
      if (!response.ok) throw new Error();
      setSaved(!saved);
      if (saved) onRemove?.();
    } catch {
      setError("Perubahan tidak tersimpan. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }
  if (signedOut)
    return (
      <a
        href={`/sign-in?redirect_url=${encodeURIComponent(typeof window === "undefined" ? "/profile" : window.location.pathname + window.location.search)}`}
      >
        Masuk untuk menyimpan {name}
      </a>
    );
  return (
    <div>
      {saved !== null ? (
        <Button
          type="button"
          variant="outline"
          aria-pressed={saved}
          aria-label={`${saved ? "Hapus" : "Simpan"} ${name}`}
          disabled={busy}
          onClick={() => void toggle()}
        >
          {busy ? "Menyimpan…" : saved ? "Hapus dari simpanan" : "Simpan"}
        </Button>
      ) : error ? (
        <Button type="button" variant="outline" onClick={() => void load()}>
          Coba lagi
        </Button>
      ) : (
        <span>Memuat status…</span>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
