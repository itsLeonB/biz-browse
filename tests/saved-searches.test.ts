import { test } from "vitest";
import assert from "node:assert/strict";
import postgres from "postgres";
import { removeSavedSearch, saveSearch, savedSearches } from "../src/server/saved-searches.server";

const url = process.env.TEST_DATABASE_URL;
test("named searches persist only for their account and can be removed", async () => {
  assert.ok(url, "Set TEST_DATABASE_URL to the isolated fixture database");
  process.env.DATABASE_URL = url;
  const criteria = { q: "warung", category: ["2"], city: ["2"], sort: "price-asc", view: "list" };
  const inserted = await saveSearch("saved-search-test-a", "Warung Bandung", criteria);
  assert.ok(inserted);
  assert.match(inserted.id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-/);
  assert.deepEqual(inserted.criteria, {
    q: "warung",
    category: ["2"],
    city: ["2"],
    operatingModel: [],
    scale: [],
    minPrice: "",
    maxPrice: "",
    minRevenue: "",
    maxRevenue: "",
    minProfit: "",
    maxProfit: "",
    minAge: "",
    maxAge: "",
    sort: "price-asc",
    view: "list",
  });
  assert.equal((await savedSearches("saved-search-test-b")).length, 0);
  assert.equal(await removeSavedSearch("saved-search-test-b", inserted.id), false);
  assert.equal((await savedSearches("saved-search-test-a")).length, 1);
  assert.equal(await saveSearch("saved-search-test-a", "  ", criteria), null);
  assert.equal(
    await saveSearch("saved-search-test-a", "Unsupported", {
      ...criteria,
      offerType: "asset-sale",
    }),
    null,
  );
  assert.equal(await removeSavedSearch("saved-search-test-a", inserted.id), true);
  assert.equal((await savedSearches("saved-search-test-a")).length, 0);
  const sql = postgres(url, { max: 1 });
  try {
    await sql`DELETE FROM account_saved_searches WHERE account_id LIKE 'saved-search-test-%'`;
  } finally {
    await sql.end();
  }
});
