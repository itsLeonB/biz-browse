import { createFileRoute, redirect } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { buttonVariants } from "@/components/ui/button";

const homeData = createServerFn().handler(async () => {
  const { getDirectory } = await import("../server/directory.server");
  return getDirectory({});
});

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>) => search,
  beforeLoad: ({ search }) => {
    if (["category", "city", "minPrice", "maxPrice"].some((key) => key in search)) {
      throw redirect({ href: `/explore${windowSearch(search)}` });
    }
  },
  loader: () => homeData(),
  pendingComponent: () => <main className="page-shell">Memuat bisnis…</main>,
  errorComponent: () => (
    <main className="page-shell" role="alert">
      <h1>Bisnis belum dapat dimuat</h1>
      <p>Periksa koneksi Anda dan coba lagi.</p>
      <a href="/">Coba lagi</a>
    </main>
  ),
  component: Home,
});

function windowSearch(search: Record<string, unknown>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (typeof value === "string" || typeof value === "number") params.set(key, String(value));
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

function Home() {
  const { categories, listings } = Route.useLoaderData();
  return (
    <main id="main-content" tabIndex={-1} className="home-shell">
      <section className="editorial-hero">
        <div>
          <span>Marketplace bisnis Indonesia</span>
          <h1>
            Bisnis yang tepat.
            <br />
            <em>Babak baru Anda.</em>
          </h1>
          <p>
            Temukan bisnis yang siap beralih tangan dan bicarakan peluangnya langsung dengan
            pemilik.
          </p>
          <a className="hero-action" href="/explore">
            Cari bisnis
          </a>
        </div>
      </section>
      <section className="home-section" aria-labelledby="category-heading">
        <p className="eyebrow">TEMUKAN PELUANG</p>
        <h2 id="category-heading">Jelajahi berdasarkan kategori</h2>
        <p>Pilih bidang usaha untuk melihat bisnis yang tersedia.</p>
        <ul className="home-categories">
          {categories.map((category) => (
            <li key={category.id}>
              <a href={`/explore?category=${encodeURIComponent(category.id)}`}>
                <strong>{category.name}</strong>
                <span>Lihat bisnis →</span>
              </a>
            </li>
          ))}
        </ul>
      </section>
      {listings.length > 0 && (
        <section className="home-section" aria-labelledby="recent-heading">
          <p className="eyebrow">BISNIS TERSEDIA</p>
          <h2 id="recent-heading">Jelajahi bisnis</h2>
          <ul className="home-listings">
            {listings.slice(0, 3).map((listing) => (
              <li key={listing.id}>
                <a href={`/listings/${listing.id}`}>
                  {listing.photo ? (
                    <img
                      src={`/api/photos/${listing.photo}`}
                      alt={`Foto ${listing.business_name}`}
                      width="640"
                      height="480"
                      loading="lazy"
                    />
                  ) : (
                    <div className="photo-placeholder">Foto belum tersedia</div>
                  )}
                  <div>
                    <p>
                      {listing.category} · {listing.city}
                    </p>
                    <h3>{listing.business_name}</h3>
                    <p>Harga yang diminta pemilik</p>
                    <strong>
                      Rp {new Intl.NumberFormat("id-ID").format(BigInt(listing.asking_price))}
                    </strong>
                  </div>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="home-section home-discover">
        <div>
          <p className="eyebrow">BISNIS UNTUK ANDA</p>
          <h2>Temukan langkah berikutnya</h2>
          <p>
            {new Intl.NumberFormat("id-ID").format(listings.length)} bisnis tersedia untuk
            dijelajahi.
          </p>
        </div>
        <a className={buttonVariants()} href="/explore">
          Jelajahi semua bisnis
        </a>
      </section>
    </main>
  );
}
