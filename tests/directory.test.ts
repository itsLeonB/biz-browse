import { test } from "vitest";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import postgres from "postgres";

const base = process.env.TEST_BASE_URL;
assert.ok(base, "Set TEST_BASE_URL to the isolated test app; see README.md");

test(
  "directory shows only public listing cards and filters them on the server",
  { timeout: 20_000 },
  async () => {
    const cases: [string, string[]][] = [
      ["", ["Warung Mawar Uji", "Salon Melati Uji"]],
      ["?category=2", ["Warung Mawar Uji"]],
      ["?q=Warung&category=&city=", ["Warung Mawar Uji"]],
      ["?category=&category=02&city=002", ["Warung Mawar Uji"]],
      ["?city=3", ["Salon Melati Uji"]],
      ["?minPrice=150000000", ["Salon Melati Uji"]],
      ["?maxPrice=100000000", ["Warung Mawar Uji"]],
      ["?maxPrice=999999999999999999", ["Warung Mawar Uji", "Salon Melati Uji"]],
      ["?category=2&city=2&minPrice=100000000&maxPrice=100000000", ["Warung Mawar Uji"]],
      ["?category=2&city=3", []],
    ];
    for (const [query, expected] of cases) {
      const response: Response = await fetch(`${base}/explore${query}`);
      assert.equal(response.status, 200, query);
      const html = await response.text();
      for (const name of ["Warung Mawar Uji", "Salon Melati Uji"]) {
        assert.equal(html.includes(name), expected.includes(name), `${query}: ${name}`);
      }
      assert.doesNotMatch(
        html,
        /Warung Draf Rahasia|Warung Ditarik Rahasia|Alamat rahasia|Deskripsi rahasia|62812345670|30000000-0000/,
      );
      if (!expected.length) assert.match(html, /tidak ada bisnis/i);
    }
    const html = await (await fetch(`${base}/explore`)).text();
    assert.match(html, /Kuliner Uji/);
    assert.match(html, /Bandung Uji/);
    assert.match(html, /100\.000\.000/);
    assert.match(html, /\/api\/photos\/20000000-0000-4000-8000-000000000001/);
    assert.match(html, /\/listings\/10000000-0000-4000-8000-000000000001/);
  },
);

test(
  "directory reads current published data without rebuilding",
  {
    skip: !process.env.TEST_DATABASE_URL,
  },
  async () => {
    const database = process.env.TEST_DATABASE_URL;
    assert.ok(database, "Set TEST_DATABASE_URL to the isolated fixture database");
    const sql = postgres(database, { max: 1 });
    const id = randomUUID();
    const before = `Warung Lama ${id}`;
    const after = `Warung Baru ${id}`;
    try {
      await sql`INSERT INTO listings (id, business_name, category_id, city_id, asking_price, published) VALUES (${id}, ${before}, 2, 2, 100000000, true)`;
      assert.ok((await (await fetch(`${base}/explore`)).text()).includes(before));
      await sql`UPDATE listings SET business_name = ${after} WHERE id = ${id}`;
      const html = await (await fetch(`${base}/explore`)).text();
      assert.ok(html.includes(after));
      assert.ok(!html.includes(before));
    } finally {
      try {
        await sql`DELETE FROM listings WHERE id = ${id}`;
      } finally {
        await sql.end();
      }
    }
  },
);

test("public comparison returns approved listing fields only and omits unavailable listings", async () => {
  const published = "10000000-0000-4000-8000-000000000001";
  const unpublished = "10000000-0000-4000-8000-000000000003";
  const response = await fetch(`${base}/api/comparison?ids=${published},${unpublished}`);
  assert.equal(response.status, 200);
  const result = (await response.json()) as { listings: Record<string, unknown>[] };
  assert.equal(result.listings.length, 1);
  assert.equal(result.listings[0].id, published);
  assert.equal(result.listings[0].business_name, "Warung Mawar Uji");
  assert.equal(result.listings[0].monthly_revenue_amount, null);
  assert.equal(result.listings[0].revenue_period, "");
  assert.equal("whatsapp" in result.listings[0], false);
  assert.equal("photos" in result.listings[0], false);
  assert.doesNotMatch(
    JSON.stringify(result),
    /Warung Draf Rahasia|Warung Ditarik Rahasia|Alamat rahasia|Deskripsi rahasia/,
  );
  assert.equal((await fetch(`${base}/api/comparison?ids=${published},${published}`)).status, 400);
  assert.equal((await fetch(`${base}/api/comparison?ids=${published},bad`)).status, 400);
  assert.equal(
    (await fetch(`${base}/api/comparison?ids=${published},${published},${published},${published}`))
      .status,
    400,
  );
});

