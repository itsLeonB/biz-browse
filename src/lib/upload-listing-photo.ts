export async function uploadListingPhoto(listingId: string, file: File): Promise<void> {
  let message = "Foto gagal diunggah. Gunakan JPEG, PNG, atau WebP hingga 5 MB.";
  try {
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      !file.size ||
      file.size > 5 * 1024 * 1024
    )
      throw new Error();
    const prepare = await fetch("/api/photos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "prepare",
        listingId,
        contentType: file.type,
        size: file.size,
      }),
    });
    if (prepare.status === 401 || prepare.status === 403)
      message = "Sesi berakhir. Masuk kembali untuk mengunggah foto.";
    if (!prepare.ok) throw new Error();
    const result: unknown = await prepare.json();
    if (!result || typeof result !== "object" || !("uploadId" in result) || !("url" in result))
      throw new Error();
    const { uploadId, url } = result;
    if (typeof uploadId !== "string" || typeof url !== "string") throw new Error();
    const upload = await fetch(url, {
      method: "PUT",
      credentials: "omit",
      headers: { "Content-Type": file.type },
      body: file,
    });
    if (!upload.ok) throw new Error();
    const complete = await fetch("/api/photos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "complete", listingId, uploadId }),
    });
    if (complete.status === 401 || complete.status === 403)
      message = "Sesi berakhir. Masuk kembali untuk mengunggah foto.";
    if (!complete.ok) throw new Error();
  } catch {
    throw new Error(message);
  }
}
