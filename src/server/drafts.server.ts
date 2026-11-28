import postgres from "postgres";
import { z } from "zod";
import { hasRequiredContent } from "./publication.server";

const text = z.string().max(10000);
const amount = z
  .union([z.null(), z.literal(""), z.string().regex(/^\d{1,18}$/)])
  .transform((v) => v || null);
const choice = z
  .union([z.literal(""), z.string().regex(/^[1-9]\d{0,17}$/)])
  .transform((v) => v || null);
const draftFields = z.object({
  id: z.union([z.literal(""), z.uuid()]),
  business_name: text,
  description: text,
  price_includes: text.default(""),
  price_excludes: text.default(""),
  asking_price: amount,
  whatsapp: text,
  address: text,
  category_id: choice,
  city_id: choice,
  revenue_amount: amount,
  revenue_period: text,
  revenue_meaning: text,
  profit_amount: amount,
  profit_period: text,
  profit_meaning: text,
  operating_model: text.default(""),
  business_scale: text.default(""),
  district: text.default(""),
  sale_reason: text.default(""),
  business_age_years: z
    .union([z.null(), z.literal(""), z.string().regex(/^\d{1,3}$/)])
    .transform((v) => v || null)
    .default(null),
  staff_count: z
    .union([z.null(), z.literal(""), z.string().regex(/^\d{1,6}$/)])
    .transform((v) => v || null)
    .default(null),
  monthly_revenue_amount: amount.default(null),
  monthly_net_profit_amount: amount.default(null),
  public_email: z.union([z.literal(""), z.string().email().max(254)]).default(""),
  public_email_approved: z
    .preprocess((value) => value === true || value === "on", z.boolean())
    .default(false),
});
export const draftSchema = draftFields.refine(
  (draft) => !draft.public_email_approved || Boolean(draft.public_email),
  {
    path: ["public_email_approved"],
    message: "Public email approval requires an email address",
  },
);
type Draft = z.output<typeof draftSchema>;
const revisionSchema = draftFields
  .omit({ public_email_approved: true })
  .extend({ public_email_approved_at: z.iso.datetime().nullable() })
  .transform((draft) => ({
    ...draft,
    public_email_approved: draft.public_email_approved_at !== null,
  }));
function revisionContent(draft: Draft, approvedAt: string | null) {
  const { public_email_approved: _intent, ...content } = draft;
  return { ...content, public_email_approved_at: approvedAt };
}
function isCompleteSellerDraft(listing: Record<string, unknown>, hasPhoto: boolean) {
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
function db() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  return postgres(process.env.DATABASE_URL, { max: 1 });
}
export async function getDrafts(ownerUserId?: string) {
  const sql = db();
  try {
    const [listings, categories, cities] = await Promise.all([
      ownerUserId
        ? sql`SELECT l.*, CASE WHEN r.listing_id IS NULL THEN 'l:' || l.xmin::text || ':' || extract(epoch FROM l.updated_at)::text ELSE 'r:' || r.xmin::text || ':' || extract(epoch FROM r.updated_at)::text END AS submission_token, r.content AS revision_content, r.status AS revision_status, r.reason AS revision_reason FROM listings l LEFT JOIN listing_revisions r ON r.listing_id = l.id WHERE l.owner_user_id = ${ownerUserId} ORDER BY l.updated_at DESC`
        : sql`SELECT l.*, CASE WHEN r.listing_id IS NULL THEN 'l:' || l.xmin::text || ':' || extract(epoch FROM l.updated_at)::text ELSE 'r:' || r.xmin::text || ':' || extract(epoch FROM r.updated_at)::text END AS submission_token, r.content AS revision_content, r.status AS revision_status, r.reason AS revision_reason FROM listings l LEFT JOIN listing_revisions r ON r.listing_id = l.id ORDER BY l.updated_at DESC`,
      sql`SELECT id::text, name FROM categories ORDER BY name`,
      sql`SELECT id::text, name FROM cities ORDER BY name`,
    ]);
    return {
      listings: listings.map((listing) =>
        listing.revision_content
          ? {
              ...listing,
              public_content: {
                ...Object.fromEntries(
                  Object.keys(listing.revision_content).map((key) => [key, listing[key]]),
                ),
                public_email_approved: listing.public_email_approved_at !== null,
              },
              ...listing.revision_content,
              public_email_approved: listing.revision_content.public_email_approved_at !== null,
              review_status: listing.revision_status,
              review_reason: listing.revision_reason,
            }
          : {
              ...listing,
              public_email_approved: listing.public_email_approved_at !== null,
            },
      ),
      categories,
      cities,
    };
  } finally {
    await sql.end();
  }
}
export async function submitDraft(id: string, ownerUserId: string) {
  const sql = db();
  try {
    return await sql.begin(async (tx) => {
      const rows = await tx`SELECT * FROM listings WHERE id = ${id} FOR UPDATE`;
      const listing = rows[0];
      if (!listing || listing.owner_user_id !== ownerUserId) return { status: 404 as const };
      if (!["draft", "returned"].includes(listing.review_status)) return { status: 409 as const };
      const photos = await tx`SELECT id FROM listing_photos WHERE listing_id = ${id} LIMIT 1`;
      if (!isCompleteSellerDraft(listing, photos.length > 0)) return { status: 400 as const };
      await tx`UPDATE listings SET review_status = 'pending', review_reason = NULL, updated_at = now() WHERE id = ${id}`;
      return { status: 200 as const };
    });
  } finally {
    await sql.end();
  }
}

