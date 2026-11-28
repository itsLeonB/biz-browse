export async function uploadPhotoHttp(
  base: string,
  headers: Record<string, string>,
  listingId: string,
  bytes: Buffer,
  contentType = "image/png",
): Promise<Response> {
  const jsonHeaders = {
    ...headers,
    Origin: new URL(base).origin,
    "Content-Type": "application/json",
  };
  const prepare = await fetch(`${base}/api/photos`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({ action: "prepare", listingId, contentType, size: bytes.length }),
  });
  if (!prepare.ok) return prepare;
  const { url, uploadId } = (await prepare.json()) as { url: string; uploadId: string };
  const put = await fetch(url, {
    method: "PUT",
    headers: { "Content-Type": contentType },
    body: Uint8Array.from(bytes).buffer,
  });
  if (!put.ok) return put;
  return fetch(`${base}/api/photos`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({ action: "complete", listingId, uploadId }),
  });
}
