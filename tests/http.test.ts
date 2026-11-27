import { test } from "vitest";
import assert from "node:assert/strict";
import { httpAuthHeaders } from "./clerk-http-support";

const base = process.env.TEST_BASE_URL;
assert.ok(base, "Set TEST_BASE_URL to the isolated test app; see README.md");
const endpoint = `${base}/api/drafts`;
const admin1 = process.env.TEST_ADMIN_1_SESSION_ID;
const admin2 = process.env.TEST_ADMIN_2_SESSION_ID;
const outsider = process.env.TEST_OUTSIDER_SESSION_ID;
const authenticated = process.env.TEST_AUTHENTICATED === "1";
if (authenticated) {
  assert.ok(admin1 && admin2 && outsider, "Set all three TEST_*_SESSION_ID values");
  assert.ok(process.env.TEST_CLERK_SECRET_KEY, "Set TEST_CLERK_SECRET_KEY");
  assert.ok(
    process.env.TEST_CATEGORY_ID && process.env.TEST_CITY_ID,
    "Set TEST_CATEGORY_ID and TEST_CITY_ID",
  );
}
const draft = {
  id: "",
  business_name: "Kedai uji",
  description: "Kedai yang beroperasi.",
  price_includes: "Peralatan",
  price_excludes: "Properti",
  asking_price: "120000000",
  whatsapp: "628123456789",
  address: "Jalan uji",
  category_id: process.env.TEST_CATEGORY_ID ?? "",
  city_id: process.env.TEST_CITY_ID ?? "",
  revenue_amount: "30000000",
  revenue_period: "per bulan",
  revenue_meaning: "Penjualan kotor",
  profit_amount: "5000000",
  profit_period: "per bulan",
  profit_meaning: "Setelah biaya operasional",
  operating_model: "Dikelola pemilik",
  business_scale: "Satu outlet",
  district: "Coblong",
  sale_reason: "Pindah kota",
  business_age_years: "8",
  staff_count: "6",
  monthly_revenue_amount: "",
  monthly_net_profit_amount: "",
  public_email: "pemilik@example.test",
  public_email_approved: false,
};
async function save(sessionId: string | undefined, value: typeof draft) {
  assert.ok(base);
  return fetch(endpoint, {
    method: "POST",
    headers: {
      ...(await httpAuthHeaders(sessionId)),
      "Content-Type": "application/json",
      Origin: new URL(base).origin,
    },
    body: JSON.stringify(value),
  });
}

test("profiles require sign-in and cannot grant admin access", async () => {
  const profile = `${base}/api/profile`;
  assert.equal((await fetch(profile)).status, 401);
  assert.equal((await fetch(profile, { method: "POST" })).status, 401);
  if (!authenticated) return;
  const headers = await httpAuthHeaders(outsider);
  const otherHeaders = await httpAuthHeaders(admin1);
  const otherBefore = await (await fetch(profile, { headers: otherHeaders })).json();
  const write = (active: string, origin = new URL(base).origin) =>
    fetch(profile, {
      method: "POST",
      headers: { ...headers, Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ active }),
    });
  assert.equal((await write("seller", "https://example.com")).status, 403);
  assert.equal((await write("admin")).status, 400);
  assert.equal((await write("seller")).status, 200);
  assert.deepEqual(await (await fetch(profile, { headers })).json(), { active: "seller" });
  assert.deepEqual(await (await fetch(profile, { headers: otherHeaders })).json(), otherBefore);
  const sellerDrafts = await fetch(endpoint, { headers });
  assert.equal(sellerDrafts.status, 200);
  const profileDrafts = (await sellerDrafts.json()) as { listings: unknown[] };
  assert.deepEqual(profileDrafts.listings, []);
  assert.equal((await write("buyer")).status, 200);
  assert.deepEqual(await (await fetch(profile, { headers })).json(), { active: "buyer" });
});

