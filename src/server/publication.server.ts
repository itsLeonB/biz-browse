import postgres from "postgres";
import { z } from "zod";

function db() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  return postgres(process.env.DATABASE_URL, { max: 1 });
}

export function hasRequiredContent(listing: {
  business_name: string;
  description: string;
  price_includes: string;
  price_excludes: string;
  category_id: unknown;
  city_id: unknown;
  asking_price: unknown;
  whatsapp: string;
  revenue_amount: unknown;
  revenue_period: string;
  revenue_meaning: string;
  profit_amount: unknown;
  profit_period: string;
  profit_meaning: string;
}) {
  return Boolean(
    listing.business_name.trim() &&
    listing.description.trim() &&
    listing.price_includes.trim() &&
    listing.price_excludes.trim() &&
    listing.category_id &&
    listing.city_id &&
    listing.asking_price !== null &&
    /^[1-9]\d{7,14}$/.test(listing.whatsapp) &&
    (listing.revenue_amount === null ||
      (listing.revenue_period.trim() && listing.revenue_meaning.trim())) &&
    (listing.profit_amount === null ||
      (listing.profit_period.trim() && listing.profit_meaning.trim())),
  );
}

export function isCompleteSellerDraft(listing: Record<string, unknown>, hasPhoto: boolean) {
  const hasText = (value: unknown) => typeof value === "string" && Boolean(value.trim());
  const amountIsValid = (value: unknown) =>
    value === null || (typeof value === "string" && /^\d{1,18}$/.test(value));
  return Boolean(
    hasText(listing.business_name) &&
    hasText(listing.description) &&
    hasText(listing.operating_model) &&
    hasText(listing.business_scale) &&
    hasText(listing.district) &&
    hasText(listing.price_includes) &&
    listing.category_id &&
    listing.city_id &&
    /^[1-9]\d{7,17}$/.test(String(listing.asking_price ?? "")) &&
    /^[1-9]\d{7,14}$/.test(String(listing.whatsapp ?? "")) &&
    hasPhoto &&
    amountIsValid(listing.monthly_revenue_amount) &&
    amountIsValid(listing.monthly_net_profit_amount) &&
    amountIsValid(listing.revenue_amount) &&
    amountIsValid(listing.profit_amount) &&
    (listing.revenue_amount === null ||
      (hasText(listing.revenue_period) && hasText(listing.revenue_meaning))) &&
    (listing.profit_amount === null ||
      (hasText(listing.profit_period) && hasText(listing.profit_meaning))) &&
    (!(listing.public_email_approved ?? listing.public_email_approved_at !== null) ||
      z.string().email().max(254).safeParse(listing.public_email).success),
  );
}

export async function publish(id: string) {
  const sql = db();
  try {
    return await sql.begin(async (tx) => {
      const rows = await tx`SELECT * FROM listings WHERE id = ${id} FOR UPDATE`;
      const listing = rows[0];
      if (!listing) return 404;
      if (listing.owner_user_id) {
        const revision = await tx`SELECT 1 FROM listing_revisions WHERE listing_id = ${id}`;
        if (
          listing.published ||
          listing.review_status !== "published" ||
          Number(listing.publication_version) < 1 ||
          revision.length
        )
          return 409;
        const photos = await tx`SELECT id FROM listing_photos WHERE listing_id = ${id} LIMIT 1`;
        if (!isCompleteSellerDraft(listing, photos.length > 0)) return 400;
        await tx`UPDATE listings SET published = true, publication_version = publication_version + 1, updated_at = now() WHERE id = ${id}`;
        return 200;
      }
      const photos = await tx`SELECT id FROM listing_photos WHERE listing_id = ${id} LIMIT 1`;
      if (
        !hasRequiredContent(listing as Parameters<typeof hasRequiredContent>[0]) ||
        !photos.length
      )
        return 400;
      await tx`UPDATE listings SET published = true, review_status = 'published', updated_at = now() WHERE id = ${id}`;
      return 200;
    });
  } finally {
    await sql.end();
  }
}

