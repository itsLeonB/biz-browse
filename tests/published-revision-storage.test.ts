import { test } from "vitest";
import assert from "node:assert/strict";
import postgres from "postgres";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);
const url = process.env.TEST_DATABASE_URL;

test(
  "a published revision stays private through return, approval, and stale unpublish ordering",
  { skip: !url, timeout: 30000 },
  async () => {
    assert.ok(url, "Set TEST_DATABASE_URL to an isolated PostgreSQL database");
    const sql = postgres(url, { max: 1 });
    let listingId: string | undefined;
    try {
      await exec(
        process.execPath,
        [
          "node_modules/node-pg-migrate/bin/node-pg-migrate.js",
          "up",
          "--migrations-dir",
          "db",
          "--migration-file-language",
          "sql",
        ],
        { env: { ...process.env, DATABASE_URL: url }, timeout: 15000 },
      );
      process.env.DATABASE_URL = url;
      const categories =
        await sql`INSERT INTO categories (name) VALUES ('Revision test') ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id`;
      const cities =
        await sql`INSERT INTO cities (name) VALUES ('Kota revision test') ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id`;
      const {
        draftSchema,
        getDrafts,
        saveDraft,
        reviewDraft: reviewWithToken,
      } = await import("../src/server/drafts.server");
      const { getPublicListing, publish, unpublish } =
        await import("../src/server/publication.server");
      const reviewDraft = async (id: string, action: "approve" | "return", reason: string) => {
        const token = (await getDrafts("revision-owner")).listings.find(
          (row) => row.id === id,
        )?.submission_token;
        return reviewWithToken(id, action, reason, token);
      };
      const values = {
        id: "",
        business_name: "Usaha disetujui",
        description: "Deskripsi publik lama",
        price_includes: "Peralatan lama",
        price_excludes: "Properti lama",
        asking_price: "100000000",
        whatsapp: "628123456789",
        address: "",
        category_id: String(categories[0].id),
        city_id: String(cities[0].id),
        revenue_amount: "240000000",
        revenue_period: "per tahun",
        revenue_meaning: "Pendapatan kotor lama",
        profit_amount: "36000000",
        profit_period: "per tahun",
        profit_meaning: "Laba bersih lama",
        operating_model: "Dikelola pemilik",
        business_scale: "Satu outlet",
        district: "Coblong",
        sale_reason: "Pindah kota",
        business_age_years: "",
        staff_count: "",
        monthly_revenue_amount: "",
        monthly_net_profit_amount: "",
        public_email: "",
        public_email_approved: false,
      };
      const created = await saveDraft(draftSchema.parse(values), "revision-owner");
      assert.equal(created.status, 200);
      if (created.status !== 200) return;
      listingId = created.id;
      assert.match(listingId, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-/);
      assert.equal(await publish(listingId), 409);
      const originalPhoto =
        await sql`INSERT INTO listing_photos (listing_id, object_key, content_type) VALUES (${listingId}, ${crypto.randomUUID()}, 'image/png') RETURNING id`;
      assert.match(originalPhoto[0].id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-/);
      await sql`UPDATE listings SET published = true, review_status = 'published' WHERE id = ${listingId}`;
      const revisionPhoto = await sql`
        INSERT INTO listing_revision_photos (listing_id, object_key, content_type)
        VALUES (${listingId}, ${crypto.randomUUID()}, 'image/png') RETURNING id`;
      assert.match(revisionPhoto[0].id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-/);
      await sql`DELETE FROM listing_revision_photos WHERE id = ${revisionPhoto[0].id}`;
      const revised = await saveDraft(
        draftSchema.parse({
          ...values,
          id: listingId,
          business_name: "Usaha revisi",
          description: "Deskripsi revisi",
          whatsapp: "628123456780",
          public_email: "revisi@example.test",
          public_email_approved: true,
        }),
        "revision-owner",
      );
      assert.deepEqual(revised, { status: 200, id: listingId });
      assert.equal((await getPublicListing(listingId))?.business_name, "Usaha disetujui");
      assert.equal((await getPublicListing(listingId))?.description, "Deskripsi publik lama");
      assert.equal((await getPublicListing(listingId))?.public_email, null);
      const firstRevision =
        await sql`SELECT content FROM listing_revisions WHERE listing_id = ${listingId}`;
      const firstEmailApprovalAt = firstRevision[0].content.public_email_approved_at;
      const sellerDrafts = await getDrafts("revision-owner");
      const sellerRevision = sellerDrafts.listings.find((item) => item.id === listingId);
      assert.equal(sellerRevision?.business_name, "Usaha revisi");
      assert.equal(sellerRevision?.review_status, "pending");
      assert.equal(sellerRevision?.public_content.business_name, "Usaha disetujui");
      assert.equal((await getDrafts("another-seller")).listings.length, 0);
      assert.deepEqual((await getPublicListing(listingId))?.photos, [originalPhoto[0].id]);
      assert.equal((await getPublicListing(listingId))?.price_excludes, "Properti lama");
      assert.equal(
        (
          await saveDraft(
            draftSchema.parse({
              ...values,
              id: listingId,
              business_name: "",
              public_email: "revisi@example.test",
              public_email_approved: true,
            }),
            "revision-owner",
          )
        ).status,
        200,
      );
      assert.equal(
        await reviewWithToken(listingId, "approve", "", sellerRevision!.submission_token),
        409,
      );
      assert.equal(await reviewDraft(listingId, "approve", ""), 400);
      assert.equal((await getPublicListing(listingId))?.business_name, "Usaha disetujui");
      assert.equal((await getPublicListing(listingId))?.whatsapp, "628123456789");
      assert.deepEqual((await getPublicListing(listingId))?.photos, [originalPhoto[0].id]);
      assert.deepEqual(
        await saveDraft(
          draftSchema.parse({
            ...values,
            id: listingId,
            business_name: "Usaha revisi",
            description: "Deskripsi revisi",
            whatsapp: "628123456780",
            public_email: "revisi@example.test",
            public_email_approved: true,
          }),
          "revision-owner",
        ),
        { status: 200, id: listingId },
      );
      assert.equal(await reviewDraft(listingId, "return", "Perjelas rincian."), 200);
      assert.equal((await getPublicListing(listingId))?.business_name, "Usaha disetujui");
      const pendingAgain = await saveDraft(
        draftSchema.parse({
          ...values,
          id: listingId,
          business_name: "Usaha revisi disetujui",
          description: "Deskripsi revisi disetujui",
          public_email: "revisi@example.test",
          public_email_approved: true,
        }),
        "revision-owner",
      );
      assert.equal(pendingAgain.status, 200);
      const storedRevision =
        await sql`SELECT content FROM listing_revisions WHERE listing_id = ${listingId}`;
      assert.equal(
        storedRevision[0].content.id,
        listingId,
        JSON.stringify(storedRevision[0].content),
      );
      assert.equal(storedRevision[0].content.business_name, "Usaha revisi disetujui");
      assert.equal(storedRevision[0].content.public_email, "revisi@example.test");
      assert.equal(storedRevision[0].content.public_email_approved_at, firstEmailApprovalAt);
      assert.equal("public_email_approved" in storedRevision[0].content, false);
      assert.equal(
        (await sql`SELECT id FROM listing_revision_photos WHERE listing_id = ${listingId}`).length,
        1,
      );
      // Hold the revision lookup after its statement snapshot while approval moves the photo.
      const suffix = crypto.randomUUID().replaceAll("-", "");
      const role = `photo_reader_${suffix}`;
      const gateFunction = `photo_gate_${suffix}`;
      const gate = Math.floor(Math.random() * 2147483647);
      const password = crypto.randomUUID();
      const previousDatabase = process.env.DATABASE_URL;
      const previousBucket = globalThis.testPhotoBucket;
      let reader: Promise<unknown> | undefined;
      let gateHeld = false;
      let roleCreated = false;
      const [rlsState] =
        await sql`SELECT relrowsecurity FROM pg_class WHERE oid = 'listing_revisions'::regclass`;
      try {
        await sql.unsafe(`CREATE ROLE "${role}" LOGIN PASSWORD '${password}'`);
        roleCreated = true;
        await sql.unsafe(`GRANT USAGE ON SCHEMA public TO "${role}"`);
        await sql.unsafe(
          `GRANT SELECT ON listings, listing_revisions, listing_revision_photos, listing_photos, pending_photo_deletions TO "${role}"`,
        );
        await sql.unsafe(
          `CREATE FUNCTION "${gateFunction}"() RETURNS boolean LANGUAGE plpgsql VOLATILE AS $$ BEGIN PERFORM pg_advisory_xact_lock(${process.pid}, ${gate}); RETURN true; END $$`,
        );
        await sql.unsafe(
          `CREATE POLICY "${role}" ON listing_revisions FOR SELECT TO "${role}" USING ("${gateFunction}"())`,
        );
        await sql`ALTER TABLE listing_revisions ENABLE ROW LEVEL SECURITY`;
        globalThis.testPhotoBucket = {
          async put() {},
          async get() {
            return null;
          },
          async delete() {},
        };
        const { listPhotos } = await import("../src/server/photos.server");
        await sql`SELECT pg_advisory_lock(${process.pid}, ${gate})`;
        gateHeld = true;
        const readerUrl = new URL(url);
        readerUrl.username = role;
        readerUrl.password = password;
        process.env.DATABASE_URL = readerUrl.toString();
        reader = listPhotos(listingId, "revision-owner").then(
          (photos) => ({ photos }),
          (error: unknown) => ({ error }),
        );
        process.env.DATABASE_URL = previousDatabase;
        let waiting = false;
        const deadline = Date.now() + 5000;
        while (!waiting && Date.now() < deadline) {
          const [state] =
            await sql`SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE usename = ${role} AND wait_event_type = 'Lock' AND wait_event = 'advisory') AS waiting`;
          waiting = state.waiting;
          if (!waiting) await new Promise((resolve) => setTimeout(resolve, 10));
        }
        assert.ok(waiting, "reader must reach the advisory gate");
        assert.equal(await reviewDraft(listingId, "approve", ""), 200);
        await sql`SELECT pg_advisory_unlock(${process.pid}, ${gate})`;
        gateHeld = false;
        const result = (await reader) as { photos?: { id: string }[] | null; error?: unknown };
        if (result.error) throw result.error;
        assert.deepEqual(
          result.photos?.map((photo) => photo.id),
          [originalPhoto[0].id],
        );
      } finally {
        process.env.DATABASE_URL = previousDatabase;
        if (gateHeld) await sql`SELECT pg_advisory_unlock(${process.pid}, ${gate})`;
        if (reader) await reader;
        await sql.unsafe(`DROP POLICY IF EXISTS "${role}" ON listing_revisions`);
        if (!rlsState.relrowsecurity)
          await sql`ALTER TABLE listing_revisions DISABLE ROW LEVEL SECURITY`;
        await sql.unsafe(`DROP FUNCTION IF EXISTS "${gateFunction}"()`);
        if (roleCreated) {
          await sql.unsafe(`DROP OWNED BY "${role}"`);
          await sql.unsafe(`DROP ROLE "${role}"`);
        }
        globalThis.testPhotoBucket = previousBucket;
      }
      assert.equal((await getPublicListing(listingId))?.business_name, "Usaha revisi disetujui");
      assert.equal((await getPublicListing(listingId))?.public_email, "revisi@example.test");
      assert.equal((await getPublicListing(listingId))?.price_excludes, "Properti lama");
      assert.equal((await getPublicListing(listingId))?.revenue_period, "per tahun");
      assert.equal((await getPublicListing(listingId))?.revenue_meaning, "Pendapatan kotor lama");
      assert.equal((await getPublicListing(listingId))?.profit_meaning, "Laba bersih lama");
      assert.deepEqual((await getPublicListing(listingId))?.photos, [originalPhoto[0].id]);
      const concurrentRevision = await saveDraft(
        draftSchema.parse({ ...values, id: listingId, business_name: "Revisi balapan" }),
        "revision-owner",
      );
      assert.equal(concurrentRevision.status, 200);
      const [approval, withdrawn] = await Promise.all([
        reviewDraft(listingId, "approve", ""),
        unpublish(listingId, "revision-owner"),
      ]);
      assert.ok(approval === 200 || approval === 409);
      assert.equal(withdrawn, true);
      assert.equal(await reviewDraft(listingId, "approve", ""), 409);
      assert.equal(await getPublicListing(listingId), null);
      if (
        (await getDrafts("revision-owner")).listings.find((item) => item.id === listingId)
          ?.revision_status
      ) {
        assert.equal(await publish(listingId), 409);
      }
      const resumed = await saveDraft(
        draftSchema.parse({ ...values, id: listingId, business_name: "Revisi setelah ditarik" }),
        "revision-owner",
      );
      assert.equal(resumed.status, 200);
      assert.equal(await publish(listingId), 409);
      assert.equal(await reviewDraft(listingId, "approve", ""), 200);
      assert.equal(await getPublicListing(listingId), null);
      assert.equal(
        (await sql`SELECT published FROM listings WHERE id = ${listingId}`)[0].published,
        false,
      );
      assert.equal(await publish(listingId), 200);
      assert.equal((await getPublicListing(listingId))?.business_name, "Revisi setelah ditarik");
      assert.equal(await unpublish(listingId, "revision-owner"), true);
      for (const field of ["asking_price", "description", "whatsapp"]) {
        const edited = await saveDraft(
          draftSchema.parse({ ...values, id: listingId, [field]: "" }),
        );
        assert.equal(edited.status, 200);
        assert.equal(await publish(listingId), 400, field);
        assert.equal(await getPublicListing(listingId), null);
      }
      assert.equal((await saveDraft(draftSchema.parse({ ...values, id: listingId }))).status, 200);
      await sql`DELETE FROM listing_photos WHERE listing_id = ${listingId}`;
      assert.equal(await publish(listingId), 400, "a withdrawn seller listing still needs a photo");
    } finally {
      if (listingId) {
        await sql`DELETE FROM listing_photos WHERE listing_id = ${listingId}`;
        await sql`DELETE FROM listing_revisions WHERE listing_id = ${listingId}`;
        await sql`DELETE FROM listings WHERE id = ${listingId}`;
      }
      await sql.end();
    }
  },
);
