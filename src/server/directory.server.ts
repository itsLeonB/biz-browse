import postgres from "postgres";
import { directorySearchSchema, type DirectorySearch } from "../lib/directory-search";

async function taxonomy(sql: postgres.Sql, filters: DirectorySearch) {
  const [categories, cities] = await Promise.all([
    sql<
      { id: string; name: string }[]
    >`SELECT c.id::text, c.name FROM categories c WHERE c.id = ANY(${filters.category}::bigint[]) OR EXISTS (SELECT 1 FROM listings l WHERE l.category_id = c.id AND l.published) ORDER BY c.name`,
    sql<
      { id: string; name: string }[]
    >`SELECT c.id::text, c.name FROM cities c WHERE c.id = ANY(${filters.city}::bigint[]) OR EXISTS (SELECT 1 FROM listings l WHERE l.city_id = c.id AND l.published) ORDER BY c.name`,
  ]);
  if (
    filters.category.some((id) => !categories.some((item) => item.id === id)) ||
    filters.city.some((id) => !cities.some((item) => item.id === id))
  )
    return null;
  return { categories, cities };
}

export async function validDirectoryReferences(input: unknown) {
  const parsed = directorySearchSchema.safeParse(input);
  if (!parsed.success) return false;
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  const sql = postgres(process.env.DATABASE_URL, { max: 1 });
  try {
    const { category, city } = parsed.data;
    const [categories, cities] = await Promise.all([
      sql<{ id: string }[]>`SELECT id::text FROM categories WHERE id = ANY(${category}::bigint[])`,
      sql<{ id: string }[]>`SELECT id::text FROM cities WHERE id = ANY(${city}::bigint[])`,
    ]);
    return (
      category.every((id) => categories.some((item) => item.id === id)) &&
      city.every((id) => cities.some((item) => item.id === id))
    );
  } finally {
    await sql.end();
  }
}

export async function getDirectory(input: unknown) {
  const parsed = directorySearchSchema.safeParse(input);
  if (!parsed.success) return null;
  const filters = parsed.data;
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  const sql = postgres(process.env.DATABASE_URL, { max: 1 });
  try {
    const [references, operatingModels, scales] = await Promise.all([
      taxonomy(sql, filters),
      sql<
        { value: string }[]
      >`SELECT DISTINCT operating_model AS value FROM listings WHERE published AND operating_model <> '' ORDER BY value`,
      sql<
        { value: string }[]
      >`SELECT DISTINCT business_scale AS value FROM listings WHERE published AND business_scale <> '' ORDER BY value`,
    ]);
    if (!references) return null;
    const { categories, cities } = references;

    const listings = await sql<
      {
        id: string;
        business_name: string;
        asking_price: string;
        category: string;
        city: string;
        operating_model: string;
        business_scale: string;
        monthly_revenue_amount: string | null;
        monthly_net_profit_amount: string | null;
        photo: string | null;
      }[]
    >`SELECT l.id::text, l.business_name, l.asking_price::text, c.name AS category,
          city.name AS city, l.operating_model, l.business_scale,
          l.monthly_revenue_amount::text, l.monthly_net_profit_amount::text,
          (SELECT p.id::text FROM listing_photos p WHERE p.listing_id = l.id ORDER BY p.created_at, p.id LIMIT 1) AS photo
        FROM listings l JOIN categories c ON c.id = l.category_id JOIN cities city ON city.id = l.city_id
        WHERE l.published
          AND (${filters.category}::bigint[] = '{}' OR l.category_id = ANY(${filters.category}::bigint[]))
          AND (${filters.city}::bigint[] = '{}' OR l.city_id = ANY(${filters.city}::bigint[]))
          AND (${filters.operatingModel}::text[] = '{}' OR l.operating_model = ANY(${filters.operatingModel}::text[]))
          AND (${filters.scale}::text[] = '{}' OR l.business_scale = ANY(${filters.scale}::text[]))
          AND (${filters.minPrice || null}::numeric IS NULL OR l.asking_price >= ${filters.minPrice || null}::numeric)
          AND (${filters.maxPrice || null}::numeric IS NULL OR l.asking_price <= ${filters.maxPrice || null}::numeric)
          AND (${filters.minRevenue || null}::numeric IS NULL OR l.monthly_revenue_amount >= ${filters.minRevenue || null}::numeric)
          AND (${filters.maxRevenue || null}::numeric IS NULL OR l.monthly_revenue_amount <= ${filters.maxRevenue || null}::numeric)
          AND (${filters.minProfit || null}::numeric IS NULL OR l.monthly_net_profit_amount >= ${filters.minProfit || null}::numeric)
          AND (${filters.maxProfit || null}::numeric IS NULL OR l.monthly_net_profit_amount <= ${filters.maxProfit || null}::numeric)
          AND (${filters.minAge || null}::integer IS NULL OR l.business_age_years >= ${filters.minAge || null}::integer)
          AND (${filters.maxAge || null}::integer IS NULL OR l.business_age_years <= ${filters.maxAge || null}::integer)
          AND (${filters.q} = '' OR position(lower(${filters.q}) in lower(concat_ws(' ', l.business_name, l.description, c.name, city.name, l.district, l.operating_model, l.business_scale))) > 0)
        ORDER BY
          CASE WHEN ${filters.sort} = 'price-asc' THEN l.asking_price END ASC NULLS LAST,
          CASE WHEN ${filters.sort} = 'price-desc' THEN l.asking_price END DESC NULLS LAST,
          CASE WHEN ${filters.sort} = 'profit-desc' THEN l.monthly_net_profit_amount END DESC NULLS LAST,
          CASE WHEN ${filters.sort} = 'name-asc' THEN l.business_name END ASC,
          l.business_name, l.id`;
    return {
      categories,
      cities,
      operatingModels: [
        ...new Set([...operatingModels.map(({ value }) => value), ...filters.operatingModel]),
      ],
      scales: [...new Set([...scales.map(({ value }) => value), ...filters.scale])],
      listings,
    };
  } finally {
    await sql.end();
  }
}
