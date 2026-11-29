import { test, vi } from "vitest";
import assert from "node:assert/strict";
import postgres from "postgres";

declare global {
  var testPhotoBucket:
    | {
        put(key: string, bytes: Uint8Array): Promise<void>;
        get(key: string): Promise<{ body: Uint8Array } | null>;
        delete(key: string): Promise<void>;
      }
    | undefined;
}

const database = process.env.TEST_DATABASE_URL;

async function insertPhoto(
  sql: postgres.Sql,
  listingId: string,
  objects: Map<string, Uint8Array>,
  bytes: Uint8Array,
  revision = false,
) {
  const key = crypto.randomUUID();
  objects.set(key, bytes);
  const rows = revision
    ? await sql`INSERT INTO listing_revision_photos (listing_id, object_key, content_type) VALUES (${listingId}, ${key}, 'image/png') RETURNING id`
    : await sql`INSERT INTO listing_photos (listing_id, object_key, content_type) VALUES (${listingId}, ${key}, 'image/png') RETURNING id`;
  return rows[0].id as string;
}

test(
  "owners cannot delete pending first-submission photos and deleting a revision photo invalidates review tokens",
  { skip: !database },
  async () => {
    assert.ok(database);
    process.env.DATABASE_URL = database;
    const objects = new Map<string, Uint8Array>();
    globalThis.testPhotoBucket = {
      async put() {},
      async get() {
        return null;
      },
      async delete() {},
    };
    const sql = postgres(database, { max: 1 });
    vi.resetModules();
    const photos = await import("../src/server/photos.server.ts");
    const [listing] =
      await sql`INSERT INTO listings (owner_user_id, review_status) VALUES ('photo-owner', 'draft') RETURNING id`;
    try {
      const id = await insertPhoto(sql, listing.id, objects, new Uint8Array([1]));
      await sql`UPDATE listings SET review_status = 'pending' WHERE id = ${listing.id}`;
      assert.equal(await photos.deletePhoto(id!, "photo-owner"), "not-found");
      assert.equal((await photos.listPhotos(listing.id, "photo-owner"))?.length, 1);
      await sql`UPDATE listings SET published = true, review_status = 'published' WHERE id = ${listing.id}`;
      await sql`INSERT INTO listing_revisions (listing_id, content, status, base_publication_version) VALUES (${listing.id}, '{}', 'returned', 0)`;
      const { getDrafts, reviewDraft } = await import("../src/server/drafts.server");
      const revisionPhoto = await insertPhoto(sql, listing.id, objects, new Uint8Array([2]), true);
      assert.equal((await photos.listPhotos(listing.id, "photo-owner"))?.length, 1);
      await sql`UPDATE listing_revisions SET status = 'pending' WHERE listing_id = ${listing.id}`;
      const before = (await getDrafts("photo-owner")).listings[0].submission_token;
      assert.equal(await photos.deletePhoto(revisionPhoto, "photo-owner", true), "deleted");
      const after = (await getDrafts("photo-owner")).listings[0].submission_token;
      assert.notEqual(after, before);
      assert.equal(await reviewDraft(listing.id, "return", "Needs work", before), 409);
      assert.equal(await reviewDraft(listing.id, "return", "Needs work", after), 200);
    } finally {
      await sql`DELETE FROM listing_revision_photos WHERE listing_id = ${listing.id}`;
      await sql`DELETE FROM listing_revisions WHERE listing_id = ${listing.id}`;
      await sql`DELETE FROM listing_photos WHERE listing_id = ${listing.id}`;
      await sql`DELETE FROM listings WHERE id = ${listing.id}`;
      await sql.end();
      delete globalThis.testPhotoBucket;
    }
  },
);

