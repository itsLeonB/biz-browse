import { test } from "vitest";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import postgres from "postgres";

const exec = promisify(execFile);
const url = process.env.TEST_DATABASE_URL;

test(
  "admin listing writes reach the public read model without changing legacy disclosures",
  { skip: !url, timeout: 30000 },
  async () => {
    assert.ok(url, "Set TEST_DATABASE_URL to an isolated PostgreSQL database");
    const env = { ...process.env, DATABASE_URL: url };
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
      { env, timeout: 15000 },
    );
    const previousUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = url;
    const sql = postgres(url, { max: 1 });
    let categoryId = "";
    let cityId = "";
    let listingId = "";
    try {
      const category = await sql`
        INSERT INTO categories (name) VALUES (${`Storage test ${randomUUID()}`}) RETURNING id`;
      categoryId = category[0].id;
      const city = await sql`
        INSERT INTO cities (name) VALUES (${`Kota uji ${randomUUID()}`}) RETURNING id`;
      cityId = city[0].id;
      const legacy = await sql`
        INSERT INTO listings (
          business_name, description, asking_price, whatsapp, category_id, city_id,
          price_includes, price_excludes, revenue_amount, revenue_period, revenue_meaning,
          profit_amount, profit_period, profit_meaning
        ) VALUES (
          'Usaha lama', 'Deskripsi lama', 120000000, '628123456789', ${category[0].id}, ${city[0].id},
          'Mesin dan stok', 'Bangunan', 24000000, 'per kuartal', 'Penjualan kotor',
          7000000, 'per tahun', 'Laba setelah biaya'
        ) RETURNING id`;
      listingId = legacy[0].id;
      assert.match(listingId, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-/);
      const photo = await sql`
        INSERT INTO listing_photos (listing_id, object_key, content_type)
        VALUES (${legacy[0].id}, gen_random_uuid(), 'image/jpeg') RETURNING id`;
      assert.match(photo[0].id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-/);
      const { draftSchema, saveDraft } = await import("../src/server/drafts.server");
      const draft = draftSchema.parse({
        id: legacy[0].id,
        business_name: "Usaha lama",
        description: "Deskripsi lama",
        asking_price: "120000000",
        whatsapp: "628123456789",
        address: "",
        category_id: String(category[0].id),
        city_id: String(city[0].id),
        price_includes: "Mesin dan stok",
        price_excludes: "Bangunan",
        revenue_amount: "24000000",
        revenue_period: "per kuartal",
        revenue_meaning: "Penjualan kotor",
        profit_amount: "7000000",
        profit_period: "per tahun",
        profit_meaning: "Laba setelah biaya",
        operating_model: "Dikelola pemilik",
        business_scale: "Satu outlet",
        district: "Kecamatan Uji",
        sale_reason: "Pindah kota",
        public_email: "pemilik@example.test",
        public_email_approved: false,
      });
      assert.deepEqual(await saveDraft(draft), { status: 200, id: legacy[0].id });
      await sql`UPDATE listings SET published = true WHERE id = ${legacy[0].id}`;
      const { getPublicListing } = await import("../src/server/publication.server");
      const listing = await getPublicListing(legacy[0].id);
      assert.ok(listing);
      assert.equal(listing.business_name, "Usaha lama");
      assert.equal(listing.price_includes, "Mesin dan stok");
      assert.equal(listing.price_excludes, "Bangunan");
      assert.equal(listing.revenue_period, "per kuartal");
      assert.equal(listing.revenue_meaning, "Penjualan kotor");
      assert.equal(listing.profit_period, "per tahun");
      assert.equal(listing.profit_meaning, "Laba setelah biaya");
      assert.equal(listing.monthly_revenue_amount, null);
      assert.equal(listing.monthly_net_profit_amount, null);
      assert.equal(listing.public_email, null);
      assert.equal(listing.operating_model, "Dikelola pemilik");
      assert.equal(listing.sale_reason, "Pindah kota");
      assert.deepEqual(listing.photos, [photo[0].id]);
      const approved = draftSchema.parse({ ...draft, public_email_approved: true });
      assert.deepEqual(await saveDraft(approved), { status: 200, id: legacy[0].id });
      const approvalTime = (
        await sql`SELECT public_email_approved_at FROM listings WHERE id = ${legacy[0].id}`
      )[0].public_email_approved_at;
      assert.ok(approvalTime instanceof Date);
      assert.equal((await getPublicListing(legacy[0].id))?.public_email, "pemilik@example.test");
      await saveDraft(approved);
      assert.equal(
        (
          await sql`SELECT public_email_approved_at FROM listings WHERE id = ${legacy[0].id}`
        )[0].public_email_approved_at.getTime(),
        approvalTime.getTime(),
      );
      await saveDraft(draftSchema.parse({ ...draft, public_email_approved: false }));
      assert.equal(
        (await sql`SELECT public_email_approved_at FROM listings WHERE id = ${legacy[0].id}`)[0]
          .public_email_approved_at,
        null,
      );
      assert.equal((await getPublicListing(legacy[0].id))?.public_email, null);
    } finally {
      try {
        if (listingId) {
          await sql`DELETE FROM listing_photos WHERE listing_id = ${listingId}`;
          await sql`DELETE FROM listings WHERE id = ${listingId}`;
        }
        if (categoryId) await sql`DELETE FROM categories WHERE id = ${categoryId}`;
        if (cityId) await sql`DELETE FROM cities WHERE id = ${cityId}`;
      } finally {
        await sql.end();
        if (previousUrl === undefined) delete process.env.DATABASE_URL;
        else process.env.DATABASE_URL = previousUrl;
      }
    }
  },
);
