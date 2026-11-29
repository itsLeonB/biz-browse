import { createFileRoute, redirect } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { UserButton } from "@clerk/tanstack-react-start";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { PlusIcon, SaveIcon, UploadIcon, Trash2Icon, InfoIcon } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldSet,
  FieldLegend,
  FieldDescription,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { uploadListingPhoto } from "@/lib/upload-listing-photo";

const requireAdmin = createServerFn().handler(async () => {
  const { isAdmin } = await import("../server/auth.server");
  if (!(await isAdmin())) throw redirect({ href: "/sign-in?redirect_url=%2Fadmin" });
});
export const Route = createFileRoute("/admin")({
  beforeLoad: () => requireAdmin(),
  component: Admin,
});

type Draft = Record<string, string | boolean | null | Record<string, unknown>>;
type Data = {
  listings: Draft[];
  categories: { id: string; name: string }[];
  cities: { id: string; name: string }[];
};
const fields = [
  ["operating_model", "Model operasional"],
  ["business_scale", "Skala bisnis"],
  ["business_name", "Judul listing / nama bisnis"],
  ["description", "Deskripsi"],
  ["sale_reason", "Alasan penjualan"],
  ["price_includes", "Aset yang termasuk dalam harga"],
  ["price_excludes", "Yang tidak termasuk dalam harga"],
  ["asking_price", "Harga yang diminta (IDR)"],
  ["whatsapp", "Nomor WhatsApp yang disetujui (kode negara dan angka saja, contoh 628123456789)"],
  ["district", "Kecamatan"],
  ["address", "Alamat jalan lama (opsional)"],
  ["business_age_years", "Usia bisnis (tahun)"],
  ["staff_count", "Jumlah staf"],
  ["public_email", "Email publik (opsional)"],
  ["monthly_revenue_amount", "Pendapatan per bulan (IDR, opsional)"],
  ["monthly_net_profit_amount", "Laba bersih per bulan (IDR, opsional)"],
  ["revenue_amount", "Angka pendapatan lama (periode/arti tersimpan)"],
  ["revenue_period", "Periode pendapatan"],
  ["revenue_meaning", "Arti pendapatan"],
  ["profit_amount", "Laba (IDR, opsional)"],
  ["profit_period", "Periode laba"],
  ["profit_meaning", "Arti laba"],
];
function Photos({
  listingId,
  readOnly = false,
  revisionPending = false,
}: {
  listingId: string;
  readOnly?: boolean;
  revisionPending?: boolean;
}) {
  const [photos, setPhotos] = useState<{ id: string }[]>([]);
  const [publicPhotos, setPublicPhotos] = useState<{ id: string }[]>([]);
  const [message, setMessage] = useState("");
  const [uploading, setUploading] = useState(false);
  const uploadInProgress = useRef(false);
  const loadVersion = useRef(0);
  async function load() {
    const version = ++loadVersion.current;
    const response = await fetch(`/api/photos?listing=${encodeURIComponent(listingId)}`);
    if (!response.ok) throw new Error();
    const next = (await response.json()) as { id: string }[];
    if (version === loadVersion.current) setPhotos(next);
    if (revisionPending) {
      const approved = await fetch(
        `/api/photos?listing=${encodeURIComponent(listingId)}&version=public`,
      );
      if (!approved.ok) throw new Error();
      if (version === loadVersion.current)
        setPublicPhotos((await approved.json()) as { id: string }[]);
    }
  }
  useEffect(() => {
    load().catch(() => setMessage("Foto tidak dapat dimuat."));
  }, [listingId, revisionPending]);
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (uploadInProgress.current) return;
    const form = event.currentTarget;
    const file = new FormData(form).get("photo");
    if (!(file instanceof File) || !file.size) return;
    uploadInProgress.current = true;
    setUploading(true);
    setMessage("Mengunggah foto…");
    try {
      await uploadListingPhoto(listingId, file);
      form.reset();
      try {
        await load();
        setMessage("Foto tersimpan.");
      } catch {
        setMessage("Foto tersimpan, tetapi daftar foto tidak dapat dimuat ulang.");
      }
    } catch {
      setMessage("Foto tidak dapat diunggah. Gunakan JPEG, PNG, atau WebP hingga 5 MB.");
    } finally {
      uploadInProgress.current = false;
      setUploading(false);
    }
  }
  async function remove(id: string) {
    if (!window.confirm("Hapus foto ini? Foto yang dihapus tidak dapat dikembalikan.")) return;
    try {
      const response = await fetch(`/api/photos/${id}`, { method: "DELETE" });
      if (response.status === 409) {
        const error = (await response.json().catch(() => null)) as { code?: string } | null;
        if (error?.code === "LAST_PUBLISHED_PHOTO") {
          setMessage(
            "Foto terakhir listing publik tidak dapat dihapus. Tarik listing atau tambahkan foto lain terlebih dahulu.",
          );
          return;
        }
      }
      if (!response.ok && response.status !== 404) throw new Error();
      ++loadVersion.current;
      setPhotos((current) => current.filter((photo) => photo.id !== id));
      setMessage("Foto dihapus.");
      load().catch(() => setMessage("Foto dihapus, tetapi daftar foto tidak dapat dimuat ulang."));
    } catch {
      setMessage("Foto tidak dapat dihapus.");
    }
  }
  return (
    <section aria-labelledby="photos-heading">
      <h2 id="photos-heading">
        {revisionPending ? "Foto revisi yang diajukan" : "Foto yang disetujui pemilik"}
      </h2>
      {revisionPending && (
        <div>
          <h3>Foto versi publik saat ini</h3>
          <ul className="admin-photos">
            {publicPhotos.map((photo, index) => (
              <li key={photo.id}>
                <img
                  src={`/api/photos/${photo.id}`}
                  alt={`Foto publik ${index + 1}`}
                  width="400"
                  height="300"
                  loading="lazy"
                />
              </li>
            ))}
          </ul>
          <h3>Foto revisi yang menunggu tinjauan</h3>
        </div>
      )}
      <ul className="admin-photos">
        {photos.map((photo, index) => (
          <li key={photo.id}>
            <img
              src={`/api/photos/${photo.id}`}
              alt={`Foto bisnis ${index + 1}`}
              width="400"
              height="300"
              loading="lazy"
            />
            {!readOnly && (
              <Button
                variant="outline"
                type="button"
                aria-label={`Hapus foto ${index + 1}`}
                onClick={() => remove(photo.id)}
              >
                <Trash2Icon aria-hidden="true" data-icon="inline-start" />
                Hapus foto
              </Button>
            )}
          </li>
        ))}
      </ul>
      {!readOnly && (
        <form onSubmit={upload} aria-labelledby="photos-heading">
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="photo">Pilih foto JPEG, PNG, atau WebP (maks. 5 MB)</FieldLabel>
              <Input
                id="photo"
                name="photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                required
              />
              <FieldDescription>
                Gunakan foto yang pemilik izinkan untuk ditampilkan kepada publik.
              </FieldDescription>
            </Field>
            <Button className="self-start" type="submit" disabled={uploading}>
              {uploading ? (
                <Spinner aria-hidden="true" data-icon="inline-start" />
              ) : (
                <UploadIcon aria-hidden="true" data-icon="inline-start" />
              )}
              Unggah foto
            </Button>
          </FieldGroup>
        </form>
      )}
      {readOnly && (
        <p className="muted-copy">Foto tidak dapat diubah selama pengajuan menunggu tinjauan.</p>
      )}
      <p className="status-line mt-3" role="status">
        {message}
      </p>
    </section>
  );
}