test(
  "acquisition search filters and sort use published stored listing data",
  { skip: !process.env.TEST_DATABASE_URL },
  async () => {
    const database = process.env.TEST_DATABASE_URL;
    assert.ok(database, "Set TEST_DATABASE_URL to the isolated fixture database");
    const sql = postgres(database, { max: 1 });
    const idA = randomUUID();
    const idB = randomUUID();
    const idLegacy = randomUUID();
    try {
      await sql`
        INSERT INTO listings (
          id, business_name, description, asking_price, whatsapp, category_id, city_id,
          published, operating_model, business_scale, district, business_age_years,
          staff_count, monthly_revenue_amount, monthly_net_profit_amount,
          revenue_amount, revenue_period, revenue_meaning
        ) VALUES
          (${idA}, 'Kedai Uji Alpha', 'Kopi spesial', 300000000, '628111111111', 2, 2,
            true, 'Offline', 'Mikro', 'Bandung Utara', 5, 4, 80000000, 12000000, NULL, '', ''),
          (${idB}, 'Kedai Uji Beta', 'Kopi dan roti', 200000000, '628222222222', 2, 2,
            true, 'Hybrid', 'Menengah', 'Bandung Selatan', 8, 7, 120000000, 25000000, NULL, '', ''),
          (${idLegacy}, 'Usaha Data Periode Lama', 'Catatan lama', 400000000, '628333333333', 2, 2,
            true, '', '', '', NULL, NULL, NULL, NULL, 500000000, 'annual', 'annual')
      `;

      const filtered = await fetch(
        `${base}/explore?q=roti&category=2&city=2&operatingModel=Hybrid&scale=Menengah&minRevenue=100000000&minProfit=20000000&minAge=7`,
      );
      assert.equal(filtered.status, 200);
      const filteredHtml = await filtered.text();
      assert.match(filteredHtml, /Kedai Uji Beta/);
      assert.doesNotMatch(filteredHtml, /Kedai Uji Alpha/);

      const monthlyOnly = await (await fetch(`${base}/explore?minRevenue=1`)).text();
      assert.doesNotMatch(monthlyOnly, /Usaha Data Periode Lama/);

      const sorted = await (await fetch(`${base}/explore?sort=price-asc`)).text();
      const sortedNames = [
        "Warung Mawar Uji",
        "Kedai Uji Beta",
        "Salon Melati Uji",
        "Kedai Uji Alpha",
      ].map((name) => sorted.indexOf(name));
      assert.ok(sortedNames.every((position) => position >= 0));
      assert.deepEqual(
        sortedNames,
        [...sortedNames].sort((a, b) => a - b),
      );
    } finally {
      try {
        await sql`DELETE FROM listings WHERE id IN (${idA}, ${idB}, ${idLegacy})`;
      } finally {
        await sql.end();
      }
    }
  },
);

test("invalid filters keep their URL and render recovery instead of redirecting", async () => {
  for (const query of [
    "?category=abc",
    "?city=-1",
    "?minPrice=-1",
    "?maxPrice=1000000000000000000",
    "?category=9223372036854775807",
  ]) {
    const response: Response = await fetch(`${base}/explore${query}`, { redirect: "manual" });
    assert.equal(
      response.status,
      200,
      `${query}; unexpected redirect to ${response.headers.get("location")}`,
    );
    assert.equal(new URL(response.url).search, query);
    const html = await response.text();
    assert.match(html, /Filter tidak valid/i, query);
    assert.doesNotMatch(html, /Warung Mawar Uji|Salon Melati Uji/, query);
  }
});
