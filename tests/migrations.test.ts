import { test } from "vitest";
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, copyFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";

const exec = promisify(execFile);
const url = process.env.TEST_MIGRATION_DATABASE_URL;

test(
  "acquisition fields add without changing legacy identifiers, disclosures, or financial meaning",
  { skip: !url, timeout: 30000 },
  async () => {
    assert.ok(url);
    const schema = `acquisition_migration_${process.pid}_${Date.now()}`;
    const dir = await mkdtemp(join(tmpdir(), "acquisition-migration-"));
    const sql = postgres(url, { max: 1 });
    const env = { ...process.env, DATABASE_URL: url };
    const args = [
      "node_modules/node-pg-migrate/bin/node-pg-migrate.js",
      "up",
      "--migrations-dir",
      dir,
      "--schema",
      schema,
      "--create-schema",
    ];
    try {
      await copyFile("db/1794983015408_initial.sql", join(dir, "001_initial.sql"));
      await exec(process.execPath, args, { env, timeout: 10000 });
      await sql.unsafe(`SET search_path TO "${schema}"`);
      await sql.unsafe(`INSERT INTO "${schema}".categories (name) VALUES ('Kuliner')`);
      await sql.unsafe(`INSERT INTO "${schema}".cities (name) VALUES ('Bandung')`);
      const inserted = await sql.unsafe(
        `INSERT INTO "${schema}".listings (business_name, asking_price, price_includes, price_excludes, revenue_amount, revenue_period, revenue_meaning) VALUES ('Warung Lama', 125000000, 'Peralatan', 'Properti', 20000000, 'per kuartal', 'Penjualan kotor') RETURNING id`,
      );
      const legacyId = inserted[0].id;
      await copyFile(
        "db/1795769751844_acquisition-listing-details.sql",
        join(dir, "002_acquisition.sql"),
      );
      await exec(process.execPath, args, { env, timeout: 10000 });
      const row = (
        await sql.unsafe(
          `SELECT id, business_name, price_includes, price_excludes, revenue_amount::text, revenue_period, revenue_meaning, monthly_revenue_amount, public_email, public_email_approved_at FROM "${schema}".listings WHERE id = '${legacyId}'`,
        )
      )[0];
      assert.equal(row.id, legacyId);
      assert.equal(row.business_name, "Warung Lama");
      assert.equal(row.price_includes, "Peralatan");
      assert.equal(row.price_excludes, "Properti");
      assert.equal(row.revenue_amount, "20000000");
      assert.equal(row.revenue_period, "per kuartal");
      assert.equal(row.revenue_meaning, "Penjualan kotor");
      assert.equal(row.monthly_revenue_amount, null);
      assert.equal(row.public_email, "");
      assert.equal(row.public_email_approved_at, null);
      await copyFile("db/1795794139633_schema-review-followup.sql", join(dir, "003_uuidv7.sql"));
      await exec(process.execPath, args, { env, timeout: 10000 });
      const [newListing] = await sql.unsafe(
        `INSERT INTO "${schema}".listings (business_name) VALUES ('New UUID listing') RETURNING id`,
      );
      const [newPhoto] = await sql.unsafe(
        `INSERT INTO "${schema}".listing_photos (listing_id, object_key, content_type) VALUES ('${newListing.id}', uuidv7(), 'image/png') RETURNING id`,
      );
      assert.match(newListing.id, /^[0-9a-f]{8}-[0-9a-f]{4}-7/);
      assert.match(newPhoto.id, /^[0-9a-f]{8}-[0-9a-f]{4}-7/);
      assert.equal(
        (await sql.unsafe(`SELECT id FROM "${schema}".listings WHERE id = '${legacyId}'`))[0].id,
        legacyId,
      );
      await exec(process.execPath, [args[0], "down", ...args.slice(2)], { env, timeout: 10000 });
      const [restoredDefault] = await sql.unsafe(
        `INSERT INTO "${schema}".listings (business_name) VALUES ('Rollback UUID listing') RETURNING id`,
      );
      const [restoredPhotoDefault] = await sql.unsafe(
        `INSERT INTO "${schema}".listing_photos (listing_id, object_key, content_type) VALUES ('${restoredDefault.id}', uuidv7(), 'image/png') RETURNING id`,
      );
      assert.match(restoredDefault.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4/);
      assert.match(restoredPhotoDefault.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4/);
      assert.equal(
        (
          await sql.unsafe(`SELECT id FROM "${schema}".listing_photos WHERE id = '${newPhoto.id}'`)
        )[0].id,
        newPhoto.id,
      );
      await exec(
        process.execPath,
        [
          "node_modules/node-pg-migrate/bin/node-pg-migrate.js",
          "down",
          "--migrations-dir",
          dir,
          "--schema",
          schema,
        ],
        { env, timeout: 10000 },
      );
    } finally {
      await sql.unsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await sql.end();
      await rm(dir, { recursive: true, force: true });
    }
  },
);

