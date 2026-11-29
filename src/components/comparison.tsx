import { useEffect, useState } from "react";
import { ArrowRightIcon, XIcon } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";

const storageKey = "alihusaha.comparison.v1";
const changedEvent = "alihusaha:comparison-change";
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Listing = {
  id: string;
  business_name: string;
  category: string;
  city: string;
  district: string;
  asking_price: string;
  operating_model: string;
  business_scale: string;
  business_age_years: number | null;
  staff_count: number | null;
  monthly_revenue_amount: string | null;
  monthly_net_profit_amount: string | null;
  revenue_amount: string | null;
  revenue_period: string;
  revenue_meaning: string;
  profit_amount: string | null;
  profit_period: string;
  profit_meaning: string;
};

function getIds() {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(storageKey) ?? "[]");
    return Array.isArray(stored)
      ? [
          ...new Set(
            stored
              .filter((id): id is string => typeof id === "string" && uuidPattern.test(id))
              .map((id) => id.toLowerCase()),
          ),
        ].slice(0, 3)
      : [];
  } catch {
    return [];
  }
}

function saveIds(ids: string[]) {
  const unique = [
    ...new Set(ids.filter((id) => uuidPattern.test(id)).map((id) => id.toLowerCase())),
  ].slice(0, 3);
  sessionStorage.setItem(storageKey, JSON.stringify(unique));
  window.dispatchEvent(new Event(changedEvent));
}

function toggleComparison(id: string, selected: boolean) {
  id = id.toLowerCase();
  const current = getIds();
  if (selected && !current.includes(id) && current.length < 3) saveIds([...current, id]);
  if (!selected) saveIds(current.filter((item) => item !== id));
}

function useComparisonIds() {
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    const update = () => setIds(getIds());
    update();
    window.addEventListener(changedEvent, update);
    return () => window.removeEventListener(changedEvent, update);
  }, []);
  return ids;
}

export function CompareControl({ id, name }: { id: string; name: string }) {
  const ids = useComparisonIds();
  const selected = ids.includes(id.toLowerCase());
  const capped = !selected && ids.length === 3;
  return (
    <label className="compare-control">
      <input
        type="checkbox"
        checked={selected}
        disabled={capped}
        onChange={(event) => toggleComparison(id, event.target.checked)}
        aria-label={`Bandingkan bisnis ini: ${name}`}
      />
      Bandingkan bisnis ini
    </label>
  );
}

