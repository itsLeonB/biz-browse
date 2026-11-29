import { test } from "vitest";
import assert from "node:assert/strict";
import postgres from "postgres";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);
const url = process.env.TEST_DATABASE_URL;

test(
  "seller submission stays private until an admin approves the complete draft",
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
        await sql`INSERT INTO categories (name) VALUES ('Submission test') ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id`;
      const cities =
        await sql`INSERT INTO cities (name) VALUES ('Kota submission test') ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id`;
      const { draftSchema, getDrafts, saveDraft, submitDraft, reviewDraft } =
        await import("../src/server/drafts.server");
      const { getPublicListing } = await import("../src/server/publication.server");
      const draft = draftSchema.parse({
        id: "",
        business_name: "Penawaran tertunda",
        description: "Bisnis berjalan",
        price_includes: "Peralatan",
        price_excludes: "",
        asking_price: "0",
        whatsapp: "628123456789",
        address: "",
        category_id: String(categories[0].id),
        city_id: String(cities[0].id),
        revenue_amount: "",
        revenue_period: "",
        revenue_meaning: "",
        profit_amount: "",
        profit_period: "",
        profit_meaning: "",
        operating_model: "Dikelola pemilik",
        business_scale: "Satu outlet",
        district: "Coblong",
        sale_reason: "Pindah kota",
        business_age_years: "4",
        staff_count: "2",
        monthly_revenue_amount: "",
        monthly_net_profit_amount: "",
        public_email: "",
        public_email_approved: false,
      });
      const saved = await saveDraft(draft, "submission-seller");
      assert.equal(saved.status, 200);
      if (saved.status !== 200) return;
      listingId = saved.id;
      assert.deepEqual(await submitDraft(listingId, "submission-seller"), { status: 400 });
      assert.equal(await getPublicListing(listingId), null);
      const photos =
        await sql`INSERT INTO listing_photos (listing_id, object_key, content_type) VALUES (${listingId}, ${crypto.randomUUID()}, 'image/png') RETURNING id`;
      assert.deepEqual(await submitDraft(listingId, "someone-else"), { status: 404 });
      assert.deepEqual(await submitDraft(listingId, "submission-seller"), { status: 200 });
      assert.deepEqual(await submitDraft(listingId, "submission-seller"), { status: 409 });
      const hidden =
        await sql`SELECT published, review_status FROM listings WHERE id = ${listingId}`;
      assert.equal(hidden[0].published, false);
      assert.equal(hidden[0].review_status, "pending");
      assert.equal(await getPublicListing(listingId), null);
      const firstToken = (await getDrafts("submission-seller")).listings.find(
        (row) => row.id === listingId,
      )?.submission_token;
      assert.equal(typeof firstToken, "string");
      assert.equal(await reviewDraft(listingId, "return", "", firstToken), 400);
      assert.equal(
        await reviewDraft(listingId, "return", "Tambahkan rincian aset.", firstToken),
        200,
      );
      const returned =
        await sql`SELECT published, review_status, review_reason FROM listings WHERE id = ${listingId}`;
      assert.equal(returned[0].published, false);
      assert.equal(returned[0].review_status, "returned");
      assert.equal(returned[0].review_reason, "Tambahkan rincian aset.");
      assert.deepEqual(await submitDraft(listingId, "submission-seller"), { status: 200 });
      assert.equal(await reviewDraft(listingId, "approve", "", firstToken), 409);
      const secondToken = (await getDrafts("submission-seller")).listings.find(
        (row) => row.id === listingId,
      )?.submission_token;
      assert.notEqual(secondToken, firstToken);
      assert.equal(await reviewDraft(listingId, "approve", "", secondToken), 200);
      const approved =
        await sql`SELECT published, review_status FROM listings WHERE id = ${listingId}`;
      assert.equal(approved[0].published, true);
      assert.equal(approved[0].review_status, "published");
      const publicListing = await getPublicListing(listingId);
      assert.equal(publicListing?.business_name, "Penawaran tertunda");
      assert.equal(publicListing?.asking_price, "0");
      assert.equal(await reviewDraft(listingId, "approve", "", secondToken), 409);
      assert.equal(
        (await sql`SELECT id FROM listings WHERE id = ${listingId} AND published`).length,
        1,
      );
      assert.ok(photos.length);
    } finally {
      if (listingId) {
        await sql`DELETE FROM listing_photos WHERE listing_id = ${listingId}`;
        await sql`DELETE FROM listings WHERE id = ${listingId}`;
      }
      await sql.end();
    }
  },
);
