import postgres from "postgres";

export async function favorites(accountId: string) {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  const sql = postgres(process.env.DATABASE_URL, { max: 1 });
  try {
    return await sql<
      {
        id: string;
        business_name: string | null;
        asking_price: string | null;
        category: string | null;
        city: string | null;
        photo: string | null;
      }[]
    >`
      SELECT f.listing_id::text AS id, l.business_name, l.asking_price::text,
        c.name AS category, city.name AS city,
        (SELECT p.id::text FROM listing_photos p WHERE p.listing_id = l.id ORDER BY p.created_at, p.id LIMIT 1) AS photo
      FROM account_favorites f
      LEFT JOIN listings l ON l.id = f.listing_id AND l.published
      LEFT JOIN categories c ON c.id = l.category_id
      LEFT JOIN cities city ON city.id = l.city_id
      WHERE f.account_id = ${accountId}
      ORDER BY f.created_at DESC, f.listing_id`;
  } finally {
    await sql.end();
  }
}

export async function setFavorite(accountId: string, id: string, saved: boolean) {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  const sql = postgres(process.env.DATABASE_URL, { max: 1 });
  try {
    if (saved) {
      const rows = await sql`INSERT INTO account_favorites (account_id, listing_id)
        SELECT ${accountId}, id FROM listings WHERE id = ${id}::uuid AND published
        ON CONFLICT (account_id, listing_id) DO UPDATE SET account_id = EXCLUDED.account_id RETURNING listing_id`;
      return rows.length > 0;
    }
    await sql`DELETE FROM account_favorites WHERE account_id = ${accountId} AND listing_id = ${id}::uuid`;
    return true;
  } finally {
    await sql.end();
  }
}