export async function reviewDraft(
  id: string,
  action: "approve" | "return",
  reason: string,
  submissionToken: string,
) {
  const sql = db();
  try {
    return await sql.begin(async (tx) => {
      const rows =
        await tx`SELECT *, 'l:' || xmin::text || ':' || extract(epoch FROM updated_at)::text AS submission_token FROM listings WHERE id = ${id} FOR UPDATE`;
      const listing = rows[0];
      if (!listing || !listing.owner_user_id) return 404;
      const revisions =
        await tx`SELECT *, 'r:' || xmin::text || ':' || extract(epoch FROM updated_at)::text AS submission_token FROM listing_revisions WHERE listing_id = ${id} FOR UPDATE`;
      if ((revisions[0]?.submission_token ?? listing.submission_token) !== submissionToken)
        return 409;
      if (revisions.length) {
        const revision = revisions[0];
        if (
          revision.status !== "pending" ||
          revision.base_publication_version !== listing.publication_version
        )
          return 409;
        if (action === "return") {
          if (!reason.trim()) return 400;
          await tx`UPDATE listing_revisions SET status = 'returned', reason = ${reason.trim()}, updated_at = now() WHERE listing_id = ${id}`;
          return 200;
        }
        const parsed = revisionSchema.safeParse(revision.content);
        if (!parsed.success || parsed.data.id !== id) return 400;
        const content = parsed.data;
        const photos =
          await tx`SELECT id FROM listing_revision_photos WHERE listing_id = ${id} LIMIT 1`;
        if (!isCompleteSellerDraft(content, photos.length > 0)) return 400;
        const updated =
          await tx`UPDATE listings SET business_name = ${content.business_name}, description = ${content.description}, price_includes = ${content.price_includes}, price_excludes = ${content.price_excludes}, asking_price = ${content.asking_price}, whatsapp = ${content.whatsapp}, address = ${content.address}, category_id = ${content.category_id}, city_id = ${content.city_id}, revenue_amount = ${content.revenue_amount}, revenue_period = ${content.revenue_period}, revenue_meaning = ${content.revenue_meaning}, profit_amount = ${content.profit_amount}, profit_period = ${content.profit_period}, profit_meaning = ${content.profit_meaning}, operating_model = ${content.operating_model}, business_scale = ${content.business_scale}, district = ${content.district}, sale_reason = ${content.sale_reason}, business_age_years = ${content.business_age_years}, staff_count = ${content.staff_count}, monthly_revenue_amount = ${content.monthly_revenue_amount}, monthly_net_profit_amount = ${content.monthly_net_profit_amount}, public_email = ${content.public_email}, public_email_approved_at = ${content.public_email_approved_at}, updated_at = now() WHERE id = ${id} AND published = ${listing.published} AND publication_version = ${revision.base_publication_version} RETURNING id`;
        if (!updated.length) return 409;
        const oldPhotos =
          await tx`DELETE FROM listing_photos WHERE listing_id = ${id} RETURNING id, object_key`;
        for (const photo of oldPhotos) {
          const retained =
            await tx`SELECT id FROM listing_revision_photos WHERE listing_id = ${id} AND object_key = ${photo.object_key}`;
          if (!retained.length)
            await tx`INSERT INTO pending_photo_deletions (photo_id, object_key) VALUES (${photo.id}, ${photo.object_key}) ON CONFLICT (photo_id) DO NOTHING`;
        }
        await tx`INSERT INTO listing_photos (id, listing_id, object_key, content_type, created_at) SELECT id, listing_id, object_key, content_type, created_at FROM listing_revision_photos WHERE listing_id = ${id}`;
        await tx`DELETE FROM listing_revision_photos WHERE listing_id = ${id}`;
        await tx`DELETE FROM listing_revisions WHERE listing_id = ${id}`;
        return 200;
      }
      if (listing.review_status !== "pending" || listing.published) return 409;
      if (action === "return") {
        if (!reason.trim()) return 400;
        await tx`UPDATE listings SET review_status = 'returned', review_reason = ${reason.trim()}, updated_at = now() WHERE id = ${id}`;
        return 200;
      }
      const photos = await tx`SELECT id FROM listing_photos WHERE listing_id = ${id} LIMIT 1`;
      if (!isCompleteSellerDraft(listing, photos.length > 0)) return 400;
      await tx`UPDATE listings SET published = true, review_status = 'published', review_reason = NULL, publication_version = publication_version + 1, updated_at = now() WHERE id = ${id} AND review_status = 'pending' AND NOT published`;
      return 200;
    });
  } finally {
    await sql.end();
  }
}

