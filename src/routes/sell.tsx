import { createFileRoute, redirect } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { uploadListingPhoto } from "@/lib/upload-listing-photo";

const requireSellerAccount = createServerFn().handler(async () => {
  const { isSignedIn } = await import("../server/auth.server");
  if (!(await isSignedIn())) throw redirect({ href: "/sign-in?redirect_url=%2Fsell" });
});
export const Route = createFileRoute("/sell")({
  beforeLoad: () => requireSellerAccount(),
  component: Sell,
});

type Draft = Record<string, string | boolean | null>;
type Data = {
  listings: Draft[];
  categories: { id: string; name: string }[];
  cities: { id: string; name: string }[];
};
const steps = ["Informasi bisnis", "Lokasi dan harga", "Kontak dan foto", "Pratinjau"];
const fields = [
  ["operating_model", "Model operasional"],
  ["business_scale", "Skala bisnis"],
  ["business_name", "Judul listing"],
  ["description", "Deskripsi bisnis"],
  ["category_id", "Industri"],
  ["city_id", "Kota"],
  ["district", "Kecamatan"],
  ["business_age_years", "Usia bisnis (tahun, opsional)"],
  ["staff_count", "Jumlah staf (opsional)"],
  ["asking_price", "Harga yang diminta (IDR)"],
  ["price_includes", "Aset yang termasuk dalam harga"],
  ["sale_reason", "Alasan penjualan (opsional)"],
  ["monthly_revenue_amount", "Pendapatan per bulan (IDR, opsional)"],
  ["monthly_net_profit_amount", "Laba bersih per bulan (IDR, opsional)"],
  ["whatsapp", "WhatsApp pemilik (kode negara dan angka saja)"],
  ["public_email", "Email publik (opsional)"],
] as const;
const blank = Object.fromEntries(fields.map(([name]) => [name, ""])) as Draft;
function makeBlankDraft(): Draft {
  return {
    ...blank,
    id: "",
    address: "",
    price_excludes: "",
    revenue_amount: "",
    revenue_period: "",
    revenue_meaning: "",
    profit_amount: "",
    profit_period: "",
    profit_meaning: "",
    public_email_approved: false,
  };
}
function restoreDraft(draft: Draft): Draft {
  return {
    ...draft,
    category_id: String(draft.category_id ?? ""),
    city_id: String(draft.city_id ?? ""),
    business_age_years: String(draft.business_age_years ?? ""),
    staff_count: String(draft.staff_count ?? ""),
  };
}
function Sell() {
  const [data, setData] = useState<Data | null>(null);
  const [draft, setDraft] = useState<Draft>(makeBlankDraft);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState("Memuat draf…");
  const [photos, setPhotos] = useState<{ id: string }[]>([]);
  const stepContent = useRef<HTMLFormElement>(null);
  const priorStep = useRef(step);
  const editVersion = useRef(0);
  const selectedId = useRef("");
  const photoVersion = useRef(0);
  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch("/api/drafts?scope=seller", { cache: "no-store" });
        if (response.status === 401 || response.status === 403) {
          setMessage("Masuk untuk menyimpan draf.");
          return;
        }
        if (!response.ok) throw new Error();
        const next = (await response.json()) as Data;
        setData(next);
        const selected = new URLSearchParams(location.search).get("listing");
        const saved = next.listings.find((item) => item.id === selected) ?? next.listings[0];
        if (saved) {
          selectedId.current = String(saved.id);
          setDraft(restoreDraft(saved));
          await loadPhotos(String(saved.id));
        }
        setMessage("");
      } catch {
        setMessage("Draf tidak dapat dimuat. Muat ulang halaman untuk mencoba lagi.");
      }
    })();
  }, []);
  useEffect(() => {
    if (priorStep.current === step) return;
    priorStep.current = step;
    stepContent.current?.querySelector<HTMLElement>("legend, h2")?.focus();
  }, [step]);
  async function loadPhotos(id: string) {
    const version = ++photoVersion.current;
    try {
      const response = await fetch(`/api/photos?listing=${encodeURIComponent(id)}`);
      if (!response.ok) throw new Error();
      const next = (await response.json()) as { id: string }[];
      if (version === photoVersion.current && selectedId.current === id) setPhotos(next);
    } catch (error) {
      if (version === photoVersion.current && selectedId.current === id) throw error;
    }
  }
  function value(name: string) {
    return String(draft[name] ?? "");
  }
  function cacheDraft(saved: Draft) {
    setData((current) => {
      if (!current) return current;
      const listings = [...current.listings];
      const index = listings.findIndex((item) => item.id === saved.id);
      if (index === -1) listings.push(saved);
      else listings[index] = { ...listings[index], ...saved };
      return { ...current, listings };
    });
  }
  async function refreshDrafts(success: string) {
    setMessage(success);
    try {
      const response = await fetch("/api/drafts?scope=seller", { cache: "no-store" });
      if (!response.ok) throw new Error();
      setData((await response.json()) as Data);
    } catch {
      setMessage(
        `${success} Daftar draf tidak dapat dimuat ulang. Muat ulang halaman untuk mencoba lagi.`,
      );
    }
  }
  async function save(event?: FormEvent) {
    event?.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("Menyimpan draf…");
    const id = value("id");
    const version = editVersion.current;
    try {
      const response = await fetch("/api/drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, id: value("id"), sellerOwned: true }),
      });
      if (response.status === 401 || response.status === 403) {
        setMessage("Sesi berakhir. Masuk kembali, lalu simpan ulang draf.");
        return;
      }
      if (!response.ok) throw new Error();
      const saved = (await response.json()) as { id: string };
      if (selectedId.current !== id) return;
      selectedId.current = saved.id;
      const changes = {
        id: saved.id,
        ...(draft.published === true || Number(draft.publication_version) > 0
          ? { review_status: "pending", review_reason: null }
          : {}),
      };
      cacheDraft({ ...draft, ...changes });
      setDraft((current) => ({ ...current, ...changes }));
      const changed = editVersion.current !== version;
      setDirty(changed);
      await refreshDrafts(
        changed
          ? "Draf tersimpan. Perubahan terbaru belum tersimpan."
          : "Draf tersimpan. Draf hanya dapat dilihat oleh Anda dan admin.",
      );
    } catch {
      setMessage("Draf tidak tersimpan. Perubahan tetap ada; coba simpan lagi.");
    } finally {
      setBusy(false);
    }
  }
  async function submit() {
    if (busy || !data) return;
    setBusy(true);
    setSubmitting(true);
    setMessage("Mengirim pengajuan untuk ditinjau…");
    const selected = value("id");
    const version = editVersion.current;
    try {
      const saved = await fetch("/api/drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, id: value("id"), sellerOwned: true }),
      });
      if (saved.status === 401 || saved.status === 403)
        throw new Error("Sesi berakhir. Masuk kembali, lalu simpan dan kirim ulang.");
      if (!saved.ok)
        throw new Error(
          saved.status === 409
            ? "Pengajuan ini sudah dikirim atau tidak dapat diedit. Muat ulang status."
            : "Draf tidak dapat disimpan. Perubahan tetap ada; coba lagi.",
        );
      const { id } = (await saved.json()) as { id: string };
      if (selectedId.current !== selected) return;
      selectedId.current = id;
      cacheDraft({ ...draft, id });
      setDraft((current) => ({ ...current, id }));
      if (editVersion.current !== version) {
        setMessage("Perubahan terbaru belum tersimpan. Simpan dan kirim lagi.");
        return;
      }
      const response = await fetch(`/api/drafts/${id}/submit`, { method: "POST" });
      if (response.status === 400)
        throw new Error(
          "Belum lengkap: isi semua rincian wajib dan tambahkan minimal satu foto bisnis asli.",
        );
      if (response.status === 401 || response.status === 403)
        throw new Error("Sesi berakhir. Masuk kembali, lalu kirim ulang pengajuan.");
      if (!response.ok)
        throw new Error(
          "Status pengajuan berubah. Muat ulang halaman untuk melihat status terbaru.",
        );
      if (selectedId.current !== id) return;
      const changes = { id, review_status: "pending", review_reason: null };
      cacheDraft(changes);
      setDraft((current) => ({ ...current, ...changes }));
      setDirty(editVersion.current !== version);
      await refreshDrafts("Pengajuan terkirim. Listing tetap pribadi sampai admin menyetujuinya.");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Pengajuan tidak terkirim. Perubahan tetap ada; coba lagi.",
      );
    } finally {
      setSubmitting(false);
      setBusy(false);
    }
  }
  async function unpublish() {
    if (busy || !value("id")) return;
    setBusy(true);
    setMessage("Menarik listing dari publik…");
    try {
      const response = await fetch(`/api/drafts/${value("id")}/unpublish`, { method: "POST" });
      if (response.status === 401 || response.status === 403)
        throw new Error("Sesi berakhir. Masuk kembali untuk mencoba lagi.");
      if (!response.ok)
        throw new Error("Listing sudah berubah. Muat ulang status sebelum mencoba lagi.");
      const changes = {
        id: value("id"),
        published: false,
        review_status: draft.review_status === "pending" ? "returned" : draft.review_status,
        review_reason:
          draft.review_status === "pending"
            ? "Listing ditarik dari publik. Revisi tetap tersimpan dan dapat diedit."
            : draft.review_reason,
      };
      cacheDraft(changes);
      setDraft((current) => ({ ...current, ...changes }));
      await refreshDrafts("Listing tidak lagi publik. Revisi tersimpan dan dapat diedit.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Listing tidak dapat ditarik. Coba lagi.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function upload(file?: File) {
    if (!file || !value("id")) {
      setMessage("Simpan draf sebelum mengunggah foto.");
      return;
    }
    setBusy(true);
    setMessage("Mengunggah foto…");
    try {
      await uploadListingPhoto(value("id"), file);
      await loadPhotos(value("id"));
      setMessage("Foto tersimpan.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Foto gagal diunggah. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const missing = fields.filter(
    ([name]) =>
      ![
        "business_age_years",
        "staff_count",
        "sale_reason",
        "monthly_revenue_amount",
        "monthly_net_profit_amount",
        "public_email",
      ].includes(name) && !value(name).trim(),
  );
  const loading = message === "Memuat draf…";
  const invalid = [
    ...(value("asking_price") && !/^\d{1,18}$/.test(value("asking_price"))
      ? ["Harga harus berupa angka IDR hingga 18 digit."]
      : []),
    ...(value("whatsapp") && !/^[1-9]\d{7,14}$/.test(value("whatsapp"))
      ? ["Nomor WhatsApp harus memakai kode negara dan 8–15 digit."]
      : []),
    ...(value("public_email") &&
    (value("public_email").length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value("public_email")))
      ? ["Alamat email belum valid."]
      : []),
    ...(value("business_age_years") && !/^\d{1,3}$/.test(value("business_age_years"))
      ? ["Usia usaha harus berupa angka 0–999."]
      : []),
    ...(value("staff_count") && !/^\d{1,6}$/.test(value("staff_count"))
      ? ["Jumlah staf harus berupa angka hingga enam digit."]
      : []),
    ...(["monthly_revenue_amount", "monthly_net_profit_amount"].some(
      (name) => value(name) && !/^\d{1,18}$/.test(value(name)),
    )
      ? ["Angka bulanan harus berupa bilangan IDR hingga 18 digit."]
      : []),
  ];
  return (
    <main id="main-content" tabIndex={-1} className="page-shell">
      <header className="admin-heading">
        <div>
          <p className="eyebrow">PENJUAL</p>
          <h1>Siapkan penawaran bisnis</h1>
          <p>
            Informasi listing dan kontak yang disetujui akan tampil untuk umum setelah ditinjau
            admin.
          </p>
        </div>
      </header>
      {draft.review_status === "pending" && (
        <p className="status-line" role="status">
          {draft.published
            ? "Revisi menunggu tinjauan. Versi yang disetujui tetap publik."
            : "Pengajuan menunggu tinjauan. Listing belum publik."}
        </p>
      )}
      {draft.review_status === "returned" && draft.review_reason && (
        <p className="status-line" role="status">
          {draft.published ? "Listing tetap publik. " : ""}Alasan status:{" "}
          {String(draft.review_reason)}
        </p>
      )}
      {data && (
        <label className="block max-w-full">
          Draf tersimpan
          <select
            className="w-full"
            aria-label="Pilih draf tersimpan"
            disabled={busy}
            value={value("id")}
            onChange={(event) => {
              if (dirty && !window.confirm("Buang perubahan yang belum tersimpan?")) return;
              const saved = data.listings.find((item) => item.id === event.target.value);
              selectedId.current = saved ? String(saved.id) : "";
              ++photoVersion.current;
              setDraft(saved ? restoreDraft(saved) : makeBlankDraft());
              setPhotos([]);
              if (saved)
                void loadPhotos(String(saved.id)).catch(() =>
                  setMessage("Foto draf tidak dapat dimuat. Coba lagi."),
                );
              setDirty(false);
            }}
          >
            <option value="">Draf baru</option>
            {value("id") && !data.listings.some((item) => item.id === value("id")) && (
              <option value={value("id")}>{value("business_name") || "Draf tersimpan"}</option>
            )}
            {data.listings.map((item) => (
              <option key={String(item.id)} value={String(item.id)}>
                {String(item.business_name || "Draf tanpa judul")} —{" "}
                {item.review_status === "pending"
                  ? "Menunggu tinjauan"
                  : item.review_status === "returned"
                    ? "Dikembalikan"
                    : item.published
                      ? "Publik"
                      : "Draf pribadi"}
              </option>
            ))}
          </select>
        </label>
      )}
      <nav aria-label="Langkah formulir">
        <ol className="seller-wizard-steps">
          {steps.map((title, index) => (
            <li key={title} aria-current={step === index ? "step" : undefined}>
              <button type="button" onClick={() => setStep(index)}>
                {index + 1}. {title}
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <form
        ref={stepContent}
        onSubmit={save}
        onInput={() => {
          editVersion.current++;
          setDirty(true);
        }}
        className="editor mt-6"
      >
        {step === 0 && (
          <fieldset
            disabled={
              loading ||
              submitting ||
              (draft.review_status === "pending" && draft.published !== true)
            }
          >
            <legend tabIndex={-1}>Informasi akuisisi</legend>
            {fields.slice(0, 5).map(([name, label]) => (
              <label key={name} className="field-label">
                {label}
                {name === "description" ? (
                  <Textarea
                    name={name}
                    value={value(name)}
                    maxLength={10000}
                    onChange={(e) => setDraft({ ...draft, [name]: e.target.value })}
                  />
                ) : name === "category_id" ? (
                  <select
                    name={name}
                    value={value(name)}
                    onChange={(e) => setDraft({ ...draft, [name]: e.target.value })}
                  >
                    <option value="">Pilih industri</option>
                    {data?.categories.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    name={name}
                    value={value(name)}
                    onChange={(e) => setDraft({ ...draft, [name]: e.target.value })}
                  />
                )}
              </label>
            ))}
          </fieldset>
        )}
        {step === 1 && (
          <fieldset
            disabled={
              loading ||
              submitting ||
              (draft.review_status === "pending" && draft.published !== true)
            }
          >
            <legend tabIndex={-1}>Lokasi, harga, dan rincian</legend>
            {fields.slice(5, 14).map(([name, label]) => (
              <label key={name} className="field-label">
                {label}
                {name === "city_id" ? (
                  <select
                    name={name}
                    value={value(name)}
                    onChange={(e) => setDraft({ ...draft, [name]: e.target.value })}
                  >
                    <option value="">Pilih kota</option>
                    {data?.cities.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                ) : name === "price_includes" || name === "sale_reason" ? (
                  <Textarea
                    name={name}
                    value={value(name)}
                    onChange={(e) => setDraft({ ...draft, [name]: e.target.value })}
                  />
                ) : (
                  <Input
                    name={name}
                    inputMode="numeric"
                    value={value(name)}
                    onChange={(e) => setDraft({ ...draft, [name]: e.target.value })}
                  />
                )}
              </label>
            ))}
            <p>
              Angka keuangan bulanan bersifat opsional dan dilaporkan pemilik; angka ini belum
              diverifikasi. Data keuangan lama tetap menyimpan periode dan arti aslinya.
            </p>
          </fieldset>
        )}
        {step === 2 && (
          <fieldset
            disabled={
              loading ||
              submitting ||
              (draft.review_status === "pending" && draft.published !== true)
            }
          >
            <legend tabIndex={-1}>Kontak dan foto</legend>
            {fields.slice(14).map(([name, label]) => (
              <label key={name} className="field-label">
                {label}
                <Input
                  name={name}
                  type={name === "public_email" ? "email" : "tel"}
                  value={value(name)}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      [name]: e.target.value,
                      ...(name === "public_email"
                        ? { public_email_approved: Boolean(e.target.value) }
                        : {}),
                    })
                  }
                />
              </label>
            ))}
            <p>
              Nomor WhatsApp dan email yang Anda setujui akan terlihat publik setelah listing
              disetujui. Draf tidak bersifat rahasia setelah diterbitkan.
            </p>
            <label className="field-label">
              Foto bisnis (JPEG, PNG, WebP; maks. 5 MB)
              <Input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={busy || !value("id")}
                onChange={(e) => void upload(e.currentTarget.files?.[0])}
              />
            </label>
            <ul>
              {photos.map((photo) => (
                <li key={photo.id}>
                  <img src={`/api/photos/${photo.id}`} alt="Foto bisnis" width="160" />
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={async () => {
                      const id = value("id");
                      setBusy(true);
                      try {
                        const response = await fetch(`/api/photos/${photo.id}`, {
                          method: "DELETE",
                        });
                        if (!response.ok) throw new Error();
                        ++photoVersion.current;
                        setPhotos((current) => current.filter((item) => item.id !== photo.id));
                        try {
                          await loadPhotos(id);
                          setMessage("Foto dihapus.");
                        } catch {
                          setMessage("Foto dihapus, tetapi daftar foto tidak dapat dimuat ulang.");
                        }
                      } catch {
                        setMessage("Foto tidak dapat dihapus. Coba lagi.");
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    Hapus foto
                  </Button>
                </li>
              ))}
            </ul>
            <p role="status">{photos.length} foto tersimpan.</p>
          </fieldset>
        )}
        {step === 3 && (
          <section>
            <h2 tabIndex={-1}>Pratinjau dan kesiapan</h2>
            <h3>{value("business_name") || "Judul belum diisi"}</h3>
            <p>
              {value("district")}
              {value("district") && ", "}
              {data?.cities.find((city) => city.id === value("city_id"))?.name ||
                "Kota belum dipilih"}
            </p>
            <p>
              Harga yang diminta:{" "}
              {value("asking_price")
                ? /^\d{1,18}$/.test(value("asking_price"))
                  ? `Rp ${new Intl.NumberFormat("id-ID").format(BigInt(value("asking_price")))}`
                  : "Harga tidak valid"
                : "Belum diisi"}
            </p>
            <p>{value("description") || "Deskripsi belum diisi"}</p>
            <dl>
              <dt>Model operasional</dt>
              <dd>{value("operating_model") || "Belum diberikan"}</dd>
              <dt>Skala bisnis</dt>
              <dd>{value("business_scale") || "Belum diberikan"}</dd>
              <dt>Industri</dt>
              <dd>
                {data?.categories.find((category) => category.id === value("category_id"))?.name ||
                  "Belum dipilih"}
              </dd>
              <dt>Usia bisnis</dt>
              <dd>
                {value("business_age_years")
                  ? `${value("business_age_years")} tahun`
                  : "Belum diberikan"}
              </dd>
              <dt>Jumlah staf</dt>
              <dd>{value("staff_count") || "Belum diberikan"}</dd>
              <dt>Aset yang termasuk</dt>
              <dd>{value("price_includes") || "Belum diberikan"}</dd>
              <dt>Alasan penjualan</dt>
              <dd>{value("sale_reason") || "Belum diberikan"}</dd>
              <dt>WhatsApp pemilik</dt>
              <dd>{value("whatsapp") || "Belum diberikan"}</dd>
              {value("public_email") && (
                <>
                  <dt>Email publik</dt>
                  <dd>{value("public_email")}</dd>
                </>
              )}
            </dl>
            <p>
              Pendapatan per bulan:{" "}
              {value("monthly_revenue_amount")
                ? `Rp ${value("monthly_revenue_amount")}`
                : "Tidak diberikan"}
            </p>
            <ul className="admin-photos">
              {photos.map((photo, index) => (
                <li key={photo.id}>
                  <img
                    src={`/api/photos/${photo.id}`}
                    alt={`Pratinjau foto bisnis ${index + 1}`}
                    width="400"
                    height="300"
                  />
                </li>
              ))}
            </ul>
            <p>
              Laba bersih per bulan:{" "}
              {value("monthly_net_profit_amount")
                ? `Rp ${value("monthly_net_profit_amount")}`
                : "Tidak diberikan"}
            </p>
            {(value("revenue_amount") || value("profit_amount")) && (
              <section aria-labelledby="legacy-finance-title">
                <h3 id="legacy-finance-title">Data keuangan lama</h3>
                <p>Data ini tetap memakai periode dan arti yang tersimpan.</p>
                {value("revenue_amount") && (
                  <p>
                    Pendapatan: Rp {value("revenue_amount")} · {value("revenue_period")} ·{" "}
                    {value("revenue_meaning")}
                  </p>
                )}
                {value("profit_amount") && (
                  <p>
                    Laba: Rp {value("profit_amount")} · {value("profit_period")} ·{" "}
                    {value("profit_meaning")}
                  </p>
                )}
              </section>
            )}
            <p role="status">
              {missing.length || invalid.length || !photos.length
                ? `Belum siap ditinjau: ${missing.length ? `${missing.length} informasi wajib belum diisi` : invalid.length ? invalid.join(" ") : "tambahkan foto bisnis"}.`
                : draft.published
                  ? "Revisi siap ditinjau setelah disimpan."
                  : "Siap dikirim untuk ditinjau admin."}
            </p>
            <p>
              Persetujuan admin menilai kesiapan untuk tampil; bukan verifikasi identitas,
              kepemilikan, atau angka keuangan.
            </p>
          </section>
        )}
        <div className="flex flex-wrap gap-3 mt-6">
          <Button
            type="button"
            variant="outline"
            disabled={step === 0 || busy}
            onClick={() => setStep(step - 1)}
          >
            Kembali
          </Button>
          {step < steps.length - 1 && (
            <Button type="button" disabled={busy || loading} onClick={() => setStep(step + 1)}>
              Lanjut
            </Button>
          )}
          <Button
            type="submit"
            disabled={
              busy || loading || (draft.review_status === "pending" && draft.published !== true)
            }
          >
            {busy ? "Menyimpan…" : "Simpan draf"}
          </Button>
          {step === 3 &&
            draft.published !== true &&
            Number(draft.publication_version ?? 0) === 0 &&
            [undefined, "draft", "returned"].includes(
              draft.review_status as string | undefined,
            ) && (
              <Button type="button" disabled={busy} onClick={() => void submit()}>
                {busy ? "Mengirim…" : "Kirim untuk ditinjau"}
              </Button>
            )}
        </div>
      </form>
      {draft.published === true && (
        <Button type="button" variant="outline" disabled={busy} onClick={() => void unpublish()}>
          {busy ? "Memproses…" : "Tarik listing dari publik"}
        </Button>
      )}
      <p role="status">{message}</p>
    </main>
  );
}
