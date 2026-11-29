import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import { createServer } from "node:http";
import assert from "node:assert/strict";

test("seller keeps edits and draft identity during delayed saves", async ({ page }) => {
  const bundle = await build({
    stdin: {
      contents: `import React from 'react'; import {createRoot} from 'react-dom/client'; import {Route} from './src/routes/sell.tsx'; window.act=React.act; createRoot(document.getElementById('root')).render(React.createElement(Route.component));`,
      resolveDir: process.cwd(),
      loader: "jsx",
    },
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
    jsx: "automatic",
    plugins: [
      {
        name: "route-stubs",
        setup(build) {
          build.onResolve({ filter: /auth\.server$/ }, () => ({ path: "auth", namespace: "stub" }));
          build.onResolve({ filter: /^@tanstack\/react-(router|start)$/ }, (args) => ({
            path: args.path,
            namespace: "stub",
          }));
          build.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({
            contents:
              args.path === "auth"
                ? "export const isSignedIn = () => true;"
                : args.path.includes("router")
                  ? "export const createFileRoute = () => options => options; export const redirect = () => {};"
                  : "export const createServerFn = () => ({handler: () => {}});",
            loader: "js",
          }));
        },
      },
    ],
  });
  const server = createServer((req, res) => {
    res.setHeader("Content-Type", req.url === "/bundle.js" ? "text/javascript" : "text/html");
    res.end(
      req.url === "/bundle.js"
        ? bundle.outputFiles[0].text
        : '<div id="root"></div><script src="/bundle.js"></script>',
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await page.addInitScript(() => {
      const w = window as any;
      w.confirm = () => false;
      w.submitStatuses = [400, 400, 200];
      w.records = [
        { id: "a", business_name: "A", asking_price: "0", submission_token: "token-a" },
        {
          id: "b",
          business_name: "B",
          published: true,
          publication_version: 1,
          review_status: "pending",
          submission_token: "token-b",
        },
      ];
      w.fetch = async (url: string, opts: RequestInit = {}) => {
        if (url.startsWith("/api/photos?")) {
          if (w.testUpload) {
            if (w.delayRefresh)
              return new Promise((resolve) => {
                w.finishRefresh = () => resolve(Response.json([{ id: "uploaded" }]));
              });
            return Response.json([]);
          }
          const id = new URL(url, location.href).searchParams.get("listing");
          if (w.delayA && id === "a") {
            w.delayA = false;
            return new Promise((resolve, reject) => {
              w.finishPhotos = async (fail = false) => {
                w.IS_REACT_ACT_ENVIRONMENT = true;
                try {
                  await w.act(async () => {
                    if (fail) reject(new Error("old selection failed"));
                    else resolve(Response.json([{ id: "old-a" }]));
                  });
                } finally {
                  w.IS_REACT_ACT_ENVIRONMENT = false;
                }
              };
            });
          }
          if (w.failPhotos) throw new Error("reload failed");
          return Response.json([{ id: `photo-${id}` }]);
        }
        if (url === "/api/photos" && opts.method === "POST" && w.testUpload) {
          const action = JSON.parse(String(opts.body)).action;
          if (action === "prepare")
            return new Promise((resolve) => {
              w.finishPrepare = () =>
                resolve(Response.json({ uploadId: "upload", url: "/upload" }));
            });
          w.delayRefresh = true;
          return Response.json({ id: "uploaded" });
        }
        if (url.startsWith("/api/photos/") && opts.method === "DELETE") {
          if (w.failDelete) throw new Error("delete failed");
          return new Response(null, { status: 204 });
        }
        if (url.endsWith("/submit")) {
          const status = w.submitStatuses.shift() ?? 400;
          if (status === 200) {
            const record = w.records.find((item: any) => item.id === url.split("/")[3]);
            record.review_status = "pending";
            record.review_reason = null;
          }
          return new Response(null, { status });
        }
        if (url.endsWith("/unpublish")) {
          const record = w.records.find((item: any) => item.id === url.split("/")[3]);
          record.published = false;
          record.review_status = "returned";
          return new Response(null, { status: 204 });
        }
        if (url === "/api/drafts" && opts.method === "POST") {
          w.posts = [...(w.posts || []), JSON.parse(String(opts.body))];
          if (w.saveStatus) return new Response(null, { status: w.saveStatus });
          const submitted = JSON.parse(String(opts.body));
          const persist = () => {
            const id = submitted.id || "new-id";
            w.records = [...w.records.filter((item: any) => item.id !== id), { ...submitted, id }];
            return Response.json({ id });
          };
          if (w.autoSave) return persist();
          return new Promise((resolve) => {
            w.finishSave = () => resolve(persist());
          });
        }
        if (url === "/api/drafts?scope=seller")
          return w.failRefresh
            ? new Response(null, { status: 503 })
            : Response.json({ listings: w.records, categories: [], cities: [] });
        return new Response(null, { status: 204 });
      };
    });
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    await page.goto(`http://127.0.0.1:${address.port}/`);
    const selector = page.getByLabel("Pilih draf tersimpan");
    await expect(selector).toHaveValue("a");
    await page.evaluate(() => {
      (window as any).testUpload = true;
    });
    await selector.selectOption("b");
    await selector.selectOption("a");
    await page.getByRole("button", { name: /Kontak dan foto/ }).click();
    await expect(page.getByText("0 foto tersimpan.")).toBeVisible();
    await page.locator('input[type="file"]').setInputFiles({
      name: "photo.png",
      mimeType: "image/png",
      buffer: Buffer.from("synthetic"),
    });
    await page.waitForFunction(() => Boolean((window as any).finishPrepare));
    const uploadSuccess = page.getByText("Foto tersimpan.", { exact: true });
    let successVisible = false;
    const successWait = uploadSuccess.waitFor().then(() => {
      successVisible = true;
    });
    expect(await uploadSuccess.count()).toBe(0);
    expect(successVisible).toBe(false);
    await page.evaluate(() => (window as any).finishPrepare());
    await page.waitForFunction(() => Boolean((window as any).finishRefresh));
    expect(await uploadSuccess.count()).toBe(0);
    expect(successVisible).toBe(false);
    await page.evaluate(() => (window as any).finishRefresh());
    await successWait;
    await expect(page.getByAltText("Foto bisnis")).toBeVisible();
    await page.evaluate(() => {
      (window as any).testUpload = false;
    });
    await page.getByRole("button", { name: /Pratinjau/ }).click();
    await expect(page.getByText("Harga yang diminta: Rp 0", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: /Informasi bisnis/ }).click();
    const name = page.locator('[name="business_name"]');
    await name.fill("First edit");
    await page.getByRole("button", { name: "Simpan draf" }).click();
    await expect(selector).toBeDisabled();
    await name.fill("Edit during save");
    await page.evaluate(() => {
      (window as any).failRefresh = true;
      (window as any).finishSave();
    });
    await expect(selector).toBeEnabled();
    await selector.selectOption("b");
    await expect(name).toHaveValue("Edit during save");
    await expect(selector).toHaveValue("a");
    await page.evaluate(() => {
      (window as any).confirm = () => true;
      (window as any).delayA = true;
    });
    await selector.selectOption("b");
    await selector.selectOption("a");
    await expect(name).toHaveValue("First edit");
    await page.waitForFunction(() => Boolean((window as any).finishPhotos));
    await selector.selectOption("b");
    await expect(page.getByRole("button", { name: "Simpan draf" })).toBeEnabled();
    await page.getByRole("button", { name: /Kontak dan foto/ }).click();
    await expect(page.locator('img[src="/api/photos/photo-b"]')).toBeVisible();
    await page.evaluate(() => (window as any).finishPhotos());
    await expect(page.locator('img[src="/api/photos/old-a"]')).toHaveCount(0);
    await expect(page.locator('img[src="/api/photos/photo-b"]')).toBeVisible();
    await page.evaluate(() => {
      (window as any).delayA = true;
      (window as any).finishPhotos = null;
    });
    await selector.selectOption("a");
    await page.waitForFunction(() => Boolean((window as any).finishPhotos));
    await selector.selectOption("b");
    await expect(page.locator('img[src="/api/photos/photo-b"]')).toBeVisible();
    await page.evaluate(() => (window as any).finishPhotos(true));
    await expect(
      page.getByRole("status").filter({ hasText: "Foto draf tidak dapat dimuat" }),
    ).toHaveCount(0);
    await expect(page.locator('img[src="/api/photos/photo-b"]')).toBeVisible();
    await page.evaluate(() => {
      (window as any).failDelete = true;
    });
    await page.getByRole("button", { name: "Hapus foto" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Foto tidak dapat dihapus" }),
    ).toBeVisible();
    await page.evaluate(() => {
      (window as any).failDelete = false;
      (window as any).failPhotos = true;
    });
    await page.getByRole("button", { name: "Hapus foto" }).click();
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "Foto dihapus, tetapi daftar foto tidak dapat dimuat ulang" }),
    ).toBeVisible();
    await page.evaluate(() => {
      (window as any).failPhotos = false;
      (window as any).autoSave = true;
    });
    await selector.selectOption("");
    await page.getByRole("button", { name: /Pratinjau/ }).click();
    await page.getByRole("button", { name: "Kirim untuk ditinjau" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Belum lengkap" })).toBeVisible();
    await expect(selector).toHaveValue("new-id");
    await page.getByRole("button", { name: "Kirim untuk ditinjau" }).click();
    await expect.poll(() => page.evaluate(() => (window as any).posts.at(-1).id)).toBe("new-id");
    await page.getByRole("button", { name: "Kirim untuk ditinjau" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Pengajuan terkirim" })).toBeVisible();
    await selector.selectOption("b");
    await selector.selectOption("new-id");
    await page.getByRole("button", { name: /Informasi bisnis/ }).click();
    await expect(name).toBeDisabled();
    await selector.selectOption("b");
    await page.getByRole("button", { name: "Tarik listing dari publik" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Listing tidak lagi publik" }),
    ).toBeVisible();
    await selector.selectOption("a");
    await selector.selectOption("b");
    await expect(page.getByRole("button", { name: "Tarik listing dari publik" })).toHaveCount(0);
    await expect(name).toBeEnabled();
    await name.fill("Keep unsaved fields");
    for (const status of [401, 403]) {
      await page.evaluate((status) => {
        (window as any).saveStatus = status;
      }, status);
      await page.getByRole("button", { name: "Simpan draf" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Sesi berakhir" })).toBeVisible();
      await expect(name).toHaveValue("Keep unsaved fields");
    }
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
