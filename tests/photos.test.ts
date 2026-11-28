import { test } from "vitest";
import assert from "node:assert/strict";
import { httpAuthHeaders } from "./clerk-http-support";
import { jpeg, largeJpeg, largePng, largeWebp, png, webp } from "./image-fixtures";

const base = process.env.TEST_BASE_URL;
assert.ok(base, "Set TEST_BASE_URL to the isolated test app; see README.md");
const admin1 = process.env.TEST_ADMIN_1_SESSION_ID;
const admin2 = process.env.TEST_ADMIN_2_SESSION_ID;
const outsider = process.env.TEST_OUTSIDER_SESSION_ID;
const authenticated = process.env.TEST_AUTHENTICATED === "1";
if (authenticated) {
  assert.ok(admin1 && admin2 && outsider, "Set all three TEST_*_SESSION_ID values");
  assert.ok(process.env.TEST_CLERK_SECRET_KEY, "Set TEST_CLERK_SECRET_KEY");
}
const origin = new URL(base).origin;
const draft = {
  id: "",
  business_name: "Foto uji",
  description: "",
  asking_price: "",
  whatsapp: "",
  address: "",
  category_id: "",
  city_id: "",
  revenue_amount: "",
  revenue_period: "",
  revenue_meaning: "",
  profit_amount: "",
  profit_period: "",
  profit_meaning: "",
};

test(
  "admins manage private photos; outsiders cannot access them",
  {
    skip: !authenticated,
    timeout: 120_000,
  },
  async () => {
    let response = await fetch(`${base}/api/drafts`, {
      method: "POST",
      headers: {
        ...(await httpAuthHeaders(admin1)),
        Origin: origin,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(draft),
    });
    assert.equal(response.status, 200);
    const { id: listing } = (await response.json()) as { id: string };
    const upload = async (
      sessionId: string | undefined,
      body: BodyInit,
      type = "image/png",
      listingId = listing,
    ) =>
      fetch(`${base}/api/photos`, {
        method: "POST",
        headers: {
          ...(await httpAuthHeaders(sessionId)),
          Origin: origin,
          "Content-Type": type,
          "X-Listing-Id": listingId,
        },
        body,
      });
    assert.equal((await upload(outsider, png)).status, 404);
    response = await fetch(`${base}/api/photos?listing=${listing}`, {
      headers: await httpAuthHeaders(admin1),
    });
    assert.deepEqual(await response.json(), [], "denied upload did not add a photo");
    assert.equal((await upload(admin1, "bad")).status, 400);
    for (const [body, type] of [
      [Buffer.from([0xff, 0xd8, 0xff]), "image/jpeg"],
      [png.subarray(0, 8), "image/png"],
      [Buffer.from("RIFF\x04\x00\x00\x00WEBP", "binary"), "image/webp"],
      [png.subarray(0, 32), "image/png"],
      [jpeg.subarray(0, Math.floor(jpeg.length / 2)), "image/jpeg"],
      [webp.subarray(0, Math.floor(webp.length / 2)), "image/webp"],
      [largeJpeg, "image/jpeg"],
      [largePng, "image/png"],
      [largeWebp, "image/webp"],
      [png, "image/jpeg"],
    ] as const) {
      assert.equal((await upload(admin1, body, type)).status, 400, type);
    }
    assert.equal((await upload(admin1, Buffer.alloc(5 * 1024 * 1024 + 1))).status, 413);
    response = await fetch(`${base}/api/photos?listing=${listing}`, {
      headers: await httpAuthHeaders(admin1),
    });
    assert.deepEqual(await response.json(), [], "invalid uploads did not add photos");
    for (const [body, type] of [
      [jpeg, "image/jpeg"],
      [png, "image/png"],
      [webp, "image/webp"],
    ] as const) {
      const uploaded = await upload(admin1, body, type);
      assert.equal(uploaded.status, 200, type);
      const { id } = (await uploaded.json()) as { id: string };
      const stored: Response = await fetch(`${base}/api/photos/${id}`, {
        headers: await httpAuthHeaders(admin1),
      });
      assert.deepEqual(Buffer.from(await stored.arrayBuffer()), body);
      assert.equal(
        (
          await fetch(`${base}/api/photos/${id}`, {
            method: "DELETE",
            headers: { ...(await httpAuthHeaders(admin1)), Origin: origin },
          })
        ).status,
        204,
      );
    }
    assert.equal(
      (await upload(admin1, png, "image/png", "00000000-0000-4000-8000-000000000000")).status,
      404,
    );
    response = await upload(admin1, png);
    assert.equal(response.status, 200);
    const { id } = (await response.json()) as { id: string };
    const url = `${base}/api/photos/${id}`;
    response = await fetch(`${base}/api/photos?listing=${listing}`, {
      headers: await httpAuthHeaders(admin2),
    });
    assert.deepEqual(await response.json(), [{ id }]);
    assert.equal((await fetch(url)).status, 403);
    assert.equal((await fetch(url, { headers: await httpAuthHeaders(outsider) })).status, 403);
    assert.equal(
      (
        await fetch(url, {
          method: "DELETE",
          headers: { ...(await httpAuthHeaders(outsider)), Origin: origin },
        })
      ).status,
      404,
    );
    response = await fetch(url, { headers: await httpAuthHeaders(admin2) });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/png");
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);
    assert.equal(
      (
        await fetch(url, {
          method: "DELETE",
          headers: { ...(await httpAuthHeaders(admin2)), Origin: origin },
        })
      ).status,
      204,
    );
    assert.equal((await fetch(url, { headers: await httpAuthHeaders(admin1) })).status, 404);
    response = await fetch(`${base}/api/photos?listing=${listing}`, {
      headers: await httpAuthHeaders(admin1),
    });
    assert.deepEqual(await response.json(), []);
  },
);
