import { test, expect } from "@playwright/test";
import { reportBrowserFailure } from "./browser-diagnostics.ts";

test.afterEach(reportBrowserFailure);

test("pending name returns only with its own search", async ({ page }) => {
  const base = process.env.TEST_BASE_URL;
  if (!base) throw new Error("Set TEST_BASE_URL to the isolated test app");
  await page.route("**/api/saved-searches", (route) => route.fulfill({ status: 401 }));
  await page.route("**/sign-in?**", (route) =>
    route.fulfill({ contentType: "text/html", body: "Sign in" }),
  );
  await page.goto(`${base}/explore?q=kopi`);
  await page.locator("#saved-search-name").fill("Kopi");
  await page.getByRole("button", { name: "Simpan pencarian" }).click();
  await expect(page).toHaveURL(/\/sign-in\?/);
  await page.goto(`${base}/explore?q=roti`);
  await expect(page.locator("#saved-search-name")).toHaveValue("");
  await page.goto(`${base}/explore?q=kopi`);
  await expect(page.locator("#saved-search-name")).toHaveValue("Kopi");
});

test("storage errors do not block sign-in or hide a successful save", async ({ page }) => {
  const base = process.env.TEST_BASE_URL;
  if (!base) throw new Error("Set TEST_BASE_URL to the isolated test app");
  await page.addInitScript(() => {
    for (const method of ["getItem", "setItem", "removeItem"] as const) {
      Storage.prototype[method] = () => {
        throw new Error("Storage blocked");
      };
    }
  });
  await page.route("**/api/saved-searches", (route) => route.fulfill({ status: 200, body: "{}" }));
  await page.goto(`${base}/explore?q=kopi`);
  await page.locator("#saved-search-name").fill("Kopi");
  await page.getByRole("button", { name: "Simpan pencarian" }).click();
  await expect(page.getByText("Pencarian tersimpan di profil pembeli.")).toBeVisible();
  await page.unroute("**/api/saved-searches");
  await page.route("**/api/saved-searches", (route) => route.fulfill({ status: 401 }));
  await page.route("**/sign-in?**", (route) =>
    route.fulfill({ contentType: "text/html", body: "Sign in" }),
  );
  await page.locator("#saved-search-name").fill("Kopi");
  await page.getByRole("button", { name: "Simpan pencarian" }).click();
  await expect(page).toHaveURL(/\/sign-in\?/);
});
