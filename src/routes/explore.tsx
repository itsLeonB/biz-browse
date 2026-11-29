import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { createServerFn } from "@tanstack/react-start";
import { MapPinIcon, SearchIcon, StoreIcon } from "lucide-react";
import { FavoriteButton } from "@/components/favorite-button";
import { CompareControl } from "@/components/comparison";
import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
} from "@/components/ui/empty";
import {
  directorySearchToUrl,
  normalizeDirectorySearch,
  type DirectorySearch,
} from "@/lib/directory-search";

const directory = createServerFn()
  .validator((data: unknown) => data)
  .handler(async ({ data }) => {
    const { getDirectory } = await import("../server/directory.server");
    return getDirectory(data);
  });

export const Route = createFileRoute("/explore")({
  validateSearch: (search: Record<string, unknown>) => search,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => directory({ data: normalizeDirectorySearch(deps) ?? deps }),
  pendingComponent: () => (
    <main id="main-content" tabIndex={-1} className="page-shell" role="status">
      Memuat bisnis…
    </main>
  ),
  errorComponent: () => (
    <main id="main-content" tabIndex={-1} className="page-shell" role="alert">
      <h1>Bisnis belum dapat dimuat</h1>
      <p>Periksa koneksi Anda dan coba lagi.</p>
      <a href="">Coba lagi</a>
    </main>
  ),
  component: Directory,
});

function hrefWith(criteria: DirectorySearch, changes: Partial<DirectorySearch> = {}) {
  return `/explore${directorySearchToUrl({ ...criteria, ...changes })}`;
}