async function loadListings(ids: string[]) {
  if (!ids.length) return [];
  const response = await fetch(`/api/comparison?ids=${encodeURIComponent(ids.join(","))}`, {
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Gagal memuat perbandingan");
  return ((await response.json()) as { listings: Listing[] }).listings;
}

export function ComparisonBar() {
  const ids = useComparisonIds();
  const [listings, setListings] = useState<Listing[]>([]);
  useEffect(() => {
    let active = true;
    void loadListings(ids)
      .then((items) => active && setListings(items))
      .catch(() => active && setListings([]));
    return () => {
      active = false;
    };
  }, [ids]);
  if (!ids.length) return null;
  return (
    <aside className="compare-bar" aria-label="Pilihan perbandingan">
      <span aria-live="polite">
        <strong>{ids.length}/3</strong> dipilih
      </span>
      <div className="compare-names">
        {ids.map((id) => (
          <span key={id}>
            {listings.find((listing) => listing.id === id)?.business_name ?? "Memeriksa listing…"}
          </span>
        ))}
      </div>
      <a className={buttonVariants({ size: "sm" })} href="/compare">
        Bandingkan <ArrowRightIcon aria-hidden="true" data-icon="inline-end" />
      </a>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Kosongkan pilihan perbandingan"
        onClick={() => saveIds([])}
      >
        <XIcon aria-hidden="true" />
      </Button>
    </aside>
  );
}

function money(value: string | null) {
  return value === null
    ? "Belum diberikan"
    : `Rp ${new Intl.NumberFormat("id-ID").format(BigInt(value))}`;
}

function periodWarning(listings: Listing[], field: "revenue_period" | "profit_period") {
  const periods = new Set(
    listings
      .filter(
        (listing) =>
          (field === "revenue_period" ? listing.revenue_amount : listing.profit_amount) !== null,
      )
      .map((listing) => listing[field].trim().toLocaleLowerCase("id-ID")),
  );
  return periods.size > 1 ? "Periode berbeda; angka tidak setara." : null;
}

export function ComparisonView() {
  const ids = useComparisonIds();
  const [listings, setListings] = useState<Listing[]>([]);
  const [error, setError] = useState(false);
  const [loadedIds, setLoadedIds] = useState<string | null>(null);
  const idsKey = ids.join(",");
  useEffect(() => {
    let active = true;
    setError(false);
    setLoadedIds(null);
    void loadListings(ids)
      .then((items) => {
        if (active) {
          setListings(items);
          setLoadedIds(idsKey);
        }
      })
      .catch(() => {
        if (active) {
          setListings([]);
          setError(true);
          setLoadedIds(idsKey);
        }
      });
    return () => {
      active = false;
    };
  }, [ids, idsKey]);

  const loading = idsKey !== loadedIds;
  const unavailable =
    loading || error ? [] : ids.filter((id) => !listings.some((listing) => listing.id === id));
  const rows: [string, (listing: Listing) => string][] = [
    ["Kategori", (listing) => listing.category],
    ["Harga yang diminta", (listing) => money(listing.asking_price)],
    [
      "Lokasi",
      (listing) => [listing.district, listing.city].filter(Boolean).join(", ") || "Belum diberikan",
    ],
    [
      "Model dan skala",
      (listing) =>
        [listing.operating_model, listing.business_scale].filter(Boolean).join(" · ") ||
        "Belum diberikan",
    ],
    [
      "Usia bisnis",
      (listing) =>
        listing.business_age_years === null
          ? "Belum diberikan"
          : `${listing.business_age_years} tahun`,
    ],
    [
      "Jumlah staf",
      (listing) => (listing.staff_count === null ? "Belum diberikan" : String(listing.staff_count)),
    ],
    [
      "Pendapatan per bulan",
      (listing) =>
        `${money(listing.monthly_revenue_amount)}${listing.monthly_revenue_amount === null ? "" : " · Per bulan, dilaporkan pemilik"}`,
    ],
    [
      "Laba bersih per bulan",
      (listing) =>
        `${money(listing.monthly_net_profit_amount)}${listing.monthly_net_profit_amount === null ? "" : " · Per bulan, dilaporkan pemilik"}`,
    ],
    [
      "Pendapatan (data lama)",
      (listing) =>
        listing.revenue_amount === null
          ? "Belum diberikan"
          : `${money(listing.revenue_amount)} · ${listing.revenue_period || "Periode tidak dicatat"} · ${listing.revenue_meaning || "Arti tidak dicatat"}`,
    ],
    [
      "Laba (data lama)",
      (listing) =>
        listing.profit_amount === null
          ? "Belum diberikan"
          : `${money(listing.profit_amount)} · ${listing.profit_period || "Periode tidak dicatat"} · ${listing.profit_meaning || "Arti tidak dicatat"}`,
    ],
  ];

  return (
    <main id="main-content" tabIndex={-1} className="page-shell comparison-page">
      <p className="directory-crumb">
        <a href="/explore">Jelajahi bisnis</a> / Perbandingan
      </p>
      <h1>Bandingkan bisnis</h1>
      <p className="muted-copy">Angka keuangan dilaporkan pemilik dan belum diverifikasi.</p>
      {ids.length > 0 && (
        <Button variant="outline" onClick={() => saveIds([])}>
          Kosongkan pilihan
        </Button>
      )}
      {error ? (
        <p role="alert">
          Perbandingan belum dapat dimuat.{" "}
          <button type="button" onClick={() => setIdsAgain(ids)}>
            Coba lagi
          </button>
        </p>
      ) : null}
      {unavailable.length > 0 && (
        <div className="comparison-unavailable" role="status">
          <p>{unavailable.length} pilihan tidak lagi tersedia secara publik.</p>
          <Button
            variant="outline"
            onClick={() => saveIds(ids.filter((id) => !unavailable.includes(id)))}
          >
            Hapus pilihan tidak tersedia
          </Button>
        </div>
      )}
      {ids.length === 0 ? (
        <p>Belum ada bisnis untuk dibandingkan.</p>
      ) : loading ? (
        <p role="status">Memeriksa listing pilihan…</p>
      ) : listings.length > 0 ? (
        <div
          className="comparison-table-wrap"
          role="region"
          aria-label="Tabel perbandingan bisnis"
          tabIndex={0}
        >
          <table className="comparison-table">
            <caption>Perbandingan bisnis pilihan</caption>
            <thead>
              <tr>
                <th scope="col">Informasi</th>
                {listings.map((listing) => (
                  <th scope="col" key={listing.id}>
                    {listing.business_name}
                    <button
                      type="button"
                      aria-label={`Hapus ${listing.business_name} dari perbandingan`}
                      onClick={() => saveIds(ids.filter((id) => id !== listing.id))}
                    >
                      Hapus
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, value]) => {
                const warning =
                  label === "Pendapatan (data lama)"
                    ? periodWarning(listings, "revenue_period")
                    : label === "Laba (data lama)"
                      ? periodWarning(listings, "profit_period")
                      : null;
                return (
                  <tr key={label}>
                    <th scope="row">
                      {label}
                      {warning && <small className="comparison-warning">{warning}</small>}
                    </th>
                    {listings.map((listing) => (
                      <td key={listing.id}>{value(listing)}</td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : !error && unavailable.length === 0 ? (
        <p role="status">Memeriksa listing pilihan…</p>
      ) : null}
    </main>
  );
}

function setIdsAgain(ids: string[]) {
  saveIds([...ids]);
}