test("favorites belong to the authenticated account", async () => {
  const url = `${base}/api/favorites`;
  const id = "10000000-0000-4000-8000-000000000001";
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(url, { method: "POST" })).status, 401);
  if (!authenticated) return;
  const first = await httpAuthHeaders(outsider);
  const second = await httpAuthHeaders(admin1);
  const write = (headers: Record<string, string>, saved: boolean) =>
    fetch(url, {
      method: "POST",
      headers: { ...headers, Origin: new URL(base).origin, "Content-Type": "application/json" },
      body: JSON.stringify({ id, saved }),
    });
  assert.equal((await write(first, true)).status, 200);
  assert.equal((await write(first, true)).status, 200);
  assert.ok(
    ((await (await fetch(url, { headers: first })).json()) as { id: string }[]).some(
      (x) => x.id === id,
    ),
  );
  assert.ok(
    !((await (await fetch(url, { headers: second })).json()) as { id: string }[]).some(
      (x) => x.id === id,
    ),
  );
  assert.equal((await write(second, false)).status, 200);
  assert.ok(
    ((await (await fetch(url, { headers: first })).json()) as { id: string }[]).some(
      (x) => x.id === id,
    ),
  );
  assert.equal((await write(first, false)).status, 200);
  assert.equal((await write(first, false)).status, 200);
});