test(
  "photo deletion survives storage failure and protects the last published photo",
  {
    skip: !database,
  },
  async () => {
    assert.ok(database, "Requires an isolated TEST_DATABASE_URL");
    process.env.DATABASE_URL = database;
    const objects = new Map<string, Uint8Array>();
    let failDelete = false;
    let failOnce = false;
    const failedKeys = new Set<string>();
    globalThis.testPhotoBucket = {
      async put(key, bytes) {
        objects.set(key, bytes);
      },
      async get(key) {
        const body = objects.get(key);
        return body ? { body } : null;
      },
      async delete(key) {
        if (failDelete || failedKeys.has(key) || failOnce) {
          failOnce = false;
          throw new Error("storage unavailable");
        }
        objects.delete(key);
      },
    };
    const sql = postgres(database, { max: 1 });
    let listing: { id: string } | undefined;
    try {
      vi.resetModules();
      const photos = await import("../src/server/photos.server.ts");
      [listing] = await sql<{ id: string }[]>`INSERT INTO listings DEFAULT VALUES RETURNING id`;
      assert.ok(listing);
      const first = await insertPhoto(sql, listing.id, objects, new Uint8Array([1]));
      const second = await insertPhoto(sql, listing.id, objects, new Uint8Array([2]));
      await sql`UPDATE listings SET published = true WHERE id = ${listing.id}`;
      failDelete = true;
      await assert.rejects(photos.deletePhoto(first, undefined, true), /storage unavailable/);
      assert.equal(await photos.readPhoto(first, true), null);
      assert.equal(objects.size, 2);
      failDelete = false;
      assert.equal(await photos.deletePhoto(first, undefined, true), "deleted");
      assert.equal(objects.size, 1);
      assert.equal(await photos.deletePhoto(second, undefined, true), "last-published-photo");
      assert.ok(await photos.readPhoto(second, false));

      const third = await insertPhoto(sql, listing.id, objects, new Uint8Array([3]));
      failDelete = true;
      await assert.rejects(photos.deletePhoto(third, undefined, true), /storage unavailable/);
      failDelete = false;
      const listed = await photos.listPhotos(listing.id, undefined, true);
      assert.ok(listed);
      assert.deepEqual(Array.from(listed), [{ id: second }]);
      assert.equal(objects.size, 1);

      const fourth = await insertPhoto(sql, listing.id, objects, new Uint8Array([4]));
      const outcomes = await Promise.all([
        photos.deletePhoto(second, undefined, true),
        photos.deletePhoto(fourth, undefined, true),
      ]);
      assert.deepEqual(outcomes.sort(), ["deleted", "last-published-photo"]);
      const remaining = await photos.listPhotos(listing.id, undefined, true);
      assert.ok(remaining);
      assert.equal(remaining.length, 1);

      const same = await insertPhoto(sql, listing.id, objects, new Uint8Array([5]));
      assert.equal(
        (
          await sql`SELECT count(*)::int AS count FROM listing_photos WHERE listing_id = ${listing.id}`
        ).at(0)?.count,
        2,
        "the concurrent-delete case starts with two stored photos",
      );
      const lockSql = postgres(database, { max: 1 });
      let releaseLock!: () => void;
      let locked!: () => void;
      const acquired = new Promise<void>((resolve) => (locked = resolve));
      const release = new Promise<void>((resolve) => (releaseLock = resolve));
      const listingId = listing.id;
      const lock = lockSql.begin(async (tx) => {
        await tx`SELECT id FROM listings WHERE id = ${listingId} FOR UPDATE`;
        locked();
        await release;
      });
      try {
        await acquired;
        failOnce = true;
        const deletes = Promise.allSettled([
          photos.deletePhoto(same, undefined, true),
          photos.deletePhoto(same, undefined, true),
        ]);
        let waiting = 0;
        for (let i = 0; i < 200 && waiting < 2; i++) {
          const [row] =
            await sql`SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE 'SELECT l.id, l.published,% FROM listings l JOIN listing_photos p%'`;
          waiting = row.count;
          if (waiting < 2) await new Promise((resolve) => setTimeout(resolve, 10));
        }
        assert.equal(waiting, 2, "both deletes must wait on the listing lock");
        releaseLock();
        const results = await deletes;
        assert.equal(results.filter((result) => result.status === "rejected").length, 1);
        assert.ok(
          results.some((result) => result.status === "fulfilled" && result.value === "deleted"),
          JSON.stringify(results),
        );
        assert.equal(
          (await sql`SELECT * FROM pending_photo_deletions WHERE photo_id = ${same}`).length,
          0,
        );
      } finally {
        releaseLock();
        await lock;
        await lockSql.end();
      }

      const keys = [];
      for (let i = 0; i < 11; i++) {
        const id = await insertPhoto(sql, listing.id, objects, new Uint8Array([i]));
        const [row] = await sql`SELECT object_key FROM listing_photos WHERE id = ${id}`;
        keys.push(row.object_key);
        failDelete = true;
        await assert.rejects(photos.deletePhoto(id, undefined, true), /storage unavailable/);
      }
      failDelete = false;
      keys.slice(0, 10).forEach((key) => failedKeys.add(key));
      await photos.listPhotos(listing.id, undefined, true);
      await photos.listPhotos(listing.id, undefined, true);
      assert.equal(objects.has(keys[10]), false, "later queue entries must not starve");
      failedKeys.clear();
      await sql`UPDATE pending_photo_deletions SET next_attempt_at = now() WHERE object_key = ANY(${keys}::uuid[])`;
      await photos.listPhotos(listing.id, undefined, true);
      assert.ok(keys.every((key) => !objects.has(key)));
    } finally {
      if (listing) {
        await sql`DELETE FROM pending_photo_deletions WHERE object_key = ANY(${[...objects.keys()]}::uuid[])`;
        await sql`DELETE FROM listing_photos WHERE listing_id = ${listing.id}`;
        await sql`DELETE FROM listings WHERE id = ${listing.id}`;
      }
      await sql.end();
      delete globalThis.testPhotoBucket;
    }
  },
);