export async function saveDraft(d: Draft, ownerUserId?: string) {
  const sql = db();
  try {
    return await sql.begin(async (tx) => {
      if (d.category_id && !(await tx`SELECT id FROM categories WHERE id=${d.category_id}`).length)
        return { status: 400 as const };
      if (d.city_id && !(await tx`SELECT id FROM cities WHERE id=${d.city_id}`).length)
        return { status: 400 as const };
      let approvedAt: string | null = null;
      if (d.id) {
        const rows = await tx`SELECT * FROM listings WHERE id=${d.id} FOR UPDATE`;
        if (!rows.length || (ownerUserId && rows[0].owner_user_id !== ownerUserId))
          return { status: 404 as const };
        if (rows[0].review_status === "pending") return { status: 409 as const };
        approvedAt =
          d.public_email_approved && d.public_email
            ? rows[0].public_email === d.public_email && rows[0].public_email_approved_at
              ? rows[0].public_email_approved_at.toISOString()
              : (await tx`SELECT now() AS approved_at`)[0].approved_at.toISOString()
            : null;
        if (rows[0].published && rows[0].owner_user_id) {
          if (!ownerUserId || rows[0].owner_user_id !== ownerUserId)
            return { status: 409 as const };
          const existing =
            await tx`SELECT status, content FROM listing_revisions WHERE listing_id = ${d.id} FOR UPDATE`;
          if (
            d.public_email_approved &&
            d.public_email &&
            existing[0]?.content.public_email === d.public_email &&
            existing[0]?.content.public_email_approved_at
          )
            approvedAt = existing[0].content.public_email_approved_at;
          if (!existing.length)
            await tx`INSERT INTO listing_revision_photos (id, listing_id, object_key, content_type, created_at) SELECT id, listing_id, object_key, content_type, created_at FROM listing_photos WHERE listing_id = ${d.id}`;
          await tx`INSERT INTO listing_revisions (listing_id, content, status, reason, base_publication_version) VALUES (${d.id}, ${tx.json(revisionContent(d, approvedAt))}, 'pending', NULL, ${rows[0].publication_version}) ON CONFLICT (listing_id) DO UPDATE SET content = EXCLUDED.content, status = 'pending', reason = NULL, base_publication_version = EXCLUDED.base_publication_version, updated_at = now()`;
          return { status: 200 as const, id: d.id };
        }
        if (ownerUserId && !rows[0].published && Number(rows[0].publication_version) > 0) {
          const existing =
            await tx`SELECT status, content FROM listing_revisions WHERE listing_id = ${d.id} FOR UPDATE`;
          if (existing.length && existing[0].status !== "returned") return { status: 409 as const };
          if (
            d.public_email_approved &&
            d.public_email &&
            existing[0]?.content.public_email === d.public_email &&
            existing[0]?.content.public_email_approved_at
          )
            approvedAt = existing[0].content.public_email_approved_at;
          if (!existing.length)
            await tx`INSERT INTO listing_revision_photos (id, listing_id, object_key, content_type, created_at) SELECT id, listing_id, object_key, content_type, created_at FROM listing_photos WHERE listing_id = ${d.id}`;
          await tx`INSERT INTO listing_revisions (listing_id, content, status, reason, base_publication_version) VALUES (${d.id}, ${tx.json(revisionContent(d, approvedAt))}, 'pending', NULL, ${rows[0].publication_version}) ON CONFLICT (listing_id) DO UPDATE SET content = EXCLUDED.content, status = 'pending', reason = NULL, base_publication_version = EXCLUDED.base_publication_version, updated_at = now()`;
          return { status: 200 as const, id: d.id };
        }
        if (ownerUserId && !["draft", "returned"].includes(rows[0].review_status))
          return { status: 409 as const };
        if (rows[0].published && !rows[0].owner_user_id) {
          const photos = await tx`SELECT id FROM listing_photos WHERE listing_id = ${d.id} LIMIT 1`;
          if (!hasRequiredContent(d) || !photos.length) return { status: 400 as const };
        }
      }
      if (d.id) {
        await tx`UPDATE listings SET business_name=${d.business_name}, description=${d.description}, price_includes=${d.price_includes}, price_excludes=${d.price_excludes}, asking_price=${d.asking_price}, whatsapp=${d.whatsapp}, address=${d.address}, category_id=${d.category_id}, city_id=${d.city_id}, revenue_amount=${d.revenue_amount}, revenue_period=${d.revenue_period}, revenue_meaning=${d.revenue_meaning}, profit_amount=${d.profit_amount}, profit_period=${d.profit_period}, profit_meaning=${d.profit_meaning}, operating_model=${d.operating_model}, business_scale=${d.business_scale}, district=${d.district}, sale_reason=${d.sale_reason}, business_age_years=${d.business_age_years}, staff_count=${d.staff_count}, monthly_revenue_amount=${d.monthly_revenue_amount}, monthly_net_profit_amount=${d.monthly_net_profit_amount}, public_email=${d.public_email}, public_email_approved_at=${approvedAt}, updated_at=now() WHERE id=${d.id}`;
        return { status: 200 as const, id: d.id };
      }
      approvedAt =
        d.public_email_approved && d.public_email
          ? (await tx`SELECT now() AS approved_at`)[0].approved_at.toISOString()
          : null;
      const rows =
        await tx`INSERT INTO listings (owner_user_id, business_name, description, price_includes, price_excludes, asking_price, whatsapp, address, category_id, city_id, revenue_amount, revenue_period, revenue_meaning, profit_amount, profit_period, profit_meaning, operating_model, business_scale, district, sale_reason, business_age_years, staff_count, monthly_revenue_amount, monthly_net_profit_amount, public_email, public_email_approved_at) VALUES (${ownerUserId ?? null}, ${d.business_name}, ${d.description}, ${d.price_includes}, ${d.price_excludes}, ${d.asking_price}, ${d.whatsapp}, ${d.address}, ${d.category_id}, ${d.city_id}, ${d.revenue_amount}, ${d.revenue_period}, ${d.revenue_meaning}, ${d.profit_amount}, ${d.profit_period}, ${d.profit_meaning}, ${d.operating_model}, ${d.business_scale}, ${d.district}, ${d.sale_reason}, ${d.business_age_years}, ${d.staff_count}, ${d.monthly_revenue_amount}, ${d.monthly_net_profit_amount}, ${d.public_email}, ${approvedAt}) RETURNING id`;
      return { status: 200 as const, id: rows[0].id as string };
    });
  } finally {
    await sql.end();
  }
}
