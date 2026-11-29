import { test, expect } from "@playwright/test";
import { clerk as clerkTesting, clerkSetup } from "@clerk/testing/playwright";
import {
  capturePhotoResponses,
  capturePhotoUploadStages,
  reportBrowserFailure,
  validatedListingId,
} from "./browser-diagnostics.ts";
import { png } from "./image-fixtures";

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testUsers, validateKeys, type ClerkTransport } from "./admin-browser-support.ts";

test.afterEach(reportBrowserFailure);

const secret = process.env.TEST_CLERK_SECRET_KEY;
const publishable = process.env.TEST_CLERK_PUBLISHABLE_KEY;

test.beforeAll(async () => {
  test.setTimeout(60_000);
  if (!secret || !publishable)
    throw new Error("Set TEST_CLERK_SECRET_KEY and TEST_CLERK_PUBLISHABLE_KEY");
  validateKeys(secret, publishable);
  process.env.CLERK_SECRET_KEY = secret;
  await clerkSetup({ secretKey: secret, publishableKey: publishable, dotenv: false });
});

test("buyers reopen saved searches in fresh contexts; admins and sellers reopen drafts", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(600_000);
  const dir = await mkdtemp(join(tmpdir(), "admin-browser-"));
  const project = `admin-browser-${randomBytes(6).toString("hex")}`;
  const userIds = [];
  const password = `Aa1!${randomBytes(18).toString("hex")}`;
  const email = `admin-${randomUUID()}+clerk_test@example.com`;
  let composeStarted = false;
  const clerk: ClerkTransport = async (path, options = {}) => {
    const response = await fetch(`https://api.clerk.com/v1${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
    });
    if (!response.ok)
      throw new Error(`Clerk ${options.method ?? "GET"} ${path}: ${response.status}`);
    return response.status === 204 ? null : response.json();
  };
  const users = testUsers(clerk, randomUUID());
  const compose = (...args: string[]) =>
    execFileSync(
      "docker",
      [
        "compose",
        "--project-directory",
        process.cwd(),
        "-p",
        project,
        "-f",
        "compose.test.yaml",
        "-f",
        join(dir, "browser-compose.json"),
        ...args,
      ],
      {
        env: {
          ...process.env,
          ENV_FILE: join(dir, "env"),
          DEV_VARS_FILE: join(dir, "dev.vars"),
        },
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 480_000,
      },
    );
  const retry = async (fn: () => Promise<boolean>, label: string, attempts = 150) => {
    for (let i = 0; i < attempts; i++) {
      try {
        const result = await fn();
        if (result) return result;
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error(`Timed out waiting for ${label}`);
  };
  try {
    const port = await new Promise<number>((resolve, reject) => {
      const server = createServer();
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        if (!address || typeof address === "string") {
          server.close();
          reject(new Error("Could not allocate a browser test port"));
          return;
        }
        server.close((error) => (error ? reject(error) : resolve(address.port)));
      });
    });
    await writeFile(
      join(dir, "browser-compose.json"),
      JSON.stringify({
        services: {
          app: {
            ports: [`127.0.0.1:${port}:${port}`],
            command: [
              "npm",
              "run",
              "dev",
              "--",
              "--host",
              "0.0.0.0",
              "--port",
              `${port}`,
              "--strictPort",
            ],
            healthcheck: {
              test: [
                "CMD",
                "node",
                "-e",
                `fetch('http://127.0.0.1:${port}/api/drafts').catch(() => process.exit(1))`,
              ],
            },
          },
        },
      }),
    );
    await writeFile(join(dir, "env"), `VITE_CLERK_PUBLISHABLE_KEY=${publishable}\n`, {
      mode: 0o600,
    });
    for (const address of [email, `admin-${randomUUID()}+clerk_test@example.com`]) {
      userIds.push(await users.create(address, password));
    }
    const sellerEmail = `seller-${randomUUID()}+clerk_test@example.com`;
    await users.create(sellerEmail, password);
    await writeFile(
      join(dir, "dev.vars"),
      `DATABASE_URL=postgres://directory_test:local_test_only@db:5432/directory_test\nCLERK_SECRET_KEY=${secret}\nVITE_CLERK_PUBLISHABLE_KEY=${publishable}\nADMIN_USER_IDS=${userIds.join(",")}\n`,
      { mode: 0o600 },
    );
    composeStarted = true;
    compose("up", "--build", "-d", "app");
    const base = `http://127.0.0.1:${port}`;
    await retry(async () => (await fetch(`${base}/api/drafts`)).status === 403, "test app", 300);
    await page.goto(base);
    await clerkTesting.signIn({ page, emailAddress: email });
    await page.goto(`${base}/explore?q=Warung&sort=price-asc&view=list`);
    await expect(page.getByRole("heading", { name: "Bisnis yang tersedia" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Warung Mawar Uji/ })).toBeVisible();
    const saveSearchButton = page.getByRole("button", { name: "Simpan pencarian" });
    await expect(saveSearchButton).toBeEnabled();
    await page.getByLabel("Simpan pencarian ini").fill("Peluang Warung");
    const formValid = await page
      .locator(".save-search-form")
      .evaluate((form) => (form as HTMLFormElement).checkValidity());
    assert.equal(formValid, true, "saved-search form passes browser validation");
    const savedSearchRequest = page.waitForRequest(
      (request) =>
        new URL(request.url()).pathname === "/api/saved-searches" && request.method() === "POST",
      { timeout: 15_000 },
    );
    await saveSearchButton.click();
    const request = await savedSearchRequest.catch(() => null);
    assert.ok(
      request,
      `named search POST did not start; status: ${await page.locator(".save-search-form [role=status]").textContent()}; path: ${new URL(page.url()).pathname}`,
    );
    const response = await request.response();
    assert.ok(response, "named search request did not receive an HTTP response");
    assert.equal(response.status(), 200, `named search save returned ${response.status()}`);
    await expect(page.getByText("Pencarian tersimpan di profil pembeli.")).toBeVisible();
    const authState = await page.context().storageState();
    const freshContext = await browser.newContext({ storageState: authState });
    try {
      const freshPage = await freshContext.newPage();
      await freshPage.goto(`${base}/profile`);
      await expect(freshPage.getByRole("button", { name: "Pencarian tersimpan" })).toBeVisible();
      await freshPage.getByRole("button", { name: "Pencarian tersimpan" }).click();
      await expect(
        freshPage.getByRole("heading", { name: "Peluang Warung", level: 3 }),
      ).toBeVisible();
      await expect(freshPage.getByRole("link", { name: "Buka pencarian" })).toHaveAttribute(
        "href",
        "/explore?q=Warung&sort=price-asc&view=list",
      );
      await freshPage.getByRole("link", { name: "Buka pencarian" }).click();
      await expect(freshPage).toHaveURL(/\/explore\?q=Warung&sort=price-asc&view=list$/);
      await expect(freshPage.getByLabel("Cari bisnis")).toHaveValue("Warung");
      await expect(freshPage.getByRole("link", { name: /Warung Mawar Uji/ })).toBeVisible();
      await expect(freshPage.getByRole("link", { name: "Tampilan daftar" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      await freshPage.goto(`${base}/profile`);
      await freshPage.getByRole("button", { name: "Pencarian tersimpan" }).click();
      await freshPage.getByRole("button", { name: "Hapus" }).click();
      await expect(freshPage.getByText("Pencarian dihapus.")).toBeVisible();
      await freshPage.reload();
      await freshPage.getByRole("button", { name: "Pencarian tersimpan" }).click();
      await expect(freshPage.getByText(/Belum ada pencarian tersimpan/)).toBeVisible();
    } finally {
      await freshContext.close();
    }
    await page.getByRole("button", { name: "Simpan Warung Mawar Uji" }).click();
    await expect(page.getByRole("button", { name: "Hapus Warung Mawar Uji" })).toBeVisible();
    await page.goto(`${base}/profile`);
    await expect(page.getByRole("link", { name: /Warung Mawar Uji/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Listing tersimpan", level: 2 })).toBeVisible();
    await page.getByRole("button", { name: "Penjual" }).click();
    await expect(page.getByRole("heading", { name: "Profil penjual", level: 2 })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Profil penjual", level: 2 })).toBeVisible();
    await page.getByRole("button", { name: "Pembeli" }).click();
    await expect(page.getByRole("link", { name: /Warung Mawar Uji/ })).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: "Hapus Warung Mawar Uji" }).click();
    await expect(page.getByText("Belum ada listing tersimpan.")).toBeVisible();
    await page.goto(`${base}/admin`);
    await expect(page.locator("#business_name")).toBeVisible({
      timeout: 30_000,
    });
    const name = `Kedai uji ${randomUUID()}`;
    await page.locator("#business_name").fill(name);
    await page.locator("#description").fill("Deskripsi tersimpan");
    await page.locator("#asking_price").fill("120000000");
    await expect.poll(() => page.locator("#category option").count()).toBeGreaterThan(1);
    await expect.poll(() => page.locator("#city option").count()).toBeGreaterThan(1);
    for (const id of ["category", "city"]) await page.locator(`#${id}`).selectOption({ index: 1 });
    const selected = await Promise.all(
      ["category", "city"].map((id) => page.locator(`#${id}`).inputValue()),
    );
    await page.locator('button[type="submit"]').click();
    await expect(page.getByText("Listing tersimpan.")).toBeVisible();
    await page.reload();
    await page.locator("li button").filter({ hasText: name }).click();
    await expect(page.locator("#business_name")).toHaveValue(name);
    await expect(page.locator("#description")).toHaveValue("Deskripsi tersimpan");
    await expect(page.locator("#asking_price")).toHaveValue("120000000");
    assert.deepEqual(
      await Promise.all(["category", "city"].map((id) => page.locator(`#${id}`).inputValue())),
      selected,
    );
    const sellerPage = await browser.newPage();
    const photoResponses = capturePhotoResponses(sellerPage);
    const photoUploadStages = capturePhotoUploadStages(sellerPage);
    try {
      await sellerPage.goto(base);
      await clerkTesting.signIn({ page: sellerPage, emailAddress: sellerEmail });
      await sellerPage.goto(`${base}/sell`);
      await expect(sellerPage.getByLabel("Model operasional")).toBeEnabled();
      await sellerPage.getByLabel("Model operasional").fill("Dikelola pemilik");
      await sellerPage.getByLabel("Skala bisnis").fill("Satu outlet");
      await sellerPage.getByLabel("Judul listing").fill("Draf seller tahan reload");
      await sellerPage.getByLabel("Deskripsi bisnis").fill("Usaha yang dikelola pemilik.");
      await sellerPage.getByLabel("Industri").selectOption({ index: 1 });
      await sellerPage.getByRole("button", { name: "Lanjut" }).click();
      await sellerPage.getByLabel("Kota").selectOption({ index: 1 });
      await sellerPage.getByLabel("Kecamatan").fill("Coblong");
      await sellerPage.getByLabel(/Usia bisnis \(tahun/).fill("4");
      await sellerPage.getByLabel(/Jumlah staf/).fill("2");
      await sellerPage.getByLabel("Harga yang diminta (IDR)").fill("100000000");
      await sellerPage.getByLabel("Aset yang termasuk dalam harga").fill("Peralatan");
      await sellerPage.getByLabel("Alasan penjualan").fill("Pindah kota");
      await sellerPage.getByRole("button", { name: "Lanjut" }).click();
      await sellerPage
        .getByLabel("WhatsApp pemilik (kode negara dan angka saja)")
        .fill("628123456789");
      await sellerPage.getByRole("button", { name: "Simpan draf" }).click();
      await expect(sellerPage.getByText("Draf tersimpan.")).toBeVisible();
      await sellerPage.locator('input[type="file"]').setInputFiles({
        name: "seller.png",
        mimeType: "image/png",
        buffer: png,
      });
      await expect(sellerPage.getByText("Foto tersimpan.", { exact: true })).toBeVisible();
      const savedDraft = await sellerPage.evaluate(async () => {
        const response = await fetch("/api/drafts", { cache: "no-store" });
        if (!response.ok) return { status: response.status, found: false };
        const data = (await response.json()) as { listings: { business_name: string }[] };
        return {
          status: response.status,
          found: data.listings.some((item) => item.business_name === "Draf seller tahan reload"),
        };
      });
      assert.deepEqual(savedDraft, { status: 200, found: true });
      await sellerPage.reload();
      await expect(sellerPage.getByLabel("Judul listing")).toHaveValue("Draf seller tahan reload");
      await sellerPage.getByRole("button", { name: "3. Kontak dan foto" }).click();
      await expect(
        sellerPage.getByLabel("WhatsApp pemilik (kode negara dan angka saja)"),
      ).toHaveValue("628123456789");
      await expect(sellerPage.getByAltText("Foto bisnis")).toBeVisible();
      await sellerPage.getByRole("button", { name: "4. Pratinjau" }).click();
      await expect(
        sellerPage.getByRole("status").filter({ hasText: "Siap dikirim untuk ditinjau admin." }),
      ).toBeVisible();
      const submissionRequest = sellerPage.waitForRequest(
        (request) =>
          new URL(request.url()).pathname.endsWith("/submit") && request.method() === "POST",
        { timeout: 15_000 },
      );
      await sellerPage.getByRole("button", { name: "Kirim untuk ditinjau" }).click();
      const request = await submissionRequest.catch(() => null);
      assert.ok(
        request,
        `seller submission did not start; status: ${(await sellerPage.getByRole("status").allTextContents()).join(" | ")}`,
      );
      const response = await request.response();
      assert.ok(response, "seller submission did not receive an HTTP response");
      assert.equal(response.status(), 200, `seller submission returned ${response.status()}`);
      await expect(
        sellerPage.getByText(
          "Pengajuan terkirim. Listing tetap pribadi sampai admin menyetujuinya.",
        ),
      ).toBeVisible();
      const sellerListing = sellerPage.getByLabel("Pilih draf tersimpan");
      const listingId = await sellerListing.inputValue();
      await page.goto(`${base}/admin`);
      await page.getByRole("button", { name: /Draf seller tahan reload/ }).click();
      await expect(page.getByRole("heading", { name: "Tinjauan pengajuan" })).toBeVisible();
      await expect(page.getByAltText("Foto bisnis 1")).toBeVisible();
      await page
        .getByLabel("Alasan pengembalian kepada penjual")
        .fill("Tambahkan rincian aset yang termasuk.");
      await page.getByRole("button", { name: "Kembalikan dengan alasan" }).click();
      await expect(
        page.getByRole("status").filter({ hasText: "Listing dikembalikan kepada penjual." }),
      ).toBeVisible();
      await sellerPage.reload();
      await expect(
        sellerPage.getByText("Alasan status: Tambahkan rincian aset yang termasuk."),
      ).toBeVisible();
      await sellerPage.getByRole("button", { name: "1. Informasi bisnis" }).click();
      await sellerPage
        .getByLabel("Deskripsi bisnis")
        .fill("Usaha yang dikelola pemilik dengan peralatan lengkap.");
      await sellerPage.getByRole("button", { name: "Simpan draf" }).click();
      await expect(
        sellerPage.getByText("Draf tersimpan. Draf hanya dapat dilihat oleh Anda dan admin."),
      ).toBeVisible();
      await sellerPage.getByRole("button", { name: "4. Pratinjau" }).click();
      await sellerPage.getByRole("button", { name: "Kirim untuk ditinjau" }).click();
      await expect(
        sellerPage.getByText(
          "Pengajuan terkirim. Listing tetap pribadi sampai admin menyetujuinya.",
        ),
      ).toBeVisible();
      await page.goto(`${base}/admin`);
      await page.getByRole("button", { name: /Draf seller tahan reload/ }).click();
      await page.getByRole("button", { name: "Setujui dan terbitkan" }).click();
      await expect(
        page.getByRole("status").filter({ hasText: "Listing disetujui dan kini publik." }),
      ).toBeVisible();
      await sellerPage.goto(`${base}/listings/${listingId}`);
      await expect(
        sellerPage.getByRole("heading", { name: "Draf seller tahan reload" }),
      ).toBeVisible();
      const publicPage = await browser.newPage();
      try {
        await sellerPage.goto(`${base}/sell`);
        await expect(sellerPage.getByLabel("Judul listing")).toHaveValue(
          "Draf seller tahan reload",
        );
        await sellerPage.getByLabel("Judul listing").fill("Revisi seller menunggu persetujuan");
        await sellerPage.getByRole("button", { name: "Simpan draf" }).click();
        await expect(
          sellerPage.getByText("Draf tersimpan. Draf hanya dapat dilihat oleh Anda dan admin."),
        ).toBeVisible();
        await publicPage.goto(`${base}/listings/${listingId}`);
        await expect(
          publicPage.getByRole("heading", { name: "Draf seller tahan reload" }),
        ).toBeVisible();
        await page.goto(`${base}/admin`);
        await page.getByRole("button", { name: /Revisi seller menunggu persetujuan/ }).click();
        await page
          .getByLabel("Alasan pengembalian kepada penjual")
          .fill("Perjelas deskripsi revisi.");
        await page.getByRole("button", { name: "Kembalikan dengan alasan" }).click();
        await expect(
          page.getByRole("status").filter({ hasText: "Listing dikembalikan kepada penjual." }),
        ).toBeVisible();
        await publicPage.reload();
        await expect(
          publicPage.getByRole("heading", { name: "Draf seller tahan reload" }),
        ).toBeVisible();
        await sellerPage.reload();
        await expect(
          sellerPage.getByText("Alasan status: Perjelas deskripsi revisi."),
        ).toBeVisible();
        await sellerPage
          .getByLabel("Deskripsi bisnis")
          .fill("Rincian revisi untuk usaha yang tetap beroperasi.");
        await sellerPage.getByRole("button", { name: "Simpan draf" }).click();
        await expect(
          sellerPage.getByText("Draf tersimpan. Draf hanya dapat dilihat oleh Anda dan admin."),
        ).toBeVisible();
        await page.goto(`${base}/admin`);
        await page.getByRole("button", { name: /Revisi seller menunggu persetujuan/ }).click();
        await page.getByRole("button", { name: "Setujui dan terbitkan" }).click();
        await expect(
          page.getByRole("status").filter({ hasText: "Listing disetujui dan kini publik." }),
        ).toBeVisible();
        await publicPage.reload();
        await expect(
          publicPage.getByRole("heading", { name: "Revisi seller menunggu persetujuan" }),
        ).toBeVisible();
        await sellerPage.goto(`${base}/sell`);
        await expect(sellerPage.getByLabel("Judul listing")).toHaveValue(
          "Revisi seller menunggu persetujuan",
        );
        await sellerPage.getByLabel("Judul listing").fill("Revisi sebelum penarikan");
        await sellerPage.getByRole("button", { name: "Simpan draf" }).click();
        await expect(
          sellerPage.getByText("Draf tersimpan. Draf hanya dapat dilihat oleh Anda dan admin."),
        ).toBeVisible();
        await page.goto(`${base}/admin`);
        await page.getByRole("button", { name: /Revisi sebelum penarikan/ }).click();
        await expect(page.getByRole("button", { name: "Setujui dan terbitkan" })).toBeEnabled();
        await sellerPage.getByRole("button", { name: "Tarik listing dari publik" }).click();
        await expect(
          sellerPage.getByText("Listing tidak lagi publik. Revisi tersimpan dan dapat diedit."),
        ).toBeVisible();
        assert.equal((await publicPage.goto(`${base}/listings/${listingId}`))?.status(), 404);
        const staleReview = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname.endsWith("/review") &&
            response.request().method() === "POST",
        );
        await page.getByRole("button", { name: "Setujui dan terbitkan" }).click();
        assert.equal((await staleReview).status(), 409);
        assert.equal((await publicPage.reload())?.status(), 404);
      } finally {
        await publicPage.close();
      }
    } catch (error) {
      try {
        const selectedListingId = validatedListingId(
          await sellerPage
            .getByLabel("Pilih draf tersimpan")
            .inputValue({ timeout: 1000 })
            .catch(() => null),
        );
        await reportBrowserFailure(
          { page: sellerPage },
          {
            status: "failed",
            expectedStatus: "passed",
            outputPath: () => info.outputPath("seller", "browser-failure.json"),
          },
          {
            selectedListingId,
            photoResponses: await photoResponses(),
            photoUploadStages: photoUploadStages(),
          },
          true,
        );
      } catch {
        console.error("Seller failure details unavailable.");
      }
      throw error;
    } finally {
      await sellerPage.close();
    }
  } finally {
    const failures = [];
    if (composeStarted) {
      try {
        compose("down", "--volumes", "--remove-orphans");
      } catch {
        failures.push("isolated Docker project");
      }
    }
    failures.push(...(await users.cleanup()));
    await rm(dir, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
    assert.deepEqual(failures, [], "Cleanup failed; remove the listed resources manually");
  }
});
