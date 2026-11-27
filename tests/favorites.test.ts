import { test } from "vitest";
import assert from "node:assert/strict";
import postgres from "postgres";
import { favorites, setFavorite } from "../src/server/favorites.server";

const url = process.env.TEST_FAVORITES_DATABASE_URL;

test(
  "favorites persist by account and hide unpublished listing content",
  { skip: !url },
  async () => {
    assert.ok(url);
    process.env.DATABASE_URL = url;
    const id = "10000000-0000-4000-8000-000000000001";
    await setFavorite("favorite-test-a", id, true);
    await setFavorite("favorite-test-a", id, true);
    assert.equal((await favorites("favorite-test-a"))[0].business_name, "Warung Mawar Uji");
    assert.equal((await favorites("favorite-test-b")).length, 0);
    await setFavorite("favorite-test-b", id, false);
    assert.equal((await favorites("favorite-test-a")).length, 1);
    const sql = postgres(url, { max: 1 });
    try {
      await sql`UPDATE listings SET published = false WHERE id = ${id}`;
      const hidden = (await favorites("favorite-test-a"))[0];
      assert.equal(hidden.business_name, null);
      assert.equal(hidden.photo, null);
      assert.equal(await setFavorite("favorite-test-b", id, true), false);
    } finally {
      await sql`UPDATE listings SET published = true WHERE id = ${id}`;
      await sql.end();
    }
    await setFavorite("favorite-test-a", id, false);
    await setFavorite("favorite-test-a", id, false);
    assert.equal((await favorites("favorite-test-a")).length, 0);
  },
);
