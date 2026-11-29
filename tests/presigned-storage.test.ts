import { test, vi } from "vitest";
import assert from "node:assert/strict";
import postgres from "postgres";
import { Miniflare } from "miniflare";
import { png } from "./image-fixtures";

const database = process.env.TEST_DATABASE_URL;

test(
  "direct uploads validate and promote immutable photos under the listing lock",
  { skip: !database, timeout: 60_000 },
  async () => {
    assert.ok(database);
    process.env.DATABASE_URL = database;
    const mf = new Miniflare({
      host: "127.0.0.1",
      port: 0,
      logRequests: false,
      workers: [
        {
          config: {
            name: "photo-test",
            compatibilityDate: "2026-11-16",
            env: {
              PHOTOS: {
                type: "r2",
                name: "biz-browse-local-only",
                dev: {
                  experimentalS3Credentials: {
                    accessKeyId: "local-photo-access",
                    secretAccessKey: "local-photo-secret",
                  },
                },
              },
            },
          },
          legacy: {
            serviceWorkerScript:
              'addEventListener("fetch", e => e.respondWith(new Response("ok")))',
          },
        },
      ],
    });
    const sql = postgres(database, { max: 1 });
    let listingId = "";
    try {
      const origin = (await mf.ready).origin;
      const bucket = (await mf.getR2Bucket("PHOTOS")) as unknown as {
        get(key: string, options?: { range: { offset: number; length: number } }): Promise<unknown>;
        delete(key: string): Promise<void>;
      };
      let failStageDelete = false;
      let failFinalDelete = false;
      let race: (() => Promise<void>) | undefined;
      const proxy = new Proxy(bucket, {
        get(target, prop) {
          if (prop === "delete")
            return async (key: string) => {
              if (
                (failStageDelete && key.startsWith("staging/")) ||
                (failFinalDelete && !key.startsWith("staging/"))
              )
                throw new Error("synthetic storage failure");
              return target.delete(key);
            };
          if (prop === "get")
            return async (...args: Parameters<typeof target.get>) => {
              const result = await target.get(...args);
              if (race) {
                const run = race;
                race = undefined;
                await run();
              }
              return result;
            };
          const value = Reflect.get(target, prop, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
      globalThis.testPhotoBucket = proxy as unknown as typeof globalThis.testPhotoBucket;
      let failAfterCommit = false;
      vi.doMock("postgres", () => ({
        default: (...args: Parameters<typeof postgres>) => {
          const client = postgres(...args);
          return new Proxy(client, {
            get(target, prop, receiver) {
              if (prop === "begin")
                return async (...beginArgs: Parameters<typeof client.begin>) => {
                  const result = await client.begin(...beginArgs);
                  if (failAfterCommit) {
                    failAfterCommit = false;
                    throw new Error("synthetic lost commit response");
                  }
                  return result;
                };
              return Reflect.get(target, prop, receiver);
            },
          });
        },
      }));
      vi.resetModules();
      const photos = await import("../src/server/photos.server");
      const [listing] =
        await sql`INSERT INTO listings (owner_user_id, published, review_status) VALUES ('upload-owner', true, 'published') RETURNING id`;
      listingId = listing.id;
      await sql`INSERT INTO listing_revisions (listing_id, content, status, base_publication_version) VALUES (${listingId}, '{}', 'returned', 0)`;
      const prepare = () =>
        photos.preparePhoto(listingId, "image/png", png.length, "upload-owner", true, origin);
      const put = (url: string, bytes = png, type = "image/png") =>
        fetch(url, {
          method: "PUT",
          headers: { "Content-Type": type },
          body: Uint8Array.from(bytes).buffer,
        });
      const complete = (id: string, user = "upload-owner", admin = true) =>
        photos.completePhoto(listingId, id, user, admin, origin);
      assert.equal(
        await photos.preparePhoto(listingId, "image/png", png.length, "other", false, origin),
        null,
      );
      assert.equal(
        await photos.preparePhoto(listingId, "image/png", png.length, "other-admin", true, origin),
        null,
      );
      const first = await prepare();
      assert.ok(first);
      assert.equal((await put(first.url, png, "image/jpeg")).status, 403);
      assert.equal((await put(first.url, Buffer.concat([png, Buffer.from([1])]))).status, 403);
      assert.equal((await put(first.url)).status, 200);
      assert.equal(await complete(first.uploadId, "other", true), null);
      const id = await complete(first.uploadId);
      assert.ok(id);
      assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      assert.equal((await photos.listPhotos(listingId, "upload-owner", true))?.length, 1);
      const replay = Buffer.from(png);
      replay[40] ^= 1;
      assert.equal((await put(first.url, replay)).status, 200);
      assert.equal(await complete(first.uploadId), null);
      const stored = await photos.readPhoto(id, true, "upload-owner");
      assert.ok(stored);
      assert.deepEqual(Buffer.from(await new Response(stored.body as BodyInit).arrayBuffer()), png);
      const missing = await prepare();
      assert.ok(missing);
      assert.equal(await complete(missing.uploadId), null);
      const invalid = await prepare();
      assert.ok(invalid);
      assert.equal((await put(invalid.url, Buffer.alloc(png.length))).status, 200);
      assert.equal(await complete(invalid.uploadId), null);
      const stale = await prepare();
      assert.ok(stale);
      assert.equal((await put(stale.url)).status, 200);
      await sql`UPDATE listing_revisions SET updated_at = clock_timestamp() WHERE listing_id = ${listingId}`;
      assert.equal(await complete(stale.uploadId), null);
      const raced = await prepare();
      assert.ok(raced);
      assert.equal((await put(raced.url)).status, 200);
      race = async () => {
        const altered = Buffer.from(png);
        altered[40] ^= 1;
        assert.equal((await put(raced.url, altered)).status, 200);
      };
      assert.equal(await complete(raced.uploadId), null);
      assert.equal((await photos.listPhotos(listingId, "upload-owner", true))?.length, 1);
      const cleanup = await prepare();
      assert.ok(cleanup);
      assert.equal((await put(cleanup.url)).status, 200);
      failStageDelete = true;
      const cleanupId = await complete(cleanup.uploadId);
      assert.ok(cleanupId, "stage cleanup failure must not turn a committed upload into failure");
      failStageDelete = false;
      assert.equal((await photos.listPhotos(listingId, "upload-owner", true))?.length, 2);
      const uncertain = await prepare();
      assert.ok(uncertain);
      assert.equal((await put(uncertain.url)).status, 200);
      failAfterCommit = true;
      await assert.rejects(complete(uncertain.uploadId), /synthetic lost commit response/);
      const committedRows =
        await sql`SELECT id FROM listing_revision_photos WHERE listing_id = ${listingId} AND id NOT IN (${id}, ${cleanupId})`;
      assert.equal(committedRows.length, 1);
      const committedPhoto = await photos.readPhoto(committedRows[0].id, true, "upload-owner");
      assert.ok(committedPhoto, "a committed photo must survive a lost commit response");
      assert.deepEqual(
        Buffer.from(await new Response(committedPhoto.body as BodyInit).arrayBuffer()),
        png,
      );
      const failed = await prepare();
      assert.ok(failed);
      assert.equal((await put(failed.url)).status, 200);
      await sql`CREATE FUNCTION pg_temp.reject_photo_insert() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic insert failure'; END $$`;
      await sql`CREATE TRIGGER reject_photo_insert BEFORE INSERT ON listing_revision_photos FOR EACH ROW EXECUTE FUNCTION pg_temp.reject_photo_insert()`;
      try {
        failFinalDelete = true;
        await assert.rejects(complete(failed.uploadId), /synthetic insert failure/);
        failFinalDelete = false;
        const queued = await sql`SELECT object_key FROM pending_photo_deletions`;
        assert.equal(queued.length, 1);
        await photos.listPhotos(listingId, "upload-owner", true);
        assert.equal((await sql`SELECT object_key FROM pending_photo_deletions`).length, 0);
      } finally {
        await sql`DROP TRIGGER reject_photo_insert ON listing_revision_photos`;
      }
    } finally {
      if (listingId) {
        await sql`DELETE FROM listing_revision_photos WHERE listing_id = ${listingId}`;
        await sql`DELETE FROM listing_revisions WHERE listing_id = ${listingId}`;
        await sql`DELETE FROM listings WHERE id = ${listingId}`;
      }
      await sql.end();
      delete globalThis.testPhotoBucket;
      vi.doUnmock("postgres");
      await mf.dispose();
    }
  },
);
