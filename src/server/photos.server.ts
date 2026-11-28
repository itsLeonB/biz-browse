import { env } from "cloudflare:workers";
import postgres from "postgres";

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

export async function uploadPhoto(
  listingId: string,
  bytes: Uint8Array,
  contentType: string,
  userId?: string,
  admin = false,
) {
  const sql = db();
  const key = crypto.randomUUID();
  try {
    await env.PHOTOS.put(key, bytes, { httpMetadata: { contentType } });
    try {
      const rows = await sql.begin(async (tx) => {
        const current = admin
          ? await tx`SELECT id, owner_user_id, published, review_status FROM listings WHERE id = ${listingId} FOR UPDATE`
          : await tx`SELECT id, owner_user_id, published, review_status FROM listings WHERE id = ${listingId} AND owner_user_id = ${userId ?? ""} FOR UPDATE`;
        if (!current.length || current[0].review_status === "pending") return [];
        const revision =
          await tx`SELECT status FROM listing_revisions WHERE listing_id = ${listingId} FOR UPDATE`;
        if (revision.length) {
          if (current[0].owner_user_id !== userId) return [];
          const inserted =
            await tx`INSERT INTO listing_revision_photos (listing_id, object_key, content_type) VALUES (${listingId}, ${key}, ${contentType}) RETURNING id`;
          await tx`UPDATE listing_revisions SET updated_at = now() WHERE listing_id = ${listingId}`;
          return inserted;
        }
        if (
          current[0].owner_user_id &&
          !current[0].published &&
          current[0].review_status === "published"
        )
          return [];
        if (current[0].published) {
          if (admin && !current[0].owner_user_id)
            return tx`INSERT INTO listing_photos (listing_id, object_key, content_type) VALUES (${listingId}, ${key}, ${contentType}) RETURNING id`;
          return [];
        }
        return tx`INSERT INTO listing_photos (listing_id, object_key, content_type) VALUES (${listingId}, ${key}, ${contentType}) RETURNING id`;
      });
      if (!rows.length) {
        await env.PHOTOS.delete(key);
        return null;
      }
      return rows[0].id;
    } catch (error) {
      await env.PHOTOS.delete(key);
      throw error;
    }
  } finally {
    await sql.end();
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