function Directory() {
  const data = Route.useLoaderData();
  const raw = Route.useSearch() as Record<string, unknown>;
  const [searchName, setSearchName] = useState("");
  const [saveStatus, setSaveStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const filters = normalizeDirectorySearch(raw);
  const criteriaKey =
    filters &&
    JSON.stringify({
      ...filters,
      category: [...filters.category].sort(),
      city: [...filters.city].sort(),
      operatingModel: [...filters.operatingModel].sort(),
      scale: [...filters.scale].sort(),
    });
  useEffect(() => {
    setHydrated(true);
    setSearchName("");
    setSaveStatus("");
    try {
      const pending = JSON.parse(sessionStorage.getItem("pending-saved-search-name") ?? "null");
      if (pending?.criteria === criteriaKey && typeof pending.name === "string") {
        setSearchName(pending.name);
        setSaveStatus("Masuk kembali untuk menyimpan pencarian ini, lalu tekan Simpan pencarian.");
      }
    } catch {
      // Storage is optional; browsing must still work.
    }
  }, [criteriaKey]);
  if (!data || !filters)
    return (
      <main id="main-content" tabIndex={-1} className="page-shell">
        <div className="page-intro">
          <h1>Jelajahi bisnis</h1>
        </div>
        <Alert variant="destructive">
          <AlertTitle>Filter tidak valid</AlertTitle>
          <AlertDescription>
            Periksa alamat pencarian atau <a href="/explore">hapus semua filter</a>.
          </AlertDescription>
        </Alert>
      </main>
    );
  const criteria = filters;
  async function saveCurrentSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setSaveStatus("");
    try {
      const response = await fetch("/api/saved-searches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: searchName, criteria }),
      });
      if (response.status === 401) {
        try {
          sessionStorage.setItem(
            "pending-saved-search-name",
            JSON.stringify({ name: searchName, criteria: criteriaKey }),
          );
        } catch {
          // The buyer can re-enter the name after signing in.
        }
        window.location.assign(
          `/sign-in?redirect_url=${encodeURIComponent(`/explore${directorySearchToUrl(criteria)}`)}`,
        );
        return;
      }
      if (!response.ok) throw new Error();
      try {
        sessionStorage.removeItem("pending-saved-search-name");
      } catch {
        // Cleanup failure does not undo the saved search.
      }
      setSearchName("");
      setSaveStatus("Pencarian tersimpan di profil pembeli.");
    } catch {
      setSaveStatus("Pencarian gagal disimpan. Data tetap ada; coba lagi.");
    } finally {
      setSaving(false);
    }
  }
  const categoryName = (id: string) => data.categories.find((item) => item.id === id)?.name ?? id;
  const cityName = (id: string) => data.cities.find((item) => item.id === id)?.name ?? id;
  const number = (value: string) => new Intl.NumberFormat("id-ID").format(BigInt(value));
  const chips: { label: string; change: Partial<DirectorySearch> }[] = [
    ...filters.category.map((id) => ({
      label: categoryName(id),
      change: { category: filters.category.filter((value) => value !== id) },
    })),
    ...filters.city.map((id) => ({
      label: cityName(id),
      change: { city: filters.city.filter((value) => value !== id) },
    })),
    ...filters.operatingModel.map((value) => ({
      label: `Model: ${value}`,
      change: { operatingModel: filters.operatingModel.filter((item) => item !== value) },
    })),
    ...filters.scale.map((value) => ({
      label: `Skala: ${value}`,
      change: { scale: filters.scale.filter((item) => item !== value) },
    })),
    ...(
      [
        ["minPrice", `Harga ≥ Rp ${number(filters.minPrice)}`],
        ["maxPrice", `Harga ≤ Rp ${number(filters.maxPrice)}`],
        ["minRevenue", `Omzet bulanan ≥ Rp ${number(filters.minRevenue)}`],
        ["maxRevenue", `Omzet bulanan ≤ Rp ${number(filters.maxRevenue)}`],
        ["minProfit", `Laba bulanan ≥ Rp ${number(filters.minProfit)}`],
        ["maxProfit", `Laba bulanan ≤ Rp ${number(filters.maxProfit)}`],
        ["minAge", `Usia ≥ ${filters.minAge} tahun`],
        ["maxAge", `Usia ≤ ${filters.maxAge} tahun`],
      ] as const
    )
      .filter(([key]) => Boolean(filters[key]))
      .map(([key, label]) => ({ label, change: { [key]: "" } })),
    ...(filters.q ? [{ label: `Kata kunci: ${filters.q}`, change: { q: "" } }] : []),
  ];

  return (
    <main id="main-content" tabIndex={-1} className="page-shell explore-page">
      <div className="page-intro directory-intro">
        <p className="directory-crumb">
          <a href="/">Beranda</a> / Jelajahi bisnis
        </p>
        <h1>
          Temukan bisnis <em>untuk Anda.</em>
        </h1>
        <p>Jelajahi bisnis akuisisi yang tersedia. Informasi dan angka berasal dari pemilik.</p>
      </div>
      <div className="directory-layout">
        <search className="filter-panel" aria-label="Cari dan filter bisnis">
          <h2>Sesuaikan pencarian</h2>
          <form method="get" action="/explore">
            <label className="directory-search-label" htmlFor="q">
              Cari bisnis
            </label>
            <input
              className="directory-search-input"
              id="q"
              name="q"
              type="search"
              maxLength={120}
              placeholder="Nama, industri, lokasi..."
              defaultValue={filters.q}
            />
            <fieldset className="directory-filter-group">
              <legend>Industri</legend>
              {data.categories.map((item) => (
                <label key={item.id}>
                  <input
                    id={`category-${item.id}`}
                    type="checkbox"
                    name="category"
                    value={item.id}
                    defaultChecked={filters.category.includes(item.id)}
                  />
                  {item.name}
                </label>
              ))}
            </fieldset>
            <fieldset className="directory-filter-group">
              <legend>Kota/kabupaten</legend>
              {data.cities.map((item) => (
                <label key={item.id}>
                  <input
                    id={`city-${item.id}`}
                    type="checkbox"
                    name="city"
                    value={item.id}
                    defaultChecked={filters.city.includes(item.id)}
                  />
                  {item.name}
                </label>
              ))}
            </fieldset>
            {data.operatingModels.length > 0 && (
              <fieldset className="directory-filter-group">
                <legend>Model operasional</legend>
                {data.operatingModels.map((value) => (
                  <label key={value}>
                    <input
                      type="checkbox"
                      name="operatingModel"
                      value={value}
                      defaultChecked={filters.operatingModel.includes(value)}
                    />
                    {value}
                  </label>
                ))}
              </fieldset>
            )}
            {data.scales.length > 0 && (
              <fieldset className="directory-filter-group">
                <legend>Skala usaha</legend>
                {data.scales.map((value) => (
                  <label key={value}>
                    <input
                      type="checkbox"
                      name="scale"
                      value={value}
                      defaultChecked={filters.scale.includes(value)}
                    />
                    {value}
                  </label>
                ))}
              </fieldset>
            )}
            <fieldset className="directory-filter-group">
              <legend>Harga yang diminta (Rp)</legend>
              <label htmlFor="minPrice">Minimum</label>
              <input
                id="minPrice"
                name="minPrice"
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                defaultValue={filters.minPrice}
              />
              <label htmlFor="maxPrice">Maksimum</label>
              <input
                id="maxPrice"
                name="maxPrice"
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                defaultValue={filters.maxPrice}
              />
            </fieldset>
            <fieldset className="directory-filter-group">
              <legend>Omzet bulanan (Rp)</legend>
              <label htmlFor="minRevenue">Minimum</label>
              <input
                id="minRevenue"
                name="minRevenue"
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                defaultValue={filters.minRevenue}
              />
              <label htmlFor="maxRevenue">Maksimum</label>
              <input
                id="maxRevenue"
                name="maxRevenue"
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                defaultValue={filters.maxRevenue}
              />
              <small>Hanya angka bulanan yang dilaporkan pemilik.</small>
            </fieldset>
            <fieldset className="directory-filter-group">
              <legend>Laba bersih bulanan (Rp)</legend>
              <label htmlFor="minProfit">Minimum</label>
              <input
                id="minProfit"
                name="minProfit"
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                defaultValue={filters.minProfit}
              />
              <label htmlFor="maxProfit">Maksimum</label>
              <input
                id="maxProfit"
                name="maxProfit"
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                defaultValue={filters.maxProfit}
              />
            </fieldset>
            <fieldset className="directory-filter-group">
              <legend>Usia usaha (tahun)</legend>
              <label htmlFor="minAge">Minimum</label>
              <input
                id="minAge"
                name="minAge"
                type="number"
                inputMode="numeric"
                min="0"
                max="999"
                step="1"
                defaultValue={filters.minAge}
              />
              <label htmlFor="maxAge">Maksimum</label>
              <input
                id="maxAge"
                name="maxAge"
                type="number"
                inputMode="numeric"
                min="0"
                max="999"
                step="1"
                defaultValue={filters.maxAge}
              />
            </fieldset>
            <input type="hidden" name="sort" value={filters.sort} />
            <input type="hidden" name="view" value={filters.view} />
            <div className="flex flex-col gap-2">
              <button className={buttonVariants()} type="submit">
                <SearchIcon aria-hidden="true" data-icon="inline-start" />
                Terapkan filter
              </button>
              <a className={buttonVariants({ variant: "ghost" })} href="/explore">
                Hapus filter
              </a>
            </div>
          </form>
        </search>
        <section aria-labelledby="results-heading" className="directory-results min-w-0">
          <div className="results-heading">
            <div>
              <h2 id="results-heading">Bisnis yang tersedia</h2>
              <p className="muted-copy" role="status" aria-live="polite">
                {new Intl.NumberFormat("id-ID").format(data.listings.length)} bisnis ditemukan
              </p>
            </div>
            <div className="directory-toolbar" aria-label="Urutkan dan ubah tampilan">
              <span>Urutkan:</span>
              {(
                [
                  ["name-asc", "Nama"],
                  ["price-asc", "Harga terendah"],
                  ["price-desc", "Harga tertinggi"],
                  ["profit-desc", "Laba bulanan"],
                ] as const
              ).map(([sort, label]) => (
                <a
                  key={sort}
                  aria-current={filters.sort === sort ? "page" : undefined}
                  href={hrefWith(filters, { sort })}
                >
                  {label}
                </a>
              ))}
              <a
                className={filters.view === "grid" ? "directory-view active" : "directory-view"}
                aria-label="Tampilan grid"
                aria-current={filters.view === "grid" ? "page" : undefined}
                href={hrefWith(filters, { view: "grid" })}
              >
                Grid
              </a>
              <a
                className={filters.view === "list" ? "directory-view active" : "directory-view"}
                aria-label="Tampilan daftar"
                aria-current={filters.view === "list" ? "page" : undefined}
                href={hrefWith(filters, { view: "list" })}
              >
                Daftar
              </a>
            </div>
          </div>
          <form className="save-search-form" onSubmit={saveCurrentSearch}>
            <label htmlFor="saved-search-name">Simpan pencarian ini</label>
            <input
              id="saved-search-name"
              name="name"
              maxLength={80}
              required
              disabled={!hydrated}
              value={searchName}
              onChange={(event) => setSearchName(event.target.value)}
            />
            <button
              className={buttonVariants({ variant: "outline" })}
              disabled={saving || !hydrated}
              type="submit"
            >
              {saving ? "Menyimpan…" : "Simpan pencarian"}
            </button>
            <p role="status" aria-live="polite">
              {saveStatus}
            </p>
          </form>
          {chips.length > 0 && (
            <div className="active-filters" aria-label="Filter aktif">
              {chips.map(({ label, change }, index) => (
                <span className="filter-chip" key={`${label}-${index}`}>
                  {label}{" "}
                  <a href={hrefWith(filters, change)} aria-label={`Hapus filter ${label}`}>
                    ×
                  </a>
                </span>
              ))}
              <a className="clear-filters" href="/explore">
                Hapus semua
              </a>
            </div>
          )}
          {data.listings.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyTitle>Tidak ada bisnis yang sesuai.</EmptyTitle>
                <EmptyDescription>Coba kata kunci atau filter lain.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <a className={buttonVariants({ variant: "outline" })} href="/explore">
                  Hapus filter
                </a>
              </EmptyContent>
            </Empty>
          ) : (
            <ul className={`listing-grid ${filters.view === "list" ? "directory-list-view" : ""}`}>
              {data.listings.map((listing, index) => (
                <li key={listing.id} className="listing-card">
                  <a href={`/listings/${listing.id}`}>
                    <Card>
                      {listing.photo ? (
                        <img
                          className="listing-photo"
                          src={`/api/photos/${listing.photo}`}
                          alt={`Foto ${listing.business_name}`}
                          width="640"
                          height="480"
                          loading={index < 2 ? "eager" : "lazy"}
                        />
                      ) : (
                        <div className="photo-placeholder">
                          <StoreIcon aria-hidden="true" className="size-8" />
                          <span>Foto belum tersedia</span>
                        </div>
                      )}
                      <CardHeader>
                        <Badge variant="secondary">{listing.category}</Badge>
                        <CardTitle>
                          <h3 className="line-clamp-2">{listing.business_name}</h3>
                        </CardTitle>
                        <CardDescription>
                          <span className="inline-flex items-center gap-1.5">
                            <MapPinIcon aria-hidden="true" className="size-4 shrink-0" />
                            {listing.city}
                          </span>
                        </CardDescription>
                      </CardHeader>
                      <CardContent>
                        <p className="muted-copy">Harga yang diminta pemilik</p>
                        <p className="price">
                          Rp {new Intl.NumberFormat("id-ID").format(BigInt(listing.asking_price))}
                        </p>
                        <p className="listing-facts">
                          {[listing.operating_model, listing.business_scale]
                            .filter(Boolean)
                            .join(" · ") || "Rincian operasional tidak tersedia"}
                        </p>
                        <p className="listing-facts">
                          Omzet bulanan:{" "}
                          {listing.monthly_revenue_amount === null
                            ? "Tidak disediakan"
                            : `Rp ${new Intl.NumberFormat("id-ID").format(BigInt(listing.monthly_revenue_amount))}`}
                        </p>
                        <p className="listing-facts">
                          Laba bersih bulanan:{" "}
                          {listing.monthly_net_profit_amount === null
                            ? "Tidak disediakan"
                            : `Rp ${new Intl.NumberFormat("id-ID").format(BigInt(listing.monthly_net_profit_amount))}`}
                        </p>
                      </CardContent>
                      <CardFooter>
                        <span>Lihat detail bisnis</span>
                      </CardFooter>
                    </Card>
                  </a>
                  <FavoriteButton id={listing.id} name={listing.business_name} />
                  <CompareControl id={listing.id} name={listing.business_name} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