function Admin() {
  const [data, setData] = useState<Data | null>(null);
  const [draft, setDraft] = useState<Draft>({ id: "" });
  const [status, setStatus] = useState("");
  const [reviewReason, setReviewReason] = useState("");
  const [formVersion, setFormVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [dirty, setDirty] = useState(false);
  const editVersion = useRef(0);
  async function load() {
    const response = await fetch("/api/drafts");
    if (!response.ok) throw new Error("Tidak dapat memuat draf.");
    const next = (await response.json()) as Data;
    setData(next);
    setRefreshFailed(false);
    setDraft((current) => {
      const listing = next.listings.find((item) => item.id === current.id);
      return listing
        ? {
            ...current,
            published: listing.published,
            review_status: listing.review_status,
            review_reason: listing.review_reason,
          }
        : current;
    });
    return next;
  }
  async function refresh(success: string | ((next?: Data) => string)) {
    const message = (next?: Data) => (typeof success === "function" ? success(next) : success);
    try {
      const next = await load();
      setStatus(message(next));
    } catch {
      setData((current) => current && { ...current, listings: [] });
      setRefreshFailed(true);
      setStatus(
        `${message()} Daftar tidak dapat dimuat ulang. Muat ulang halaman untuk melihat daftar.`,
      );
    }
  }
  useEffect(() => {
    load().catch(() =>
      setStatus("Tidak dapat memuat draf. Muat ulang halaman untuk mencoba lagi."),
    );
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !data) return;
    setBusy(true);
    setStatus("Menyimpan…");
    const form = new FormData(event.currentTarget);
    const version = editVersion.current;
    try {
      const response = await fetch("/api/drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(form)),
      });
      if (!response.ok) throw new Error();
      const saved = (await response.json()) as { id: string };
      setDraft((current) => ({ ...current, id: saved.id }));
      await refresh(() => {
        const changed = editVersion.current !== version;
        setDirty(changed);
        return changed
          ? "Listing tersimpan. Perubahan terbaru belum tersimpan."
          : "Listing tersimpan.";
      });
    } catch {
      setStatus("Draf tidak tersimpan. Periksa data dan coba lagi.");
    } finally {
      setBusy(false);
    }
  }
  async function publish() {
    if (busy) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/drafts/${draft.id}/publish`, { method: "POST" });
      if (!response.ok) throw new Error();
      setDraft((current) => ({ ...current, published: true }));
      await refresh("Listing diterbitkan.");
    } catch {
      setStatus(
        "Tidak dapat menerbitkan. Lengkapi nama, kategori, kota, deskripsi, isi dan pengecualian harga, harga, nomor WhatsApp, dan foto. Isi periode dan arti untuk setiap angka keuangan.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function review(action: "approve" | "return") {
    if (busy || !draft.id) return;
    setBusy(true);
    setStatus(action === "approve" ? "Menyetujui pengajuan…" : "Mengembalikan pengajuan…");
    try {
      const response = await fetch(`/api/drafts/${draft.id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          reason: reviewReason,
          submissionToken: draft.submission_token,
        }),
      });
      if (!response.ok) throw new Error();
      setReviewReason("");
      await refresh((next) => {
        if (action === "return") return "Listing dikembalikan kepada penjual.";
        const reviewed = next?.listings.find((item) => item.id === draft.id);
        if (reviewed?.published === true) return "Listing disetujui dan kini publik.";
        const approved =
          Number(draft.publication_version) > 0 ? "Revisi disetujui." : "Pengajuan disetujui.";
        return reviewed?.published === false ? `${approved} Listing tetap pribadi.` : approved;
      });
    } catch {
      setStatus("Perubahan tinjauan tidak tersimpan. Muat ulang status lalu coba lagi.");
    } finally {
      setBusy(false);
    }
  }
  async function unpublish() {
    if (busy) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/drafts/${draft.id}/unpublish`, { method: "POST" });
      if (!response.ok) throw new Error();
      setDraft((current) => ({ ...current, published: false }));
      await refresh("Listing tidak lagi publik.");
    } catch {
      setStatus("Listing tidak dapat ditarik.");
    } finally {
      setBusy(false);
    }
  }
  const staleSubmission =
    draft.review_status === "pending" &&
    data?.listings.find((item) => item.id === draft.id)?.submission_token !==
      draft.submission_token;
  const publicContent =
    typeof draft.public_content === "object" && draft.public_content !== null
      ? draft.public_content
      : undefined;
  return (
    <main id="main-content" tabIndex={-1} className="page-shell">
      <header className="admin-heading">
        <div className="flex flex-col gap-2">
          <h1>Listing bisnis</h1>
          <p className="muted-copy">Kelola draf dan listing publik.</p>
        </div>
        <UserButton />
      </header>
      <Alert role="note">
        <InfoIcon aria-hidden="true" />
        <AlertTitle>Periksa sebelum menerbitkan</AlertTitle>
        <AlertDescription>
          Draf bersifat pribadi. Nama bisnis yang diterbitkan bersifat publik. Simpan perubahan
          sebelum menerbitkan.
        </AlertDescription>
      </Alert>
      <p className="status-line mt-3" role="status">
        {status}
        {staleSubmission &&
          " Pengajuan berubah. Pilih kembali listing untuk meninjau pengajuan terbaru."}
      </p>
      <div className="admin-layout">
        <aside aria-labelledby="drafts-heading">
          <div className="flex flex-col gap-4">
            <h2 id="drafts-heading">Daftar listing</h2>
            <Button
              variant="outline"
              type="button"
              disabled={busy}
              onClick={() => {
                if (dirty && !window.confirm("Buang perubahan yang belum tersimpan?")) return;
                setDraft({ id: "" });
                setReviewReason("");
                setDirty(false);
                setFormVersion((n) => n + 1);
              }}
            >
              <PlusIcon aria-hidden="true" data-icon="inline-start" />
              Draf baru
            </Button>
          </div>
          {!data ? (
            <div className="flex flex-col gap-3 mt-4" role="status">
              <span className="sr-only">Memuat daftar listing…</span>
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : data.listings.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>
                  {refreshFailed ? "Daftar tidak dapat dimuat" : "Belum ada listing"}
                </EmptyTitle>
                <EmptyDescription>
                  {refreshFailed
                    ? "Muat ulang halaman untuk mencoba lagi."
                    : "Pilih Draf baru untuk menambahkan bisnis."}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="draft-list">
              {data.listings.map((item) => (
                <li key={String(item.id)}>
                  <button
                    type="button"
                    disabled={busy}
                    aria-pressed={draft.id === item.id}
                    onClick={() => {
                      if (dirty && !window.confirm("Buang perubahan yang belum tersimpan?")) return;
                      setDraft(item);
                      setReviewReason("");
                      setDirty(false);
                      setFormVersion((n) => n + 1);
                    }}
                  >
                    <span className="line-clamp-2">
                      {String(item.business_name || "Draf tanpa nama")}{" "}
                      <span className="sr-only">{item.published ? "(publik)" : "(pribadi)"}</span>
                    </span>
                    <Badge aria-hidden="true" variant={item.published ? "default" : "outline"}>
                      {item.review_status === "pending"
                        ? "Menunggu tinjauan"
                        : item.review_status === "returned"
                          ? "Dikembalikan"
                          : item.published
                            ? "Publik"
                            : "Draf pribadi"}
                    </Badge>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
        <div className="editor">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2>{draft.id ? "Edit listing" : "Draf baru"}</h2>
            <Badge variant="outline">
              {dirty
                ? "Perubahan belum tersimpan"
                : draft.review_status === "pending"
                  ? "Menunggu tinjauan"
                  : draft.review_status === "returned"
                    ? "Dikembalikan"
                    : draft.published
                      ? "Publik"
                      : "Draf pribadi"}
            </Badge>
          </div>
          {draft.review_status === "pending" && publicContent && (
            <section className="editor-section" aria-labelledby="approved-version-heading">
              <h2 id="approved-version-heading">Versi publik saat ini</h2>
              <dl>
                <dt>Judul</dt>
                <dd>{String(publicContent.business_name ?? "")}</dd>
                <dt>Harga</dt>
                <dd>Rp {String(publicContent.asking_price ?? "")}</dd>
                <dt>WhatsApp</dt>
                <dd>{String(publicContent.whatsapp ?? "")}</dd>
                <dt>Email publik</dt>
                <dd>
                  {publicContent.public_email_approved
                    ? String(publicContent.public_email ?? "")
                    : "Tidak ada"}
                </dd>
                <dt>Aset termasuk</dt>
                <dd>{String(publicContent.price_includes ?? "")}</dd>
                <dt>Tidak termasuk</dt>
                <dd>{String(publicContent.price_excludes ?? "")}</dd>
                <dt>Pendapatan lama</dt>
                <dd>
                  {publicContent.revenue_amount == null
                    ? "Tidak diberikan"
                    : `Rp ${String(publicContent.revenue_amount)} · ${String(publicContent.revenue_period)} · ${String(publicContent.revenue_meaning)}`}
                </dd>
                <dt>Laba lama</dt>
                <dd>
                  {publicContent.profit_amount == null
                    ? "Tidak diberikan"
                    : `Rp ${String(publicContent.profit_amount)} · ${String(publicContent.profit_period)} · ${String(publicContent.profit_meaning)}`}
                </dd>
                <dt>Deskripsi</dt>
                <dd>{String(publicContent.description ?? "")}</dd>
              </dl>
              <p>
                Form di bawah menampilkan revisi yang diajukan. Bandingkan dengan versi publik
                sebelum memilih tindakan.
              </p>
            </section>
          )}
          {draft.review_status === "pending" && (
            <Alert role="note">
              <InfoIcon aria-hidden="true" />
              <AlertTitle>Pengajuan penjual menunggu tinjauan</AlertTitle>
              <AlertDescription>
                Periksa semua rincian dan foto. Persetujuan berarti siap ditampilkan, bukan
                verifikasi kepemilikan atau angka keuangan.
              </AlertDescription>
            </Alert>
          )}
          <form
            onSubmit={save}
            onInput={() => {
              editVersion.current++;
              setDirty(true);
            }}
            key={formVersion}
            autoComplete="off"
          >
            <input type="hidden" name="id" value={String(draft.id || "")} />
            <FieldGroup>
              {[
                { title: "Informasi akuisisi", items: fields.slice(0, 5) },
                { title: "Harga, lokasi, dan kontak", items: fields.slice(5, 14) },
                { title: "Angka keuangan (opsional)", items: fields.slice(14) },
              ].map((section) => (
                <FieldSet
                  className="editor-section"
                  key={section.title}
                  disabled={draft.review_status === "pending"}
                >
                  <FieldLegend>{section.title}</FieldLegend>
                  {section.title === "Angka keuangan (opsional)" && (
                    <FieldDescription>
                      Angka per bulan adalah angka baru yang dilaporkan pemilik. Data keuangan lama
                      tetap disimpan dengan periode dan arti aslinya. Angka ini belum diverifikasi.
                    </FieldDescription>
                  )}
                  <FieldGroup className="editor-fields">
                    {section.items.map(([name, label]) => (
                      <Field
                        key={name}
                        className={cn(
                          (name === "description" || name === "whatsapp") && "md:col-span-2",
                        )}
                      >
                        <FieldLabel htmlFor={name}>{label}</FieldLabel>
                        {name === "description" ||
                        name === "sale_reason" ||
                        name.startsWith("price_") ||
                        name.endsWith("_meaning") ? (
                          <Textarea
                            id={name}
                            name={name}
                            defaultValue={String(draft[name] || "")}
                            maxLength={10000}
                          />
                        ) : (
                          <Input
                            id={name}
                            name={name}
                            type={
                              name === "whatsapp"
                                ? "tel"
                                : name === "public_email"
                                  ? "email"
                                  : "text"
                            }
                            defaultValue={String(draft[name] || "")}
                            inputMode={
                              name.endsWith("_amount") || name === "asking_price"
                                ? "numeric"
                                : undefined
                            }
                            maxLength={10000}
                          />
                        )}
                      </Field>
                    ))}
                  </FieldGroup>
                </FieldSet>
              ))}
              <FieldSet className="editor-section" disabled={draft.review_status === "pending"}>
                <FieldLegend>Kategori dan lokasi</FieldLegend>
                <FieldGroup className="editor-fields">
                  {(["category", "city"] as const).map((type) => (
                    <Field key={type}>
                      <FieldLabel htmlFor={type}>
                        {type === "category" ? "Kategori" : "Kota/kabupaten"}
                      </FieldLabel>
                      <NativeSelect
                        id={type}
                        name={type + "_id"}
                        defaultValue={String(draft[type + "_id"] || "")}
                      >
                        <NativeSelectOption value="">Pilih</NativeSelectOption>
                        {data?.[type === "category" ? "categories" : "cities"].map((option) => (
                          <NativeSelectOption key={option.id} value={option.id}>
                            {option.name}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </Field>
                  ))}
                  <Field className="md:col-span-2">
                    <label
                      className="flex items-center gap-2 text-sm"
                      htmlFor="public_email_approved"
                    >
                      <input
                        id="public_email_approved"
                        name="public_email_approved"
                        type="checkbox"
                        defaultChecked={draft.public_email_approved === true}
                      />
                      Saya menyetujui penayangan email ini kepada publik
                    </label>
                  </Field>
                </FieldGroup>
              </FieldSet>
              <div className="editor-actions">
                <Button type="submit" disabled={busy || !data || draft.review_status === "pending"}>
                  {busy ? (
                    <Spinner aria-hidden="true" data-icon="inline-start" />
                  ) : (
                    <SaveIcon aria-hidden="true" data-icon="inline-start" />
                  )}
                  Simpan draf
                </Button>
                {dirty && <p className="muted-copy">Simpan sebelum menerbitkan.</p>}
              </div>
            </FieldGroup>
          </form>
          {typeof draft.id === "string" && draft.id && (
            <Photos
              key={`${draft.id}:${formVersion}`}
              listingId={draft.id}
              readOnly={draft.review_status === "pending"}
              revisionPending={draft.published === true && draft.review_status === "pending"}
            />
          )}
          {draft.id && draft.review_status === "pending" && (
            <section
              className="editor-section flex flex-col gap-4"
              aria-labelledby="review-heading"
            >
              <h2 id="review-heading">Tinjauan pengajuan</h2>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="return-reason">
                    Alasan pengembalian kepada penjual
                  </FieldLabel>
                  <Textarea
                    id="return-reason"
                    value={reviewReason}
                    maxLength={2000}
                    onChange={(event) => setReviewReason(event.target.value)}
                  />
                </Field>
                <div className="editor-actions">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={
                      busy ||
                      refreshFailed ||
                      staleSubmission ||
                      !draft.submission_token ||
                      !reviewReason.trim()
                    }
                    onClick={() => void review("return")}
                  >
                    Kembalikan dengan alasan
                  </Button>
                  <Button
                    type="button"
                    disabled={
                      busy || dirty || refreshFailed || staleSubmission || !draft.submission_token
                    }
                    onClick={() => void review("approve")}
                  >
                    Setujui dan terbitkan
                  </Button>
                </div>
              </FieldGroup>
            </section>
          )}
          {draft.id && draft.review_status !== "pending" && (
            <section className="flex flex-col gap-4" aria-labelledby="publication-heading">
              <h2 id="publication-heading">Publikasi</h2>
              <div className="editor-actions">
                {draft.published ? (
                  <Button variant="outline" type="button" disabled={busy} onClick={unpublish}>
                    Tarik listing dari publik
                  </Button>
                ) : (
                  <Button type="button" disabled={busy || refreshFailed || dirty} onClick={publish}>
                    Terbitkan listing tersimpan
                  </Button>
                )}
                {draft.published && (
                  <a
                    className={buttonVariants({ variant: "ghost" })}
                    href={`/listings/${draft.id}`}
                  >
                    Lihat listing publik
                  </a>
                )}
              </div>
              <p className="muted-copy">
                Persetujuan listing tidak memverifikasi klaim keuangan atau kepemilikan.
              </p>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