test("named searches are account-owned and reject invalid criteria", async () => {
  const url = `${base}/api/saved-searches`;
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(url, { method: "POST" })).status, 401);
  if (!authenticated) return;
  const first = await httpAuthHeaders(outsider);
  const second = await httpAuthHeaders(admin1);
  const write = (headers: Record<string, string>, method: "POST" | "DELETE", body: unknown) =>
    fetch(url, {
      method,
      headers: { ...headers, Origin: new URL(base).origin, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const criteria = {
    q: "warung",
    category: ["2"],
    city: ["2"],
    operatingModel: [],
    scale: [],
    minPrice: "",
    maxPrice: "",
    minRevenue: "",
    maxRevenue: "",
    minProfit: "",
    maxProfit: "",
    minAge: "",
    maxAge: "",
    sort: "price-asc",
    view: "list",
  };
  assert.equal(
    (
      await write(first, "POST", {
        name: "Cari warung",
        criteria: { ...criteria, offerType: "asset-sale" },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await fetch(url, {
        method: "POST",
        headers: { ...first, Origin: "https://example.com", "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Cari warung", criteria }),
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await write(first, "POST", {
        name: "Kategori lama",
        criteria: { ...criteria, category: ["1"], city: ["1"] },
      })
    ).status,
    400,
  );
  const created = await write(first, "POST", { name: "Cari warung", criteria });
  assert.equal(created.status, 200);
  const { id } = (await created.json()) as { id: string };
  assert.equal(
    ((await (await fetch(url, { headers: first })).json()) as { id: string }[]).some(
      (item) => item.id === id,
    ),
    true,
  );
  assert.equal(
    ((await (await fetch(url, { headers: second })).json()) as { id: string }[]).some(
      (item) => item.id === id,
    ),
    false,
  );
  assert.equal((await write(second, "DELETE", { id })).status, 404);
  assert.equal((await write(first, "DELETE", { id })).status, 200);
});

test("signed-out visitors cannot access draft photos", async () => {
  const photos = `${base}/api/photos`;
  assert.equal((await fetch(`${photos}?listing=00000000-0000-4000-8000-000000000000`)).status, 403);
  assert.equal((await fetch(`${photos}/00000000-0000-4000-8000-000000000000`)).status, 403);
  assert.equal((await fetch(photos, { method: "POST" })).status, 403);
  assert.equal(
    (await fetch(`${photos}/00000000-0000-4000-8000-000000000000`, { method: "DELETE" })).status,
    403,
  );
});

test("signed-out visitors cannot read, write, or publish drafts", async () => {
  assert.equal((await fetch(endpoint)).status, 403);
  assert.equal((await save(undefined, draft)).status, 403);
  assert.equal(
    (
      await fetch(`${endpoint}/00000000-0000-4000-8000-000000000000/publish`, {
        method: "POST",
        headers: { Origin: new URL(base).origin },
      })
    ).status,
    403,
  );
});

test("a missing listing is not public", async () => {
  const response = await fetch(`${base}/listings/00000000-0000-4000-8000-000000000000`);
  assert.equal(response.status, 404, await response.text());
});

test(
  "both admins can save and reopen a draft; outsiders cannot read or change it",
  {
    skip: !authenticated,
    timeout: 120_000,
  },
  async () => {
    assert.ok(base);
    let response = await save(admin1, { ...draft, public_email: "not-an-email" });
    assert.equal(response.status, 400, "invalid public email is rejected by server validation");
    response = await save(admin1, { ...draft, public_email: "", public_email_approved: true });
    assert.equal(response.status, 400, "approval without an email is rejected");
    response = await save(admin1, { ...draft, business_age_years: "-1" });
    assert.equal(response.status, 400, "negative business age is rejected");
    response = await save(admin1, draft);
    assert.equal(response.status, 200);
    const { id } = (await response.json()) as { id: string };
    response = await fetch(endpoint, { headers: await httpAuthHeaders(admin2) });
    assert.equal(response.status, 200);
    let stored = ((await response.json()) as { listings: (typeof draft)[] }).listings.find(
      (item) => item.id === id,
    );
    assert.ok(stored);
    assert.equal(stored.business_name, draft.business_name);
    assert.equal(stored.asking_price, draft.asking_price);
    assert.equal(String(stored.category_id), draft.category_id);
    assert.equal(String(stored.city_id), draft.city_id);
    assert.equal(stored.revenue_meaning, draft.revenue_meaning);
    assert.equal(stored.operating_model, "Dikelola pemilik");
    assert.equal(stored.business_scale, "Satu outlet");
    assert.equal(stored.sale_reason, "Pindah kota");
    assert.equal(stored.monthly_revenue_amount, null);
    assert.equal(stored.public_email_approved, false);
    response = await fetch(endpoint, { headers: await httpAuthHeaders(outsider) });
    assert.equal(response.status, 200);
    const sellerDrafts = (await response.json()) as { listings: { id: string }[] };
    assert.ok(!sellerDrafts.listings.some((listing) => listing.id === id));
    assert.equal((await save(outsider, { ...draft, id, business_name: "Tidak sah" })).status, 404);
    response = await save(admin2, { ...draft, id, business_name: "Kedai diperbarui" });
    assert.equal(response.status, 200);
    response = await fetch(endpoint, { headers: await httpAuthHeaders(admin1) });
    stored = ((await response.json()) as { listings: (typeof draft)[] }).listings.find(
      (item) => item.id === id,
    );
    assert.ok(stored);
    assert.equal(stored.business_name, "Kedai diperbarui");
    assert.equal((await fetch(`${base}/`)).status, 200);
    assert.doesNotMatch(await (await fetch(`${base}/`)).text(), /Kedai diperbarui/);
    const detail = `${base}/listings/${id}`;
    assert.equal((await fetch(detail)).status, 404);
    const publish = async () =>
      fetch(`${endpoint}/${id}/publish`, {
        method: "POST",
        headers: { ...(await httpAuthHeaders(admin1)), Origin: new URL(base).origin },
      });
    assert.equal((await publish()).status, 400); // no photo
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+nmWQAAAAASUVORK5CYII=",
      "base64",
    );
    response = await fetch(`${base}/api/photos`, {
      method: "POST",
      headers: {
        ...(await httpAuthHeaders(admin1)),
        Origin: new URL(base).origin,
        "Content-Type": "image/png",
        "X-Listing-Id": id,
      },
      body: png,
    });
    assert.equal(response.status, 200);
    const photo = ((await response.json()) as { id: string }).id;
    assert.notEqual((await fetch(`${base}/api/photos/${photo}`)).status, 200);
    for (const field of [
      "business_name",
      "description",
      "price_includes",
      "price_excludes",
      "asking_price",
      "whatsapp",
      "category_id",
      "city_id",
      "revenue_period",
      "revenue_meaning",
      "profit_period",
      "profit_meaning",
    ]) {
      assert.equal((await save(admin1, { ...draft, id, [field]: "" })).status, 200);
      assert.equal((await publish()).status, 400, field);
    }
    assert.equal(
      (
        await save(admin1, {
          ...draft,
          id,
          address: "",
          revenue_amount: "",
          revenue_period: "",
          revenue_meaning: "",
          profit_amount: "",
          profit_period: "",
          profit_meaning: "",
          monthly_revenue_amount: "",
          monthly_net_profit_amount: "",
          public_email: "",
          public_email_approved: false,
        })
      ).status,
      200,
    );
    assert.equal((await publish()).status, 200);
    response = await fetch(detail);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /Kedai uji/);
    assert.match(html, /Tanyakan tentang bisnis ini/);
    assert.match(html, /Harga.*pemilik/i);
    assert.doesNotMatch(html, /Jalan uji/);
    response = await fetch(`${base}/api/photos/${photo}`);
    assert.equal(response.status, 200);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);
    assert.match(html, /Peralatan/);
    assert.match(html, /Properti/);
    assert.match(html, /Dikelola pemilik/);
    assert.match(html, /Satu outlet/);
    assert.match(html, /Coblong/);
    assert.match(html, /Pindah kota/);
    assert.match(html, /Belum diberikan/);
    assert.doesNotMatch(html, /pemilik@example\.test/);

    for (const field of ["business_name", "price_includes", "price_excludes", "whatsapp"]) {
      assert.equal((await save(admin2, { ...draft, id, [field]: " " })).status, 400, field);
    }
    assert.match(await (await fetch(detail)).text(), /Kedai uji/);
    response = await fetch(`${base}/api/photos/${photo}`, {
      method: "DELETE",
      headers: { ...(await httpAuthHeaders(admin1)), Origin: new URL(base).origin },
    });
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { code: "LAST_PUBLISHED_PHOTO" });
    assert.equal((await fetch(`${base}/api/photos/${photo}`)).status, 200);
    response = await fetch(`${base}/api/photos`, {
      method: "POST",
      headers: {
        ...(await httpAuthHeaders(admin2)),
        Origin: new URL(base).origin,
        "Content-Type": "image/png",
        "X-Listing-Id": id,
      },
      body: png,
    });
    assert.equal(response.status, 200);
    const addedPhoto = ((await response.json()) as { id: string }).id;
    assert.equal((await fetch(`${base}/api/photos/${addedPhoto}`)).status, 200);
    assert.equal(
      (
        await fetch(`${base}/api/photos/${addedPhoto}`, {
          method: "DELETE",
          headers: { ...(await httpAuthHeaders(admin2)), Origin: new URL(base).origin },
        })
      ).status,
      204,
    );
    assert.notEqual((await fetch(`${base}/api/photos/${addedPhoto}`)).status, 200);
    assert.equal(
      (await save(admin1, { ...draft, id, business_name: "Suntingan pertama" })).status,
      200,
    );
    assert.equal(
      (await save(admin2, { ...draft, id, business_name: "Suntingan terakhir" })).status,
      200,
    );
    assert.match(await (await fetch(detail)).text(), /Suntingan terakhir/);
    const unpublish = async (token: string | undefined) =>
      fetch(`${endpoint}/${id}/unpublish`, {
        method: "POST",
        headers: { ...(await httpAuthHeaders(token)), Origin: new URL(base).origin },
      });
    assert.equal((await unpublish(outsider)).status, 409);
    assert.equal(
      (await fetch(detail)).status,
      200,
      "another account cannot unpublish this listing",
    );
    assert.equal((await unpublish(admin2)).status, 200);
    assert.equal((await fetch(detail)).status, 404);
    assert.notEqual((await fetch(`${base}/api/photos/${photo}`)).status, 200);
    assert.equal(
      (await fetch(`${base}/api/photos/${photo}`, { headers: await httpAuthHeaders(admin1) }))
        .status,
      200,
    );

    const financialInput = {
      ...draft,
      id: "",
      monthly_revenue_amount: "88000000",
      monthly_net_profit_amount: "12000000",
      public_email_approved: true,
      public_email_approved_at: "2000-01-01T00:00:00.000Z",
    };
    response = await save(admin2, financialInput);
    assert.equal(response.status, 200);
    const financialId = ((await response.json()) as { id: string }).id;
    const financialDraft = (
      (await (await fetch(endpoint, { headers: await httpAuthHeaders(admin2) })).json()) as {
        listings: { id: string; public_email_approved_at: string | null }[];
      }
    ).listings.find((item) => item.id === financialId);
    assert.ok(financialDraft?.public_email_approved_at);
    assert.notEqual(financialDraft.public_email_approved_at, "2000-01-01T00:00:00.000Z");
    response = await fetch(`${base}/api/photos`, {
      method: "POST",
      headers: {
        ...(await httpAuthHeaders(admin2)),
        Origin: new URL(base).origin,
        "Content-Type": "image/png",
        "X-Listing-Id": financialId,
      },
      body: png,
    });
    assert.equal(response.status, 200);
    assert.equal(
      (
        await fetch(`${endpoint}/${financialId}/publish`, {
          method: "POST",
          headers: { ...(await httpAuthHeaders(admin2)), Origin: new URL(base).origin },
        })
      ).status,
      200,
    );
    const financialHtml = await (await fetch(`${base}/listings/${financialId}`)).text();
    assert.match(financialHtml, /Penjualan kotor/);
    assert.match(financialHtml, /Setelah biaya operasional/);
    assert.match(financialHtml, /per bulan/);
    assert.match(financialHtml, /Dilaporkan pemilik/);
    assert.match(financialHtml, /belum diverifikasi/);
    assert.match(financialHtml, /88000000/);
    assert.match(financialHtml, /12000000/);
    assert.match(financialHtml, /pemilik@example\.test/);
  },
);