export async function unpublish(id: string, ownerUserId?: string) {
  const sql = db();
  try {
    return await sql.begin(async (tx) => {
      const rows =
        await tx`SELECT owner_user_id, published FROM listings WHERE id = ${id} FOR UPDATE`;
      if (
        !rows.length ||
        !rows[0].published ||
        (ownerUserId && rows[0].owner_user_id !== ownerUserId)
      )
        return false;
      await tx`UPDATE listings SET published = false, publication_version = publication_version + 1, updated_at = now() WHERE id = ${id}`;
      await tx`UPDATE listing_revisions SET status = 'returned', reason = 'Listing ditarik dari publik. Revisi tetap tersimpan dan dapat diedit.', updated_at = now() WHERE listing_id = ${id} AND status = 'pending'`;
      return true;
    });
  } finally {
    await sql.end();
  }
}

type PublicListing = {
  business_name: string;
  description: string;
  price_includes: string;
  price_excludes: string;
  asking_price: string;
  whatsapp: string;
  address: string;
  category: string;
  city: string;
  revenue_amount: string | null;
  revenue_period: string;
  revenue_meaning: string;
  profit_amount: string | null;
  profit_period: string;
  profit_meaning: string;
  photos: string[];
  operating_model: string;
  business_scale: string;
  district: string;
  sale_reason: string;
  business_age_years: number | null;
  staff_count: number | null;
  monthly_revenue_amount: string | null;
  monthly_net_profit_amount: string | null;
  public_email: string | null;
};
export async function getPublicComparisonListings(ids: string[]) {
  const sql = db();
  try {
    return await sql<
      {
        id: string;
        business_name: string;
        category: string;
        city: string;
        district: string;
        asking_price: string;
        operating_model: string;
        business_scale: string;
        business_age_years: number | null;
        staff_count: number | null;
        monthly_revenue_amount: string | null;
        monthly_net_profit_amount: string | null;
        revenue_amount: string | null;
        revenue_period: string;
        revenue_meaning: string;
        profit_amount: string | null;
        profit_period: string;
        profit_meaning: string;
      }[]
    >`SELECT l.id::text, l.business_name, c.name AS category, city.name AS city, l.district,
        l.asking_price::text, l.operating_model, l.business_scale, l.business_age_years, l.staff_count,
        l.monthly_revenue_amount::text, l.monthly_net_profit_amount::text,
        l.revenue_amount::text, l.revenue_period, l.revenue_meaning,
        l.profit_amount::text, l.profit_period, l.profit_meaning
      FROM listings l JOIN categories c ON c.id = l.category_id JOIN cities city ON city.id = l.city_id
      WHERE l.id = ANY(${ids}::uuid[]) AND l.published
      ORDER BY array_position(${ids}::uuid[], l.id)`;
  } finally {
    await sql.end();
  }
}

export async function getPublicListing(id: string): Promise<PublicListing | null> {
  const sql = db();
  try {
    const rows =
      await sql`SELECT l.business_name, l.description, l.price_includes, l.price_excludes, l.asking_price::text, l.whatsapp, l.address,
      c.name AS category, city.name AS city, l.revenue_amount::text, l.revenue_period, l.revenue_meaning,
      l.profit_amount::text, l.profit_period, l.profit_meaning,
      l.operating_model, l.business_scale, l.district, l.sale_reason, l.business_age_years, l.staff_count,
      l.monthly_revenue_amount::text, l.monthly_net_profit_amount::text,
      CASE WHEN l.public_email_approved_at IS NOT NULL THEN l.public_email ELSE NULL END AS public_email,
      ARRAY(SELECT p.id::text FROM listing_photos p WHERE p.listing_id = l.id ORDER BY p.created_at, p.id) AS photos
      FROM listings l JOIN categories c ON c.id = l.category_id JOIN cities city ON city.id = l.city_id
      WHERE l.id = ${id} AND l.published`;
    return (rows[0] as PublicListing | undefined) ?? null;
  } finally {
    await sql.end();
  }
}
