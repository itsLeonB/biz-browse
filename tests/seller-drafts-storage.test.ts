import { test } from "vitest";
import assert from "node:assert/strict";
import postgres from "postgres";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);

const url = process.env.TEST_DATABASE_URL;

test(
  "seller drafts stay owned by their creator and survive a fresh read",
  { skip: !url, timeout: 30000 },
  async () => {
    assert.ok(url, "Set TEST_DATABASE_URL to an isolated PostgreSQL database");
    const sql = postgres(url, { max: 1 });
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
        await sql`INSERT INTO categories (name) VALUES ('Seller draft test') ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id`;
      const cities =
        await sql`INSERT INTO cities (name) VALUES ('Kota seller test') ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id`;
      const { draftSchema, getDrafts, saveDraft } = await import("../src/server/drafts.server");
      const draft = draftSchema.parse({
        id: "",
        business_name: "Warung milik seller",
        description: "Usaha berjalan",
        asking_price: "100000000",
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
        price_includes: "Peralatan",
        price_excludes: "",
        public_email: "",
        public_email_approved: false,
      });
      const first = await saveDraft(draft, "seller-one");
      assert.equal(first.status, 200);
      if (first.status !== 200) return;
      const own = await getDrafts("seller-one");
      const other = await getDrafts("seller-two");
      assert.equal(
        own.listings.some((row) => row.id === first.id),
        true,
      );
      assert.equal(
        other.listings.some((row) => row.id === first.id),
        false,
      );
      assert.deepEqual(
        await saveDraft({ ...draft, id: first.id, business_name: "Taken over" }, "seller-two"),
        { status: 404 },
      );
      const reopened = await getDrafts("seller-one");
      assert.equal(
        reopened.listings.find((row) => row.id === first.id)?.business_name,
        "Warung milik seller",
      );
      const legacy =
        await sql`INSERT INTO listings (business_name) VALUES ('Legacy admin draft') RETURNING id, owner_user_id`;
      assert.equal(legacy[0].owner_user_id, null);
      assert.equal(
        (await getDrafts("seller-one")).listings.some((row) => row.id === legacy[0].id),
        false,
      );
      await sql`DELETE FROM listings WHERE id IN (${first.id}, ${legacy[0].id})`;
    } finally {
      await sql.end();
    }
  },
);
