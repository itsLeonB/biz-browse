import { test } from "vitest";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { getPublicComparisonListings } from "../src/server/publication.server";

test("comparison uses approved public fields and keeps owner-reported financial periods", async () => {
  const database = process.env.TEST_DATABASE_URL;
  assert.ok(database, "Set TEST_DATABASE_URL to the isolated fixture database");
  const previousDatabaseUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = database;
  const sql = postgres(database, { max: 1 });
  const publicId = randomUUID();
  const privateId = randomUUID();
  try {
    const [{ id: categoryId }] = await sql<
      { id: string }[]
    >`SELECT id::text FROM categories ORDER BY id LIMIT 1`;
    const [{ id: cityId }] = await sql<
      { id: string }[]
    >`SELECT id::text FROM cities ORDER BY id LIMIT 1`;
    await sql`INSERT INTO listings (
      id, business_name, category_id, city_id, asking_price, published,
      revenue_amount, revenue_period, revenue_meaning,
      profit_amount, profit_period, profit_meaning,
      monthly_revenue_amount, monthly_net_profit_amount, whatsapp, address
    ) VALUES
      (${publicId}, 'Warung Perbandingan Publik', ${categoryId}, ${cityId}, 125000000, true,
        30000000, 'per tahun', 'Pendapatan kotor',
        4000000, 'per bulan', 'Laba setelah biaya',
        9000000, 1000000, '628123456789', 'Alamat pribadi'),
      (${privateId}, 'Draft Perbandingan Rahasia', ${categoryId}, ${cityId}, 999000000, false,
        80000000, 'per bulan', 'Deskripsi rahasia',
        null, '', '', null, null, '628123456700', 'Alamat rahasia')`;

    const listings = await getPublicComparisonListings([publicId, privateId]);
    assert.equal(listings.length, 1);
    assert.deepEqual(
      {
        id: listings[0].id,
        business_name: listings[0].business_name,
        asking_price: listings[0].asking_price,
        monthly_revenue_amount: listings[0].monthly_revenue_amount,
        revenue_amount: listings[0].revenue_amount,
        revenue_period: listings[0].revenue_period,
        revenue_meaning: listings[0].revenue_meaning,
        profit_period: listings[0].profit_period,
        profit_meaning: listings[0].profit_meaning,
      },
      {
        id: publicId,
        business_name: "Warung Perbandingan Publik",
        asking_price: "125000000",
        monthly_revenue_amount: "9000000",
        revenue_amount: "30000000",
        revenue_period: "per tahun",
        revenue_meaning: "Pendapatan kotor",
        profit_period: "per bulan",
        profit_meaning: "Laba setelah biaya",
      },
    );
    assert.equal("whatsapp" in listings[0], false);
    assert.equal("address" in listings[0], false);
    assert.doesNotMatch(
      JSON.stringify(listings),
      /Draft Perbandingan Rahasia|Alamat pribadi|Alamat rahasia/,
    );
  } finally {
    await sql`DELETE FROM listings WHERE id IN (${publicId}::uuid, ${privateId}::uuid)`;
    await sql.end();
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabaseUrl;
  }
});
