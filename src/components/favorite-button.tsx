import { useEffect, useRef, useState } from "react";
import { useAuth } from "@clerk/tanstack-react-start";
import { Button } from "@/components/ui/button";

type FavoriteResult = { signedOut: true } | { ids: string[] };
let pending: { session: string; promise: Promise<FavoriteResult> } | null = null;
let revision = 0;
const changedEvent = "alihusaha:favorites-change";

function readFavorites(session: string) {
  if (!pending || pending.session !== session) {
    const promise = fetch("/api/favorites", { cache: "no-store" })
      .then(async (response): Promise<FavoriteResult> => {
        if (response.status === 401) return { signedOut: true };
        if (!response.ok) throw new Error();
        const items = (await response.json()) as { id: string }[];
        return { ids: items.map((item) => item.id) };
      })
      .finally(() => {
        if (pending?.promise === promise) pending = null;
      });
    pending = { session, promise };
  }
  return pending.promise;
}

type Change =
  | { session: string; id: string; saved: boolean }
  | { session: string; signedOut: true };
function announce(change: Change) {
  revision++;
  window.dispatchEvent(new CustomEvent<Change>(changedEvent, { detail: change }));
}

export function FavoriteButton({
  id,
  name,
  onRemove,
  initiallySaved,
}: {
  id: string;
  name: string;
  onRemove?: () => void;
  initiallySaved?: boolean;
}) {
  const { isLoaded, isSignedIn, sessionId } = useAuth();
  const [state, setState] = useState<{
    id: string;
    session: string | null | undefined;
    saved: boolean | null;
  }>({
    id,
    session: sessionId,
    saved: initiallySaved ?? null,
  });
  const [signedOut, setSignedOut] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const current = useRef({ id, sessionId });
  current.current = { id, sessionId };
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const saved =
    isLoaded && isSignedIn && state.id === id && state.session === sessionId ? state.saved : null;

  useEffect(() => {
    let active = true;
    setError("");
    setSignedOut(false);
    setState({ id, session: sessionId, saved: initiallySaved ?? null });
    const update = (event: Event) => {
      const change = (event as CustomEvent<Change>).detail;
      if (change.session !== sessionId) return;
      if ("signedOut" in change) setSignedOut(true);
      else if (change.id === id) setState({ id, session: sessionId, saved: change.saved });
    };
    window.addEventListener(changedEvent, update);
    if (isLoaded && isSignedIn && sessionId && initiallySaved === undefined) {
      const currentRevision = revision;
      void readFavorites(sessionId)
        .then((result) => {
          if (!active) return;
          if ("signedOut" in result) announce({ session: sessionId, signedOut: true });
          else if (revision === currentRevision)
            setState({ id, session: sessionId, saved: result.ids.includes(id) });
          else setRetry((value) => value + 1);
        })
        .catch(() => {
          if (active) setError("Status simpan tidak dapat dimuat.");
        });
    }
    return () => {
      active = false;
      window.removeEventListener(changedEvent, update);
    };
  }, [id, initiallySaved, retry, isLoaded, isSignedIn, sessionId]);

  async function toggle() {
    if (saved === null || !sessionId || !isSignedIn) return;
    setBusyId(id);
    setError("");
    try {
      const response = await fetch("/api/favorites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, saved: !saved }),
      });
      if (response.status === 401) {
        announce({ session: sessionId, signedOut: true });
        return;
      }
      if (!response.ok) throw new Error();
      announce({ session: sessionId, id, saved: !saved });
      if (saved && current.current.sessionId === sessionId) onRemove?.();
    } catch {
      if (current.current.id === id && current.current.sessionId === sessionId)
        setError("Perubahan tidak tersimpan. Coba lagi.");
    } finally {
      setBusyId((current) => (current === id ? null : current));
    }
  }
  if (signedOut || (isLoaded && !isSignedIn))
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
          disabled={busyId === id}
          onClick={() => void toggle()}
        >
          {busyId === id ? "Menyimpan…" : saved ? "Hapus dari simpanan" : "Simpan"}
        </Button>
      ) : error ? (
        <Button type="button" variant="outline" onClick={() => setRetry((value) => value + 1)}>
          Coba lagi
        </Button>
      ) : (
        <span>Memuat status…</span>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
