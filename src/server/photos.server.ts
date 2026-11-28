import { env } from "cloudflare:workers";
import postgres from "postgres";
import { photoStorage, signUploadToken, verifyUploadToken } from "./photo-upload.server";

function db() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  return postgres(process.env.DATABASE_URL, { max: 1 });
}

export async function listPhotos(
  listingId: string,
  userId?: string,
  admin = false,
  version?: string,
) {
  const sql = db();
  try {
    const pending =
      await sql`SELECT photo_id, object_key FROM pending_photo_deletions WHERE next_attempt_at <= now() ORDER BY next_attempt_at, photo_id LIMIT 10`;
    for (const row of pending) {
      try {
        await env.PHOTOS.delete(row.object_key);
        await sql`DELETE FROM pending_photo_deletions WHERE photo_id = ${row.photo_id}`;
      } catch (error) {
        await sql`UPDATE pending_photo_deletions SET next_attempt_at = clock_timestamp() + interval '1 minute' WHERE photo_id = ${row.photo_id}`;
        console.error("Pending photo deletion failed", error);
      }
    }
    const rows = await sql`
      SELECT p.id FROM listings l
      LEFT JOIN LATERAL (
        SELECT id, created_at FROM listing_revision_photos WHERE listing_id = l.id AND ${version !== "public"} AND EXISTS (SELECT 1 FROM listing_revisions WHERE listing_id = l.id)
        UNION ALL
        SELECT id, created_at FROM listing_photos WHERE listing_id = l.id AND (${version === "public"} OR NOT EXISTS (SELECT 1 FROM listing_revisions WHERE listing_id = l.id))
      ) p ON true
      WHERE l.id = ${listingId} AND (${admin} OR l.owner_user_id = ${userId ?? ""})
      ORDER BY p.created_at, p.id`;
    return rows.length ? rows.filter((row) => row.id !== null) : null;
  } finally {
    await sql.end();
  }
}

type Upload = {
  listingId: string;
  userId: string;
  key: string;
  type: string;
  size: number;
  state: string;
  expires: number;
};

async function editableState(
  tx: postgres.TransactionSql,
  listingId: string,
  userId: string,
  admin: boolean,
) {
  const rows =
    await tx`SELECT owner_user_id, published, review_status, publication_version::text, updated_at::text FROM listings WHERE id = ${listingId} FOR UPDATE`;
  const listing = rows[0];
  if (
    !listing ||
    (!admin && listing.owner_user_id !== userId) ||
    listing.review_status === "pending"
  )
    return null;
  const revisions =
    await tx`SELECT status, updated_at::text FROM listing_revisions WHERE listing_id = ${listingId} FOR UPDATE`;
  if (revisions.length && listing.owner_user_id !== userId) return null;
  if (
    !revisions.length &&
    listing.owner_user_id &&
    !listing.published &&
    listing.review_status === "published"
  )
    return null;
  if (!revisions.length && listing.published && !(admin && !listing.owner_user_id)) return null;
  return { state: JSON.stringify([listing, revisions[0] ?? null]), revision: revisions.length > 0 };
}

export async function preparePhoto(
  listingId: string,
  type: string,
  size: number,
  userId: string,
  admin: boolean,
  requestUrl: string,
) {
  const storage = photoStorage(requestUrl);
  const sql = db();
  try {
    const current = await sql.begin((tx) => editableState(tx, listingId, userId, admin));
    if (!current) return null;
    const upload: Upload = {
      listingId,
      userId,
      type,
      size,
      state: current.state,
      key: `staging/${crypto.randomUUID()}`,
      expires: Date.now() + 5 * 60_000,
    };
    const payload = btoa(JSON.stringify(upload));
    const uploadId = `${payload}.${await signUploadToken(payload, storage.secretAccessKey)}`;
    const url = new URL(storage.objectUrl(upload.key));
    url.searchParams.set("X-Amz-Expires", "300");
    const signed = await storage.client.sign(url, {
      method: "PUT",
      headers: { "Content-Type": type, "Content-Length": String(size) },
      aws: { signQuery: true, allHeaders: true },
    });
    return { uploadId, url: signed.url };
  } finally {
    await sql.end();
  }
}

