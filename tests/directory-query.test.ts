import { test } from "vitest";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { getDirectory, validDirectoryReferences } from "../src/server/directory.server";

test(
  "public acquisition query filters stored fields, sorts prices, and keeps legacy periods separate",
  { skip: !process.env.TEST_DATABASE_URL },
  async () => {
    const database = process.env.TEST_DATABASE_URL;
    assert.ok(database, "Set TEST_DATABASE_URL to the isolated fixture database");
    const previousUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = database;
    const sql = postgres(database, { max: 1 });
    const alpha = randomUUID();
    const beta = randomUUID();
    const legacy = randomUUID();
    const draft = randomUUID();
    const literal = randomUUID();
    const retired = randomUUID();
    let categoryId = "";
    let cityId = "";
    try {
      const city =
        await sql`INSERT INTO cities (name) VALUES (${`Empty city ${randomUUID()}`}) RETURNING id::text`;
      cityId = city[0].id;
      await sql`INSERT INTO listings (id, business_name, category_id, city_id, asking_price, published) VALUES (${retired}, 'Retired city listing', 2, ${cityId}, 1, true)`;
      assert.equal((await getDirectory({ city: [cityId] }))?.listings.length, 1);
      await sql`UPDATE listings SET published = false WHERE id = ${retired}`;
      const emptyCity = await getDirectory({ city: [`00${cityId}`] });
      assert.equal(emptyCity?.listings.length, 0);
      assert.ok(emptyCity?.cities.some((item) => item.id === cityId));
      assert.equal(await validDirectoryReferences({ city: [cityId] }), true);
      assert.equal(await validDirectoryReferences({ city: ["9223372036854775807"] }), false);
      const category = await sql`
        INSERT INTO categories (name) VALUES (${`Query test ${randomUUID()}`}) RETURNING id`;
      categoryId = category[0].id;
      await sql`
        INSERT INTO listings (
          id, business_name, description, asking_price, whatsapp, category_id, city_id,
          published, operating_model, business_scale, district, business_age_years,
          monthly_revenue_amount, monthly_net_profit_amount,
          revenue_amount, revenue_period, revenue_meaning
        ) VALUES
          (${alpha}, 'Kedai Uji Alpha', 'Kopi spesial', 300000000, '628111111111', ${categoryId}, 2,
            true, 'Offline', 'Mikro', 'Bandung Utara', 5, 80000000, 12000000, NULL, '', ''),
          (${beta}, 'Kedai Uji Beta', 'Kopi dan roti', 200000000, '628222222222', ${categoryId}, 2,
            true, 'Hybrid', 'Menengah', 'Bandung Selatan', 8, 120000000, 25000000, NULL, '', ''),
          (${legacy}, 'Usaha Periode Lama', 'Catatan lama', 400000000, '628333333333', ${categoryId}, 2,
            true, '', '', '', NULL, NULL, NULL, 500000000, 'annual', 'annual'),
          (${draft}, 'Draf Tidak Publik', 'Roti rahasia', 100000000, '628444444444', ${categoryId}, 2,
            false, 'Hybrid', 'Menengah', 'Bandung', 10, 900000000, 90000000, NULL, '', ''),
          (${literal}, 'Model Literal Uji', '', 1, '628444444444', ${categoryId}, 2,
            true, '["Hybrid"]', ${"x".repeat(81)}, '', NULL, NULL, NULL, NULL, '', '')
      `;

      const exactLabels = await getDirectory({
        category: [categoryId],
        operatingModel: ['["Hybrid"]'],
        scale: ["x".repeat(81)],
      });
      assert.deepEqual(
        exactLabels?.listings.map((listing) => listing.business_name),
        ["Model Literal Uji"],
      );
      assert.ok(exactLabels?.operatingModels.includes('["Hybrid"]'));
      assert.ok(exactLabels?.scales.includes("x".repeat(81)));
      const filtered = await getDirectory({
        q: "roti",
        category: [categoryId],
        city: ["2"],
        operatingModel: ["Hybrid"],
        scale: ["Menengah"],
        minRevenue: "100000000",
        minProfit: "20000000",
        minAge: "7",
      });
      assert.deepEqual(
        filtered?.listings.map((listing) => listing.business_name),
        ["Kedai Uji Beta"],
      );

      const priceOrder = await getDirectory({ category: [categoryId], sort: "price-asc" });
      const names = priceOrder?.listings.map((listing) => listing.business_name) ?? [];
      assert.deepEqual(names, [
        "Model Literal Uji",
        "Kedai Uji Beta",
        "Kedai Uji Alpha",
        "Usaha Periode Lama",
      ]);

      const monthlyOnly = await getDirectory({ category: [categoryId], minRevenue: "1" });
      assert.deepEqual(
        monthlyOnly?.listings.map((listing) => listing.business_name),
        ["Kedai Uji Alpha", "Kedai Uji Beta"],
      );
      assert.equal((await getDirectory({ operatingModel: ["Aset"] }))?.listings.length, 0);
    } finally {
      try {
        await sql`DELETE FROM listings WHERE id IN (${alpha}, ${beta}, ${legacy}, ${draft}, ${literal}, ${retired})`;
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