test(
  "seller ownership migration leaves legacy listings unowned and reverses on an isolated schema",
  { skip: !url, timeout: 30000 },
  async () => {
    assert.ok(url);
    const schema = `seller_ownership_${process.pid}_${Date.now()}`;
    const dir = await mkdtemp(join(tmpdir(), "seller-ownership-migration-"));
    const sql = postgres(url, { max: 1 });
    const env = { ...process.env, DATABASE_URL: url };
    const args = [
      "node_modules/node-pg-migrate/bin/node-pg-migrate.js",
      "up",
      "--migrations-dir",
      dir,
      "--schema",
      schema,
      "--create-schema",
    ];
    try {
      await copyFile("db/1794983015408_initial.sql", join(dir, "001_initial.sql"));
      await exec(process.execPath, args, { env, timeout: 10000 });
      const legacy = await sql.unsafe(
        `INSERT INTO "${schema}".listings (business_name) VALUES ('Legacy admin listing') RETURNING id`,
      );
      await copyFile("db/1795771800000_seller-draft-ownership.sql", join(dir, "002_owner.sql"));
      await exec(process.execPath, args, { env, timeout: 10000 });
      const owner = await sql.unsafe(
        `SELECT owner_user_id FROM "${schema}".listings WHERE id = '${legacy[0].id}'`,
      );
      assert.equal(owner[0].owner_user_id, null);
      await sql.unsafe(
        `UPDATE "${schema}".listings SET owner_user_id = 'seller-test' WHERE id = '${legacy[0].id}'`,
      );
      await exec(process.execPath, [args[0], "down", ...args.slice(2)], { env, timeout: 10000 });
      const column = await sql.unsafe(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = '${schema}' AND table_name = 'listings' AND column_name = 'owner_user_id'`,
      );
      assert.equal(column.length, 0);
    } finally {
      await sql.unsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await sql.end();
      await rm(dir, { recursive: true, force: true });
    }
  },
);

test(
  "seller review migration preserves legacy listing publication and reverses without data loss",
  { skip: !url, timeout: 30000 },
  async () => {
    assert.ok(url);
    const schema = `seller_review_migration_${process.pid}_${Date.now()}`;
    const dir = await mkdtemp(join(tmpdir(), "seller-review-migration-"));
    const sql = postgres(url, { max: 1 });
    const env = { ...process.env, DATABASE_URL: url };
    const args = [
      "node_modules/node-pg-migrate/bin/node-pg-migrate.js",
      "up",
      "--migrations-dir",
      dir,
      "--schema",
      schema,
      "--create-schema",
    ];
    try {
      const migrations = [
        "1794983015408_initial.sql",
        "1795769751844_acquisition-listing-details.sql",
        "1795771800000_seller-draft-ownership.sql",
        "1795777375510_seller-submission-review.sql",
      ];
      for (const [index, file] of migrations.slice(0, 3).entries())
        await copyFile(`db/${file}`, join(dir, `${String(index + 1).padStart(3, "0")}_${file}`));
      await exec(process.execPath, args, { env, timeout: 15000 });
      const legacy = await sql.unsafe(
        `INSERT INTO "${schema}".listings (business_name, published) VALUES ('Legacy public listing', true), ('Legacy draft', false) RETURNING id, business_name`,
      );
      await copyFile(`db/${migrations[3]}`, join(dir, `004_${migrations[3]}`));
      await exec(process.execPath, args, { env, timeout: 15000 });
      const states = await sql.unsafe(
        `SELECT business_name, review_status, owner_user_id FROM "${schema}".listings ORDER BY business_name`,
      );
      assert.deepEqual(
        states.map((row) => [row.business_name, row.review_status, row.owner_user_id]),
        [
          ["Legacy draft", "draft", null],
          ["Legacy public listing", "published", null],
        ],
      );
      await exec(process.execPath, [args[0], "down", ...args.slice(2)], { env, timeout: 15000 });
      assert.equal(
        (
          await sql.unsafe(
            `SELECT count(*)::int AS count FROM "${schema}".listings WHERE id IN ('${legacy[0].id}', '${legacy[1].id}')`,
          )
        )[0].count,
        2,
      );
      assert.equal(
        (
          await sql.unsafe(
            `SELECT column_name FROM information_schema.columns WHERE table_schema = '${schema}' AND table_name = 'listings' AND column_name = 'review_status'`,
          )
        ).length,
        0,
      );
    } finally {
      await sql.unsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await sql.end();
      await rm(dir, { recursive: true, force: true });
    }
  },
);

test(
  "published revision storage preserves legacy listings and rolls back on an isolated schema",
  { skip: !url, timeout: 30000 },
  async () => {
    assert.ok(url);
    const schema = `published_revision_migration_${process.pid}_${Date.now()}`;
    const dir = await mkdtemp(join(tmpdir(), "published-revision-migration-"));
    const sql = postgres(url, { max: 1 });
    const env = { ...process.env, DATABASE_URL: url };
    const args = [
      "node_modules/node-pg-migrate/bin/node-pg-migrate.js",
      "up",
      "--migrations-dir",
      dir,
      "--schema",
      schema,
      "--create-schema",
    ];
    try {
      const migrationFiles = [
        "1794983015408_initial.sql",
        "1795769751844_acquisition-listing-details.sql",
        "1795771800000_seller-draft-ownership.sql",
        "1795777375510_seller-submission-review.sql",
        "1795779368624_published-listing-revisions.sql",
      ];
      for (const [index, file] of migrationFiles.slice(0, 4).entries())
        await copyFile(`db/${file}`, join(dir, `${String(index + 1).padStart(3, "0")}_${file}`));
      await exec(process.execPath, args, { env, timeout: 15000 });
      const legacy = await sql.unsafe(
        `INSERT INTO "${schema}".listings (business_name, published, price_excludes, revenue_period, revenue_meaning) VALUES ('Legacy public listing', true, 'Properti', 'per kuartal', 'Penjualan kotor') RETURNING id`,
      );
      await copyFile(`db/${migrationFiles[4]}`, join(dir, `005_${migrationFiles[4]}`));
      await exec(process.execPath, args, { env, timeout: 15000 });
      const values = await sql.unsafe(
        `SELECT id, owner_user_id, publication_version, price_excludes, revenue_period, revenue_meaning FROM "${schema}".listings WHERE id = '${legacy[0].id}'`,
      );
      assert.deepEqual(
        [
          values[0].id,
          values[0].owner_user_id,
          values[0].publication_version,
          values[0].price_excludes,
          values[0].revenue_period,
          values[0].revenue_meaning,
        ],
        [legacy[0].id, null, "0", "Properti", "per kuartal", "Penjualan kotor"],
      );
      await exec(process.execPath, [args[0], "down", ...args.slice(2)], { env, timeout: 15000 });
      assert.equal(
        (
          await sql.unsafe(
            `SELECT column_name FROM information_schema.columns WHERE table_schema = '${schema}' AND table_name = 'listings' AND column_name = 'publication_version'`,
          )
        ).length,
        0,
      );
      assert.equal(
        (
          await sql.unsafe(
            `SELECT table_name FROM information_schema.tables WHERE table_schema = '${schema}' AND table_name IN ('listing_revisions', 'listing_revision_photos')`,
          )
        ).length,
        0,
      );
      assert.equal(
        (await sql.unsafe(`SELECT id FROM "${schema}".listings WHERE id = '${legacy[0].id}'`))
          .length,
        1,
      );
    } finally {
      await sql.unsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await sql.end();
      await rm(dir, { recursive: true, force: true });
    }
  },
);

test(
  "migrations install once, roll back failures, and reject concurrent runs",
  { skip: !url, timeout: 30000 },
  async () => {
    assert.ok(url, "Set TEST_MIGRATION_DATABASE_URL to an isolated database");
    const schema = `migration_test_${process.pid}_${Date.now()}`;
    const dir = await mkdtemp(join(tmpdir(), "migrations-"));
    const sql = postgres(url, { max: 1 });
    const args = [
      "node_modules/node-pg-migrate/bin/node-pg-migrate.js",
      "up",
      "--migrations-dir",
      dir,
      "--schema",
      schema,
      "--create-schema",
    ];
    const env = { ...process.env, DATABASE_URL: url };
    const migrate = () => exec(process.execPath, args, { env, timeout: 10000 });
    try {
      await copyFile("db/1794983015408_initial.sql", join(dir, "001_initial.sql"));
      await migrate();
      await migrate();
      assert.equal(
        (await sql.unsafe(`SELECT count(*)::int AS n FROM "${schema}".pgmigrations`))[0].n,
        1,
      );
      assert.equal(
        (
          await sql.unsafe(
            `SELECT published, price_includes, price_excludes FROM "${schema}".listings LIMIT 0`,
          )
        ).count,
        0,
      );
      await copyFile("db/1795769630011_account-profiles.sql", join(dir, "002_profiles.sql"));
      await migrate();
      await sql.unsafe(
        `INSERT INTO "${schema}".account_profiles (account_id) VALUES ('account-a'), ('account-b')`,
      );
      const profileTimes = (
        await sql.unsafe(
          `SELECT created_at, updated_at FROM "${schema}".account_profiles WHERE account_id = 'account-a'`,
        )
      )[0];
      await sql.unsafe(
        `UPDATE "${schema}".account_profiles SET active_profile = 'seller', updated_at = now() WHERE account_id = 'account-a'`,
      );
      const updatedProfileTimes = (
        await sql.unsafe(
          `SELECT created_at, updated_at FROM "${schema}".account_profiles WHERE account_id = 'account-a'`,
        )
      )[0];
      assert.equal(updatedProfileTimes.created_at.getTime(), profileTimes.created_at.getTime());
      assert.ok(updatedProfileTimes.updated_at.getTime() >= profileTimes.updated_at.getTime());
      assert.deepEqual(
        (
          await sql.unsafe(
            `SELECT account_id, active_profile FROM "${schema}".account_profiles ORDER BY account_id`,
          )
        ).map((row) => [row.account_id, row.active_profile]),
        [
          ["account-a", "seller"],
          ["account-b", "buyer"],
        ],
      );
      await exec(process.execPath, [args[0], "down", ...args.slice(2)], { env });
      await rm(join(dir, "002_profiles.sql"));
      await writeFile(
        join(dir, "002_failure.sql"),
        "CREATE TABLE rolled_back (id int); SELECT 1 / 0;\n",
      );
      await assert.rejects(migrate());
      assert.equal(
        (await sql`SELECT to_regclass(${schema + ".rolled_back"}) AS name`)[0].name,
        null,
      );
      assert.equal(
        (await sql.unsafe(`SELECT count(*)::int AS n FROM "${schema}".pgmigrations`))[0].n,
        1,
      );
      await writeFile(
        join(dir, "002_failure.sql"),
        `-- Up Migration\nSELECT pg_advisory_xact_lock(1714, ${process.pid});\n-- Down Migration\nSELECT 1;\n`,
      );
      await sql`SELECT pg_advisory_lock(1714, ${process.pid})`;
      let firstExit;
      try {
        const first = spawn(process.execPath, args, { env, stdio: "ignore", timeout: 15000 });
        firstExit = new Promise((resolve) => first.on("close", resolve));
        let waiting = false;
        for (let i = 0; i < 200 && !waiting; i++) {
          await new Promise((resolve) => setTimeout(resolve, 50));
          waiting = (
            await sql`SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND database = (SELECT oid FROM pg_database WHERE datname = current_database()) AND classid = 1714 AND objid = ${process.pid} AND objsubid = 2 AND NOT granted) AS waiting`
          )[0].waiting;
        }
        assert.ok(waiting, "first migration reached the barrier");
        await assert.rejects(migrate(), /Another migration is already running/);
      } finally {
        await sql`SELECT pg_advisory_unlock(1714, ${process.pid})`;
        if (firstExit) await firstExit;
      }
      assert.equal(await firstExit, 0);
      assert.equal(
        (await sql.unsafe(`SELECT count(*)::int AS n FROM "${schema}".pgmigrations`))[0].n,
        2,
      );
      await exec(process.execPath, [args[0], "down", ...args.slice(2)], { env });
      await exec(process.execPath, [args[0], "down", ...args.slice(2)], { env });
      for (const table of [
        "categories",
        "cities",
        "listings",
        "listing_photos",
        "pending_photo_deletions",
      ]) {
        assert.equal(
          (await sql`SELECT to_regclass(${schema + "." + table}) AS name`)[0].name,
          null,
        );
      }
      assert.equal(
        (await sql.unsafe(`SELECT count(*)::int AS n FROM "${schema}".pgmigrations`))[0].n,
        0,
      );
    } finally {
      await sql.unsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await sql.end();
      await rm(dir, { recursive: true, force: true });
    }
  },
);
