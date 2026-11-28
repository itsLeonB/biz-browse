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
      firstSeller &&
        secondSeller &&
        process.env.TEST_ADMIN_1_SESSION_ID &&
        process.env.TEST_CATEGORY_ID &&
        process.env.TEST_CITY_ID,
    );
    const first = await httpAuthHeaders(firstSeller);
    const second = await httpAuthHeaders(secondSeller);
    const admin = await httpAuthHeaders(process.env.TEST_ADMIN_1_SESSION_ID);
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
    const adminSeller = (await (
      await fetch(`${base}/api/drafts?scope=seller`, { headers: admin })
    ).json()) as { listings: { id: string }[] };
    assert.ok(!adminSeller.listings.some((listing) => listing.id === id));
    const submissionToken = async () => {
      const data = (await (await fetch(`${base}/api/drafts`, { headers: admin })).json()) as {
        listings: { id: string; submission_token: string }[];
      };
      const token = data.listings.find((item) => item.id === id)?.submission_token;
      assert.ok(token);
      return token;
    };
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
          headers: { ...first, Origin: origin },
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${base}/api/drafts/${id}/review`, {
          method: "POST",
          headers: { ...admin, Origin: origin, "Content-Type": "application/json" },
          body: JSON.stringify({ action: "approve", submissionToken: await submissionToken() }),
        })
      ).status,
      200,
    );
    const publicPage = await fetch(`${base}/listings/${id}`);
    assert.equal(publicPage.status, 200);
    assert.match(await publicPage.text(), /Draf milik penjual/);
    const revision = {
      ...draft,
      id,
      business_name: "Revisi privat",
      description: "Isi revisi privat",
    };
    assert.equal((await save(first, revision)).status, 200);
    const pendingData = (await (await fetch(`${base}/api/drafts`, { headers: first })).json()) as {
      listings: { id: string; business_name: string; review_status: string; published: boolean }[];
    };
    const pendingRevision = pendingData.listings.find((item) => item.id === id);
    assert.equal(pendingRevision?.business_name, "Revisi privat");
    assert.equal(pendingRevision?.review_status, "pending");
    assert.equal(pendingRevision?.published, true);
    const pendingPublicPage = await fetch(`${base}/listings/${id}`);
    assert.equal(pendingPublicPage.status, 200);
    const pendingPublicHtml = await pendingPublicPage.text();
    assert.match(pendingPublicHtml, /Draf milik penjual/);
    assert.doesNotMatch(pendingPublicHtml, /Revisi privat/);
    assert.equal((await fetch(`${base}/api/photos/${photoId}`)).status, 200);
    const revisedUpload = await upload(first);
    assert.equal(revisedUpload.status, 200);
    const { id: revisionPhotoId } = (await revisedUpload.json()) as { id: string };
    assert.equal((await fetch(`${base}/api/photos/${revisionPhotoId}`)).status, 403);
    assert.equal(
      (await fetch(`${base}/api/photos/${revisionPhotoId}`, { headers: second })).status,
      403,
    );
    assert.equal(
      (await fetch(`${base}/api/photos/${revisionPhotoId}`, { headers: first })).status,
      200,
    );
    assert.equal((await save(second, { ...revision, business_name: "Diambil lagi" })).status, 404);
    assert.equal(
      (
        await fetch(`${base}/api/drafts/${id}/review`, {
          method: "POST",
          headers: { ...admin, Origin: origin, "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "return",
            reason: "Perjelas rincian aset.",
            submissionToken: await submissionToken(),
          }),
        })
      ).status,
      200,
    );
    const returnedData = (await (await fetch(`${base}/api/drafts`, { headers: first })).json()) as {
      listings: { review_reason: string }[];
    };
    assert.match(returnedData.listings[0].review_reason, /Perjelas rincian aset/);
    assert.match(await (await fetch(`${base}/listings/${id}`)).text(), /Draf milik penjual/);
    assert.equal((await save(first, revision)).status, 200);
    assert.equal(
      (
        await fetch(`${base}/api/drafts/${id}/review`, {
          method: "POST",
          headers: { ...admin, Origin: origin, "Content-Type": "application/json" },
          body: JSON.stringify({ action: "approve", submissionToken: await submissionToken() }),
        })
      ).status,
      200,
    );
    assert.match(await (await fetch(`${base}/listings/${id}`)).text(), /Revisi privat/);
    assert.equal((await fetch(`${base}/api/photos/${revisionPhotoId}`)).status, 200);
    const nextRevision = { ...revision, business_name: "Revisi kedua" };
    assert.equal((await save(first, nextRevision)).status, 200);
    const secondRevisionUpload = await upload(first);
    assert.equal(secondRevisionUpload.status, 200);
    const { id: secondRevisionPhotoId } = (await secondRevisionUpload.json()) as { id: string };
    assert.equal((await fetch(`${base}/api/photos/${secondRevisionPhotoId}`)).status, 403);
    assert.match(await (await fetch(`${base}/listings/${id}`)).text(), /Revisi privat/);
    assert.doesNotMatch(await (await fetch(`${base}/listings/${id}`)).text(), /Revisi kedua/);
    assert.equal(
      (
        await fetch(`${base}/api/drafts/${id}/unpublish`, {
          method: "POST",
          headers: { ...second, Origin: origin },
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await fetch(`${base}/api/drafts/${id}/unpublish`, {
          method: "POST",
          headers: { ...first, Origin: origin },
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${base}/api/drafts/${id}/review`, {
          method: "POST",
          headers: { ...admin, Origin: origin, "Content-Type": "application/json" },
          body: JSON.stringify({ action: "approve", submissionToken: await submissionToken() }),
        })
      ).status,
      409,
    );
    assert.equal((await fetch(`${base}/listings/${id}`)).status, 404);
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
          body: JSON.stringify({ action: "approve", submissionToken: await submissionToken() }),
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
    assert.equal((await fetch(`${base}/api/photos/${photoId}`, { headers: first })).status, 200);
    assert.equal(
      (
        await fetch(`${base}/api/drafts/${id}/submit`, {
          method: "POST",
          headers: { ...first, Origin: origin },
        })
      ).status,
      409,
    );
  },
);
