import { z } from "zod";

const id = z
  .string()
  .regex(/^\d{1,19}$/)
  .refine((value) => /^\d{1,19}$/.test(value) && BigInt(value) <= 9223372036854775807n)
  .transform((value) => BigInt(value).toString());
const choice = z.string().min(1).max(10000);
const amount = z.string().regex(/^\d{0,18}$/);
const range = (min: string, max: string) =>
  !min || !max || (/^\d+$/.test(min) && /^\d+$/.test(max) && BigInt(min) <= BigInt(max));

export const directorySearchSchema = z
  .object({
    q: z.string().max(120).optional().default(""),
    category: z.array(id).max(20).optional().default([]),
    city: z.array(id).max(20).optional().default([]),
    operatingModel: z.array(choice).max(20).optional().default([]),
    scale: z.array(choice).max(20).optional().default([]),
    minPrice: amount.optional().default(""),
    maxPrice: amount.optional().default(""),
    minRevenue: amount.optional().default(""),
    maxRevenue: amount.optional().default(""),
    minProfit: amount.optional().default(""),
    maxProfit: amount.optional().default(""),
    minAge: z
      .string()
      .regex(/^\d{0,3}$/)
      .optional()
      .default(""),
    maxAge: z
      .string()
      .regex(/^\d{0,3}$/)
      .optional()
      .default(""),
    sort: z
      .enum(["price-asc", "price-desc", "profit-desc", "name-asc"])
      .optional()
      .default("name-asc"),
    view: z.enum(["grid", "list"]).optional().default("grid"),
  })
  .strict()
  .refine((criteria) => range(criteria.minPrice, criteria.maxPrice), {
    path: ["maxPrice"],
  })
  .refine((criteria) => range(criteria.minRevenue, criteria.maxRevenue), {
    path: ["maxRevenue"],
  })
  .refine((criteria) => range(criteria.minProfit, criteria.maxProfit), {
    path: ["maxProfit"],
  })
  .refine((criteria) => range(criteria.minAge, criteria.maxAge), {
    path: ["maxAge"],
  });

export type DirectorySearch = z.infer<typeof directorySearchSchema>;

const repeatedKeys = new Set(["category", "city", "operatingModel", "scale"]);
const knownKeys = new Set([
  "q",
  ...repeatedKeys,
  "minPrice",
  "maxPrice",
  "minRevenue",
  "maxRevenue",
  "minProfit",
  "maxProfit",
  "minAge",
  "maxAge",
  "sort",
  "view",
]);

export function directorySearchFromUrl(search: string): Record<string, unknown> {
  const params = new URLSearchParams(search);
  const criteria: Record<string, unknown> = {};
  for (const key of knownKeys) {
    const values = params.getAll(key);
    if (values.length)
      criteria[key] = repeatedKeys.has(key)
        ? key === "category" || key === "city"
          ? values.filter(Boolean)
          : values
        : values[0];
  }
  for (const key of params.keys()) {
    if (!knownKeys.has(key)) criteria[key] = "invalid";
  }
  return criteria;
}

export function normalizeDirectorySearch(search: Record<string, unknown>): DirectorySearch | null {
  const normalized = { ...search };
  for (const key of repeatedKeys) {
    const value = normalized[key];
    const encoded = Array.isArray(value) && value.length === 1 ? value[0] : value;
    if (
      (key === "category" || key === "city") &&
      typeof encoded === "string" &&
      encoded.startsWith("[")
    ) {
      try {
        normalized[key] = JSON.parse(encoded);
      } catch {
        // Validation below reports malformed legacy values.
      }
    } else if (typeof value === "string") {
      normalized[key] = [value];
    }
  }
  return directorySearchSchema.safeParse(normalized).success
    ? directorySearchSchema.parse(normalized)
    : null;
}

export function directorySearchToUrl(search: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, String(item));
    } else if (typeof value === "string" && value) {
      params.set(key, value);
    }
  }
  return params.toString() ? `?${params}` : "";
}
