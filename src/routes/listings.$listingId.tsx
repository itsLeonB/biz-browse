import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  ArrowLeftIcon,
  MapPinIcon,
  MessageCircleIcon,
  InfoIcon,
  Building2Icon,
  BriefcaseBusinessIcon,
  UsersIcon,
  CalendarDaysIcon,
} from "lucide-react";
import { FavoriteButton } from "@/components/favorite-button";
import { CompareControl } from "@/components/comparison";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";

const getListing = createServerFn()
  .validator((id: string) => id)
  .handler(async ({ data }) => {
    if (!z.uuid().safeParse(data).success) return null;
    const { getPublicListing } = await import("../server/publication.server");
    return getPublicListing(data);
  });
export const Route = createFileRoute("/listings/$listingId")({
  loader: async ({ params }) => {
    const listing = await getListing({ data: params.listingId });
    if (!listing) throw notFound();
    return listing;
  },
  component: Listing,
});
function Listing() {
  const listing = Route.useLoaderData();
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [preparedMessage, setPreparedMessage] = useState<string | null>(null);
  const [contactError, setContactError] = useState<string | null>(null);
  const prepareMessage = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const data = new FormData(form);
    const name = String(data.get("name") ?? "").trim();
    const message = String(data.get("message") ?? "").trim();
    const budget = String(data.get("budget") ?? "").trim();
    const replyContact = String(data.get("replyContact") ?? "").trim();
    if (
      replyContact &&
      (replyContact.includes("@")
        ? !z.email().safeParse(replyContact).success
        : !/^\+?[0-9 ()-]{8,20}$/.test(replyContact))
    ) {
      setContactError("Masukkan email atau nomor telepon yang valid.");
      setPreparedMessage(null);
      form.querySelector<HTMLInputElement>("#buyer-reply-contact")?.focus();
      return;
    }
    setContactError(null);
    setPreparedMessage(
      [
        `Halo, saya ${name}. Saya tertarik dengan ${listing.business_name}.`,
        budget ? `Anggaran: ${budget}.` : "",
        replyContact ? `Kontak balasan: ${replyContact}.` : "",
        message,
      ]
        .filter(Boolean)
        .join("\n"),
    );
  };
  const { listingId } = Route.useParams();
  const money = (value: string) => `Rp ${new Intl.NumberFormat("id-ID").format(BigInt(value))}`;
  const metric = (label: string, value: string | null, detail: string) => (
    <div className="detail-metric">
      <span>{label}</span>
      <strong>{value === null ? "Belum diberikan" : money(value)}</strong>
      <small>{value === null ? "" : detail}</small>
    </div>
  );
  return (
    <main id="main-content" tabIndex={-1} className="detail-v5">
      <a className="detail-back" href="/explore">
        <ArrowLeftIcon className="size-4" aria-hidden="true" />
        Kembali ke penelusuran
      </a>
      <header className="detail-v5-heading">
        <div>
          <Badge variant="secondary">{listing.category}</Badge>
          <h1>{listing.business_name}</h1>
          <p className="detail-place">
            <MapPinIcon className="size-4" aria-hidden="true" />
            {listing.district || "Kecamatan belum diberikan"}, {listing.city}
          </p>
        </div>
      </header>
      <div className="detail-v5-gallery" aria-label="Galeri foto bisnis">
        {listing.photos.map((id, index) => (
          <img
            key={id}
            src={`/api/photos/${id}`}
            alt={`Foto ${index + 1}: ${listing.business_name}`}
            width="960"
            height="720"
            loading={index === 0 ? "eager" : "lazy"}
            fetchPriority={index === 0 ? "high" : "auto"}
          />
        ))}
      </div>
      <div className="detail-v5-columns">
        <div className="detail-v5-main">
          <section className="detail-v5-panel" aria-labelledby="facts-heading">
            <p className="detail-eyebrow">Ringkasan bisnis</p>
            <h2 id="facts-heading">Tentang usaha ini</h2>
            <div className="detail-facts">
              <p>
                <Building2Icon aria-hidden="true" />{" "}
                <span>
                  Model operasional<strong>{listing.operating_model || "Belum diberikan"}</strong>
                </span>
              </p>
              <p>
                <BriefcaseBusinessIcon aria-hidden="true" />{" "}
                <span>
                  Skala<strong>{listing.business_scale || "Belum diberikan"}</strong>
                </span>
              </p>
              <p>
                <CalendarDaysIcon aria-hidden="true" />{" "}
                <span>
                  Usia bisnis
                  <strong>
                    {listing.business_age_years === null
                      ? "Belum diberikan"
                      : `${listing.business_age_years} tahun`}
                  </strong>
                </span>
              </p>
              <p>
                <UsersIcon aria-hidden="true" />{" "}
                <span>
                  Jumlah staf
                  <strong>
                    {listing.staff_count === null ? "Belum diberikan" : listing.staff_count}
                  </strong>
                </span>
              </p>
              <p>
                <BriefcaseBusinessIcon aria-hidden="true" />{" "}
                <span>
                  Alasan penjualan<strong>{listing.sale_reason || "Belum diberikan"}</strong>
                </span>
              </p>
            </div>
            <p className="detail-description">{listing.description}</p>
          </section>
          <section className="detail-v5-panel" aria-labelledby="financial-heading">
            <p className="detail-eyebrow">Angka dari pemilik</p>
            <h2 id="financial-heading">Informasi keuangan</h2>
            <p className="detail-muted">Dilaporkan pemilik; belum diverifikasi oleh AlihUsaha.</p>
            <div className="detail-metrics">
              {metric(
                "Pendapatan",
                listing.monthly_revenue_amount,
                "Per bulan · dilaporkan pemilik",
              )}
              {metric(
                "Laba bersih",
                listing.monthly_net_profit_amount,
                "Per bulan · dilaporkan pemilik",
              )}
            </div>
            {(listing.revenue_amount !== null || listing.profit_amount !== null) && (
              <div className="legacy-financials">
                <h3>Angka keuangan lama</h3>
                <p>Periode dan arti berikut dipertahankan dari data listing sebelumnya.</p>
                {listing.revenue_amount !== null && (
                  <p>
                    Pendapatan: {money(listing.revenue_amount)} · {listing.revenue_period} ·{" "}
                    {listing.revenue_meaning}
                  </p>
                )}
                {listing.profit_amount !== null && (
                  <p>
                    Laba: {money(listing.profit_amount)} · {listing.profit_period} ·{" "}
                    {listing.profit_meaning}
                  </p>
                )}
              </div>
            )}
          </section>
          <section className="detail-v5-panel" aria-labelledby="price-inclusion-heading">
            <p className="detail-eyebrow">Rincian penawaran</p>
            <h2 id="price-inclusion-heading">Yang termasuk dalam harga</h2>
            <p>{listing.price_includes || "Belum diberikan"}</p>
            <h3>Yang tidak termasuk</h3>
            <p>{listing.price_excludes || "Belum diberikan"}</p>
          </section>
        </div>
        <aside className="detail-v5-aside" aria-labelledby="asking-price-heading">
          <section className="detail-v5-panel detail-contact-panel">
            <p className="detail-eyebrow">Harga yang diminta</p>
            <h2 id="asking-price-heading" className="detail-asking-price">
              {money(listing.asking_price)}
            </h2>
            <p className="detail-muted">Harga dari pemilik, bukan penilaian platform.</p>
            <FavoriteButton id={listingId} name={listing.business_name} />
            <CompareControl id={listingId} name={listing.business_name} />
            <section className="detail-enquiry" aria-labelledby="enquiry-heading">
              <h3 id="enquiry-heading">Tanyakan tentang bisnis ini</h3>
              <p>Nama dan pesan wajib. Anggaran dan kontak balasan boleh dikosongkan.</p>
              <form onSubmit={prepareMessage} onChange={() => setPreparedMessage(null)}>
                <label htmlFor="buyer-name">
                  Nama <span aria-hidden="true">*</span>
                </label>
                <input
                  id="buyer-name"
                  name="name"
                  autoComplete="name"
                  maxLength={100}
                  required
                  disabled={!ready}
                />
                <label htmlFor="buyer-budget">Anggaran (opsional)</label>
                <input id="buyer-budget" name="budget" maxLength={100} disabled={!ready} />
                <label htmlFor="buyer-reply-contact">Kontak balasan (opsional)</label>
                <input
                  id="buyer-reply-contact"
                  name="replyContact"
                  disabled={!ready}
                  autoComplete="email"
                  aria-describedby={contactError ? "reply-contact-error" : undefined}
                />
                {contactError && (
                  <p id="reply-contact-error" role="alert">
                    {contactError}
                  </p>
                )}
                <label htmlFor="buyer-message">
                  Pesan <span aria-hidden="true">*</span>
                </label>
                <textarea
                  id="buyer-message"
                  name="message"
                  rows={4}
                  maxLength={2000}
                  required
                  disabled={!ready}
                />
                <button className={buttonVariants({ size: "lg" })} type="submit" disabled={!ready}>
                  Siapkan pesan
                </button>
              </form>
              <p className="detail-muted">
                Rincian listing dan kontak penjual yang disetujui bersifat publik. Pesan hanya
                disiapkan di perangkat Anda; AlihUsaha tidak menyimpan atau mengirimkannya.
              </p>
              {preparedMessage && (
                <div className="detail-enquiry-actions" aria-live="polite">
                  <p>Pesan siap. Periksa lalu kirim melalui aplikasi Anda.</p>
                  <a
                    className={buttonVariants({ size: "lg" })}
                    href={`https://wa.me/${listing.whatsapp}?text=${encodeURIComponent(preparedMessage)}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <MessageCircleIcon data-icon="inline-start" aria-hidden="true" />
                    Buka WhatsApp
                  </a>
                  {listing.public_email && z.email().safeParse(listing.public_email).success && (
                    <a
                      className={buttonVariants({ variant: "outline", size: "lg" })}
                      href={`mailto:${listing.public_email}?subject=${encodeURIComponent(`Pertanyaan tentang ${listing.business_name}`)}&body=${encodeURIComponent(preparedMessage)}`}
                    >
                      Buka email
                    </a>
                  )}
                </div>
              )}
            </section>
            <Alert role="note">
              <InfoIcon aria-hidden="true" />
              <AlertTitle>Tentang informasi listing</AlertTitle>
              <AlertDescription>
                Listing yang disetujui admin siap ditampilkan. Persetujuan tidak memverifikasi klaim
                keuangan, menyertifikasi kepemilikan, atau menjamin penjualan. Detail listing dan
                kontak di atas bersifat publik.
              </AlertDescription>
            </Alert>
          </section>
        </aside>
      </div>
    </main>
  );
}
