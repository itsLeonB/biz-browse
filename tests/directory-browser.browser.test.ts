import { test, expect } from "@playwright/test";
import { reportBrowserFailure } from "./browser-diagnostics.ts";

test.afterEach(reportBrowserFailure);

test("buyer filters acquisitions, changes presentation, and opens a listing", async ({ page }) => {
  const base = process.env.TEST_BASE_URL;
  if (!base) throw new Error("Set TEST_BASE_URL to the isolated test app");
  await page.goto(base);
  await expect(page.getByRole("heading", { name: /Bisnis yang tepat/ })).toBeVisible();
  await page.getByRole("link", { name: "Cari bisnis", exact: true }).click();
  await expect(page).toHaveURL(/\/explore/);
  await expect(page.locator("#q")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Warung Mawar Uji", exact: true })).toBeVisible();
  await page.locator("#q").fill("Warung");
  await page.getByRole("checkbox", { name: "Kuliner Uji" }).check();
  await page.getByRole("button", { name: "Terapkan filter" }).click();
  await expect(page).toHaveURL(/q=Warung/);
  await expect(page).toHaveURL(/category=2/);
  await expect(page.getByRole("heading", { name: "Warung Mawar Uji", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Salon Melati Uji", exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "Tampilan daftar" }).click();
  await expect(page).toHaveURL(/view=list/);
  await page.getByRole("link", { name: /Hapus filter Kuliner Uji/ }).click();
  await expect(page).not.toHaveURL(/category=/);
  await expect(page.getByRole("button", { name: "Simpan pencarian", exact: true })).toBeEnabled();
  await page.locator('a[href="/listings/10000000-0000-4000-8000-000000000001"]').click();
  await expect(page).toHaveURL(/\/listings\/10000000-0000-4000-8000-000000000001$/);
  await expect(page.locator("h1")).toHaveText("Warung Mawar Uji");
});

test("legacy directory filters redirect with repeated and encoded criteria intact", async ({
  page,
}) => {
  const base = process.env.TEST_BASE_URL;
  if (!base) throw new Error("Set TEST_BASE_URL to the isolated test app");
  await page.goto(`${base}/?category=2&city=2&minPrice=10&maxPrice=999999999`);
  await expect(page).toHaveURL(/\/explore\?/);
  await expect(page.getByRole("checkbox", { name: "Kuliner Uji" })).toBeChecked();
  await expect(page.locator("#city-2")).toBeChecked();
  await expect(page.locator("#minPrice")).toHaveValue("10");
  await expect(page.locator("#maxPrice")).toHaveValue("999999999");

  await page.goto(`${base}/?category=%5B%222%22%2C%223%22%5D&city=2&city=3`);
  await expect(page).toHaveURL(/\/explore\?/);
  await expect(page.getByRole("checkbox", { name: "Kuliner Uji" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Jasa Uji" })).toBeChecked();
  await expect(page.locator("#city-2")).toBeChecked();
  await expect(page.locator("#city-3")).toBeChecked();
  await expect(page.getByRole("heading", { name: "Warung Mawar Uji", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Salon Melati Uji", exact: true })).toBeVisible();
});
