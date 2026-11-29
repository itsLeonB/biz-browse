import { createFileRoute, redirect } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { FavoriteButton } from "@/components/favorite-button";
import { CompareControl } from "@/components/comparison";
import { buttonVariants } from "@/components/ui/button";

const homeData = createServerFn().handler(async () => {
  const { getDirectory } = await import("../server/directory.server");
  const data = await getDirectory({});
  if (!data) throw new Error("Unable to load public listings");
  return data;
});

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>) => search,
  beforeLoad: ({ search, location }) => {
    if (
      [
        "q",
        "category",
        "city",
        "operatingModel",
        "scale",
        "minPrice",
        "maxPrice",
        "minRevenue",
        "maxRevenue",
        "minProfit",
        "maxProfit",
        "minAge",
        "maxAge",
        "sort",
        "view",
      ].some((key) => key in search)
    ) {
      throw redirect({ href: `/explore${location.searchStr}` });
    }
  },
  loader: () => homeData(),
  pendingComponent: () => (
    <main id="main-content" tabIndex={-1} className="page-shell" role="status">
      Memuat bisnis…
    </main>
  ),
  errorComponent: () => (
    <main id="main-content" tabIndex={-1} className="page-shell" role="alert">
      <h1>Bisnis belum dapat dimuat</h1>
      <p>Periksa koneksi Anda dan coba lagi.</p>
      <a href="/">Coba lagi</a>
    </main>
  ),
  component: Home,
});

function Home() {
  const { categories, cities, listings } = Route.useLoaderData();
  return (
    <main id="main-content" tabIndex={-1} className="home-shell">
      <section className="home-hero" aria-label="Cari bisnis">
        <div className="editorial-hero">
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
        </div>
        <search>
          <form className="editorial-search" action="/explore" method="get">
            <label htmlFor="home-query">
              Cari bisnis
              <input
                id="home-query"
                name="q"
                type="search"
                maxLength={120}
                placeholder="Nama atau industri"
              />
            </label>
            <label htmlFor="home-category">
              Kategori
              <select id="home-category" name="category">
                <option value="">Semua kategori</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>
            <label htmlFor="home-city">
              Kota/kabupaten
              <select id="home-city" name="city">
                <option value="">Semua kota/kabupaten</option>
                {cities.map((city) => (
                  <option key={city.id} value={city.id}>
                    {city.name}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit">Cari bisnis</button>
          </form>
        </search>
      </section>
      <section className="home-section" aria-labelledby="category-heading">
        <p className="eyebrow">TEMUKAN PELUANG</p>
        <h2 id="category-heading">
          Jelajahi peluang <em>sesuai tujuan Anda.</em>
        </h2>
        <p>Pilih bidang usaha untuk melihat bisnis yang tersedia.</p>
        <ul className="home-categories">
          {categories.map((category) => (
            <li key={category.id}>
              <a href={`/explore?category=${encodeURIComponent(category.id)}`}>
                <span className="category-copy">
                  <strong>{category.name}</strong>
                  <span>Lihat bisnis →</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      </section>
      {listings.length > 0 && (
        <section className="home-section" aria-labelledby="recent-heading">
          <p className="eyebrow">BISNIS TERSEDIA</p>
          <h2 id="recent-heading">
            Peluang bisnis <em>untuk Anda.</em>
          </h2>
          <p>Informasi dan harga berasal dari pemilik bisnis.</p>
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
                <FavoriteButton id={listing.id} name={listing.business_name} />
                <CompareControl id={listing.id} name={listing.business_name} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="home-section home-guide" aria-labelledby="guide-heading">
        <h2 id="guide-heading">Mulai dari tujuan Anda</h2>
        <p>Langkah untuk menemukan bisnis yang tepat.</p>
        <ol>
          <li>
            <strong>Cari bisnis</strong>
            <p>Jelajahi kategori, lokasi, dan harga yang sesuai.</p>
          </li>
          <li>
            <strong>Hubungi pemilik</strong>
            <p>Pelajari detail bisnis dan hubungi pemilik secara langsung.</p>
          </li>
          <li>
            <strong>Lakukan pemeriksaan</strong>
            <p>Periksa informasi dan dokumen secara mandiri sebelum bertransaksi.</p>
          </li>
        </ol>
      </section>
      <section className="home-section home-advice" aria-labelledby="advice-heading">
        <h2 id="advice-heading">
          Keputusan yang lebih <em>terinformasi.</em>
        </h2>
        <p>
          Informasi bisnis berasal dari pemilik. Lakukan pemeriksaan independen sebelum
          bertransaksi.
        </p>
        <div>
          <article>
            <h3>Informasi dari pemilik</h3>
            <p>Tinjau harga dan rincian yang disampaikan pada setiap listing.</p>
          </article>
          <article>
            <h3>Hubungi langsung</h3>
            <p>Tanyakan hal yang belum jelas kepada pemilik bisnis.</p>
          </article>
          <article>
            <h3>Periksa secara mandiri</h3>
            <p>Gunakan bantuan profesional independen sesuai kebutuhan Anda.</p>
          </article>
        </div>
      </section>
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
