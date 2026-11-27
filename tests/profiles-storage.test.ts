import { test } from "vitest";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { profile } from "../src/server/profiles.server";

test("profile changes preserve creation time and only update time when the mode changes", async () => {
  const url = process.env.TEST_DATABASE_URL;
  assert.ok(url, "Set TEST_DATABASE_URL to the isolated test database");
  const previousUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = url;
  const sql = postgres(url, { max: 1 });
  const accountId = `profile-${randomUUID()}`;
  const originalTime = new Date("2000-01-01T00:00:00.000Z");
  try {
    assert.deepEqual(await profile(accountId), { active: "buyer" });
    const [created] =
      await sql`SELECT created_at, updated_at FROM account_profiles WHERE account_id = ${accountId}`;
    assert.ok(created.created_at instanceof Date);
    assert.equal(created.created_at.getTime(), created.updated_at.getTime());
    await sql`UPDATE account_profiles SET created_at = ${originalTime}, updated_at = ${originalTime} WHERE account_id = ${accountId}`;
    assert.deepEqual(await profile(accountId, "seller"), { active: "seller" });
    const [changed] =
      await sql`SELECT created_at, updated_at FROM account_profiles WHERE account_id = ${accountId}`;
    assert.equal(changed.created_at.getTime(), originalTime.getTime());
    assert.ok(changed.updated_at.getTime() > originalTime.getTime());
    await profile(accountId);
    await profile(accountId, "seller");
    const [unchanged] =
      await sql`SELECT created_at, updated_at FROM account_profiles WHERE account_id = ${accountId}`;
    assert.equal(unchanged.created_at.getTime(), originalTime.getTime());
    assert.equal(unchanged.updated_at.getTime(), changed.updated_at.getTime());
  } finally {
    try {
      await sql`DELETE FROM account_profiles WHERE account_id = ${accountId}`;
    } finally {
      await sql.end();
      if (previousUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previousUrl;
    }
  }
});