export async function completePhoto(
  listingId: string,
  uploadId: string,
  userId: string,
  admin: boolean,
  requestUrl: string,
) {
  const storage = photoStorage(requestUrl);
  const [payload, signature, extra] = uploadId.split(".");
  if (
    !payload ||
    !signature ||
    extra ||
    !(await verifyUploadToken(payload, signature, storage.secretAccessKey))
  )
    return null;
  let upload: Upload;
  try {
    upload = JSON.parse(atob(payload));
  } catch {
    return null;
  }
  if (
    upload.listingId !== listingId ||
    upload.userId !== userId ||
    upload.expires < Date.now() ||
    !/^staging\/[0-9a-f-]{36}$/.test(upload.key)
  )
    return null;
  const sql = db();
  const finalKey = crypto.randomUUID();
  let committed = false;
  let commitUncertain = false;
  try {
    const id = await sql.begin(async (tx) => {
      const current = await editableState(tx, listingId, userId, admin);
      if (!current || current.state !== upload.state) return null;
      const object = await env.PHOTOS.get(upload.key, {
        range: { offset: 0, length: Math.min(32, upload.size) },
      });
      if (
        !object ||
        object.size !== upload.size ||
        object.size > 5 * 1024 * 1024 ||
        object.size < 13 ||
        object.httpMetadata?.contentType !== upload.type
      )
        return null;
      const bytes = new Uint8Array(await object.arrayBuffer());
      // shortcut: headers do not prove image integrity, add decoding if full verification is required.
      const valid =
        upload.type === "image/jpeg"
          ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
          : upload.type === "image/png"
            ? [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)
            : upload.type === "image/webp" &&
              String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
              String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
      if (!valid) return null;
      const response = await storage.client.fetch(storage.objectUrl(finalKey), {
        method: "PUT",
        headers: {
          "x-amz-copy-source": `/${storage.bucket}/${upload.key}`,
          "x-amz-copy-source-if-match": object.httpEtag,
        },
      });
      if (!response.ok) return null;
      const final = await env.PHOTOS.head(finalKey);
      if (!final || final.httpEtag !== object.httpEtag || final.size !== upload.size)
        throw new Error("Photo copy failed");
      const rows = current.revision
        ? await tx`INSERT INTO listing_revision_photos (listing_id, object_key, content_type) VALUES (${listingId}, ${finalKey}, ${upload.type}) RETURNING id`
        : await tx`INSERT INTO listing_photos (listing_id, object_key, content_type) VALUES (${listingId}, ${finalKey}, ${upload.type}) RETURNING id`;
      if (current.revision)
        await tx`UPDATE listing_revisions SET updated_at = clock_timestamp() WHERE listing_id = ${listingId}`;
      await tx`UPDATE listings SET updated_at = clock_timestamp() WHERE id = ${listingId}`;
      commitUncertain = true;
      return rows[0].id as string;
    });
    commitUncertain = false;
    committed = id !== null;
    return id;
  } finally {
    try {
      if (commitUncertain) {
        try {
          const check = db();
          try {
            committed = await check.begin(async (tx) => {
              // The listing lock waits for the original transaction to settle.
              await tx`SELECT id FROM listings WHERE id = ${listingId} FOR UPDATE`;
              const rows =
                await tx`SELECT 1 FROM listing_photos WHERE object_key = ${finalKey} UNION ALL SELECT 1 FROM listing_revision_photos WHERE object_key = ${finalKey}`;
              return rows.length > 0;
            });
            commitUncertain = false;
          } finally {
            await check.end();
          }
        } catch (error) {
          console.error("Photo commit reconciliation failed; retaining object", error);
        }
      }
      if (!committed && !commitUncertain) {
        try {
          await env.PHOTOS.delete(finalKey);
        } catch {
          await sql`INSERT INTO pending_photo_deletions (photo_id, object_key) VALUES (uuidv7(), ${finalKey}) ON CONFLICT (object_key) DO NOTHING`;
        }
      }
      try {
        await env.PHOTOS.delete(upload.key);
      } catch {
        console.error("Staged photo cleanup failed");
      }
    } finally {
      await sql.end();
    }
  }
}

