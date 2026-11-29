import postgres from "postgres";

export async function profile(accountId: string, active?: "buyer" | "seller") {
  if (active !== undefined && active !== "buyer" && active !== "seller")
    throw new Error("Invalid profile");
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  const sql = postgres(process.env.DATABASE_URL, { max: 1 });
  try {
    const rows = active
      ? await sql`INSERT INTO account_profiles (account_id, active_profile) VALUES (${accountId}, ${active}) ON CONFLICT (account_id) DO UPDATE SET active_profile = EXCLUDED.active_profile, updated_at = CASE WHEN account_profiles.active_profile <> EXCLUDED.active_profile THEN now() ELSE account_profiles.updated_at END RETURNING active_profile`
      : await sql`INSERT INTO account_profiles (account_id) VALUES (${accountId}) ON CONFLICT (account_id) DO UPDATE SET account_id = EXCLUDED.account_id RETURNING active_profile`;
    return { active: rows[0].active_profile as "buyer" | "seller" };
  } finally {
    await sql.end();
  }
}
