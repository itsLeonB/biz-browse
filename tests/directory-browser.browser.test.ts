import { test, expect } from "@playwright/test";
import { reportBrowserFailure } from "./browser-diagnostics.ts";

test.afterEach(reportBrowserFailure);

test("buyer filters the directory and opens a listing", async ({ page }) => {
  const base = process.env.TEST_BASE_URL;
  if (!base) throw new Error("Set TEST_BASE_URL to the isolated test app");
  await page.goto(base);
  await expect(page.getByRole("heading", { name: /Bisnis yang tepat/ })).toBeVisible();
  await page.getByRole("link", { name: "Cari bisnis", exact: true }).click();
  await expect(page).toHaveURL(/\/explore/);
  await expect(page.locator("#category")).toBeVisible();
  await expect(page.getByText("Warung Mawar Uji").first()).toBeVisible();
  await page.locator("#category").selectOption("2");
  await page.locator("form").evaluate((form) => {
    if (!(form instanceof HTMLFormElement)) throw new Error("Expected a form");
    form.requestSubmit();
  });
  await expect(page).toHaveURL(/category=2/);
  await expect(page.getByText("Warung Mawar Uji").first()).toBeVisible();
  await expect(page.getByText("Salon Melati Uji")).toHaveCount(0);
  await page.getByRole("link", { name: /Warung Mawar Uji/ }).click();
  await expect(page).toHaveURL(/\/listings\/10000000-0000-4000-8000-000000000001$/);
  await expect(page.locator("h1")).toHaveText("Warung Mawar Uji");
});

test("legacy directory filters redirect to explore", async ({ page }) => {
  const base = process.env.TEST_BASE_URL;
  if (!base) throw new Error("Set TEST_BASE_URL to the isolated test app");
  await page.goto(`${base}/?category=2&city=1&minPrice=10&maxPrice=999999999`);
  await expect(page).toHaveURL(/\/explore\?/);
  await expect(page.locator("#category")).toHaveValue("2");
  await expect(page.locator("#city")).toHaveValue("1");
  await expect(page.locator("#minPrice")).toHaveValue("10");
  await expect(page.locator("#maxPrice")).toHaveValue("999999999");

  await page.goto(`${base}/?category=%5B%222%22%5D&city=1&city=2`);
  await expect(page).toHaveURL(/\/explore\?/);
  const params = new URL(page.url()).searchParams;
  expect(params.get("category")).toBe('["2"]');
  expect(params.getAll("city")).toEqual(["1", "2"]);
});