export async function readPhoto(id: string, admin: boolean, userId?: string) {
  const sql = db();
  try {
    const rows = await sql`
      SELECT p.object_key, p.content_type FROM listing_photos p JOIN listings l ON l.id = p.listing_id
      WHERE p.id = ${id} AND (${admin} OR l.published OR l.owner_user_id = ${userId ?? ""})
      UNION ALL
      SELECT p.object_key, p.content_type FROM listing_revision_photos p JOIN listings l ON l.id = p.listing_id
      WHERE p.id = ${id} AND (${admin} OR l.owner_user_id = ${userId ?? ""})
      LIMIT 1`;
    if (!rows.length) return null;
    const object = await env.PHOTOS.get(rows[0].object_key);
    if (!object) return null;
    return { body: object.body, contentType: rows[0].content_type as string };
  } finally {
    await sql.end();
  }
}

export async function deletePhoto(id: string, userId?: string, admin = false) {
  const sql = db();
  try {
    const result = await sql.begin(async (tx) => {
      let rows =
        await tx`SELECT l.id, l.published, l.review_status, l.owner_user_id, l.publication_version FROM listings l JOIN listing_photos p ON p.listing_id = l.id WHERE p.id = ${id} FOR UPDATE OF l`;
      if (!rows.length)
        rows =
          await tx`SELECT l.id, l.published, l.review_status, l.owner_user_id, l.publication_version FROM listings l JOIN listing_revision_photos p ON p.listing_id = l.id WHERE p.id = ${id} FOR UPDATE OF l`;
      if (!rows.length) {
        if (!admin) return null;
        const pending =
          await tx`SELECT object_key FROM pending_photo_deletions WHERE photo_id = ${id}`;
        return pending[0]?.object_key ?? null;
      }
      if (
        !admin &&
        !(
          await tx`SELECT id FROM listings WHERE id = ${rows[0].id} AND owner_user_id = ${userId ?? ""}`
        ).length
      )
        return null;
      const publicPhoto = await tx`SELECT id FROM listing_photos WHERE id = ${id}`;
      const revisionPhoto = await tx`SELECT id FROM listing_revision_photos WHERE id = ${id}`;
      if (!publicPhoto.length && !revisionPhoto.length) {
        if (!admin) return null;
        const pending =
          await tx`SELECT object_key FROM pending_photo_deletions WHERE photo_id = ${id}`;
        return pending[0]?.object_key ?? null;
      }
      if (revisionPhoto.length) {
        const deleted =
          await tx`DELETE FROM listing_revision_photos WHERE id = ${id} RETURNING object_key`;
        if (!deleted.length) return null;
        await tx`UPDATE listing_revisions SET updated_at = now() WHERE listing_id = ${rows[0].id}`;
        const stillPublic =
          await tx`SELECT id FROM listing_photos WHERE object_key = ${deleted[0].object_key}`;
        if (stillPublic.length) return "revision-photo-removed";
        await tx`INSERT INTO pending_photo_deletions (photo_id, object_key) VALUES (${id}, ${deleted[0].object_key}) ON CONFLICT (photo_id) DO NOTHING`;
        return deleted[0].object_key as string;
      }
      if (
        rows[0].owner_user_id &&
        (rows[0].review_status === "pending" || Number(rows[0].publication_version) > 0)
      )
        return null;
      if (rows[0].published) {
        const owned = await tx`SELECT owner_user_id FROM listings WHERE id = ${rows[0].id}`;
        if (owned[0].owner_user_id) return null;
        const photos =
          await tx`SELECT id FROM listing_photos WHERE listing_id = ${rows[0].id} LIMIT 2`;
        if (photos.length < 2) return "last-published-photo";
      }
      const deleted = await tx`DELETE FROM listing_photos WHERE id = ${id} RETURNING object_key`;
      if (!deleted.length) return null;
      await tx`INSERT INTO pending_photo_deletions (photo_id, object_key) VALUES (${id}, ${deleted[0].object_key})`;
      return deleted[0].object_key as string;
    });
    if (result === "last-published-photo" || result === "revision-photo-removed") return result;
    if (!result) return "not-found";
    await env.PHOTOS.delete(result);
    await sql`DELETE FROM pending_photo_deletions WHERE photo_id = ${id}`;
    return "deleted";
  } finally {
    await sql.end();
  }
}
