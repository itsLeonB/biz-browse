import postgres from "postgres";
import { directorySearchSchema } from "../lib/directory-search";

export async function savedSearches(accountId: string) {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  const sql = postgres(process.env.DATABASE_URL, { max: 1 });
  try {
    const rows = await sql<{ id: string; name: string; criteria: unknown }[]>`
      SELECT id::text, name, criteria FROM account_saved_searches
      WHERE account_id = ${accountId} ORDER BY created_at DESC, id`;
    return rows.map((row) => ({
      ...row,
      criteria: directorySearchSchema.safeParse(row.criteria).data ?? null,
    }));
  } finally {
    await sql.end();
  }
}

export async function saveSearch(accountId: string, name: string, criteria: unknown) {
  const parsed = directorySearchSchema.safeParse(criteria);
  const cleanName = name.trim();
  if (!parsed.success || cleanName.length < 1 || cleanName.length > 80) return null;
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  const sql = postgres(process.env.DATABASE_URL, { max: 1 });
  try {
    const [row] = await sql<{ id: string; name: string; criteria: unknown }[]>`
      INSERT INTO account_saved_searches (account_id, name, criteria)
      VALUES (${accountId}, ${cleanName}, ${sql.json(parsed.data)})
      RETURNING id::text, name, criteria`;
    return row;
  } finally {
    await sql.end();
  }
}

export async function removeSavedSearch(accountId: string, id: string) {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  const sql = postgres(process.env.DATABASE_URL, { max: 1 });
  try {
    const rows =
      await sql`DELETE FROM account_saved_searches WHERE account_id = ${accountId} AND id = ${id}::uuid RETURNING id`;
    return rows.length > 0;
  } finally {
    await sql.end();
  }
}
