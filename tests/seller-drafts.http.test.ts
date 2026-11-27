import { test } from "vitest";
import assert from "node:assert/strict";
import { httpAuthHeaders } from "./clerk-http-support";

const base = process.env.TEST_BASE_URL;
assert.ok(base, "Set TEST_BASE_URL to the isolated test app; see README.md");
const firstSeller = process.env.TEST_OUTSIDER_SESSION_ID;
const secondSeller = process.env.TEST_SELLER_2_SESSION_ID;
const authenticated = process.env.TEST_AUTHENTICATED === "1";
const origin = new URL(base).origin;
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+nmWQAAAAASUVORK5CYII=",
  "base64",
);
const draft = {
  id: "",
  business_name: "Draf milik penjual",
  description: "Usaha beroperasi",
  price_includes: "Peralatan",
  price_excludes: "",
  asking_price: "100000000",
  whatsapp: "628123456789",
  address: "",
  category_id: process.env.TEST_CATEGORY_ID ?? "",
  city_id: process.env.TEST_CITY_ID ?? "",
  revenue_amount: "",
  revenue_period: "",
  revenue_meaning: "",
  profit_amount: "",
  profit_period: "",
  profit_meaning: "",
  operating_model: "Dikelola pemilik",
  business_scale: "Satu outlet",
  district: "Coblong",
  sale_reason: "Pindah kota",
  business_age_years: "4",
  staff_count: "2",
  monthly_revenue_amount: "",
  monthly_net_profit_amount: "",
  public_email: "",
  public_email_approved: false,
};

test(
  "seller drafts and private photos are isolated by authenticated owner",
  { skip: !authenticated, timeout: 120_000 },
  async () => {
    assert.ok(
      firstSeller && secondSeller && process.env.TEST_CATEGORY_ID && process.env.TEST_CITY_ID,
    );
    const first = await httpAuthHeaders(firstSeller);
    const second = await httpAuthHeaders(secondSeller);
    const save = (headers: Record<string, string>, value: typeof draft) =>
      fetch(`${base}/api/drafts`, {
        method: "POST",
        headers: { ...headers, Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify(value),
      });
    const created = await save(first, draft);
    assert.equal(created.status, 200);
    const { id } = (await created.json()) as { id: string };
    const mine = (await (await fetch(`${base}/api/drafts`, { headers: first })).json()) as {
      listings: { id: string }[];
    };
    const theirs = (await (await fetch(`${base}/api/drafts`, { headers: second })).json()) as {
      listings: { id: string }[];
    };
    assert.ok(mine.listings.some((listing) => listing.id === id));
    assert.ok(!theirs.listings.some((listing) => listing.id === id));
    assert.equal(
      (await save(second, { ...draft, id, business_name: "Diambil penjual lain" })).status,
      404,
    );
    const upload = (headers: Record<string, string>) =>
      fetch(`${base}/api/photos`, {
        method: "POST",
        headers: { ...headers, Origin: origin, "Content-Type": "image/png", "X-Listing-Id": id },
        body: png,
      });
    assert.equal((await upload(second)).status, 404);
    const uploaded = await upload(first);
    assert.equal(uploaded.status, 200);
    const { id: photoId } = (await uploaded.json()) as { id: string };
    assert.equal(
      (await fetch(`${base}/api/photos?listing=${id}`, { headers: second })).status,
      404,
    );
    assert.equal((await fetch(`${base}/api/photos/${photoId}`, { headers: second })).status, 403);
    assert.equal((await fetch(`${base}/api/photos/${photoId}`, { headers: first })).status, 200);
    assert.equal((await fetch(`${base}/api/photos/${photoId}`)).status, 403);
    assert.equal(
      (
        await fetch(`${base}/api/drafts/${id}/submit`, {
          method: "POST",
          headers: { ...second, Origin: origin },
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await fetch(`${base}/api/drafts/${id}/review`, {
          method: "POST",
          headers: { ...first, Origin: origin, "Content-Type": "application/json" },
          body: JSON.stringify({ action: "approve" }),
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${base}/api/photos/${photoId}`, {
          method: "DELETE",
          headers: { ...second, Origin: origin },
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await fetch(`${base}/api/photos/${photoId}`, {
          method: "DELETE",
          headers: { ...first, Origin: origin },
        })
      ).status,
      204,
    );
    assert.equal((await fetch(`${base}/api/photos/${photoId}`, { headers: first })).status, 403);
    assert.equal(
      (
        await fetch(`${base}/api/drafts/${id}/submit`, {
          method: "POST",
          headers: { ...first, Origin: origin },
        })
      ).status,
      400,
    );
  },
);
