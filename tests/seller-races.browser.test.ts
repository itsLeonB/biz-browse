import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import { createServer } from "node:http";
import assert from "node:assert/strict";

test("seller keeps edits and draft identity during delayed saves", async ({ page }) => {
  const bundle = await build({
    stdin: {
      contents: `import React from 'react'; import {createRoot} from 'react-dom/client'; import {Route} from './src/routes/sell.tsx'; createRoot(document.getElementById('root')).render(React.createElement(Route.component));`,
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
      w.fetch = async (url: string, opts: RequestInit = {}) => {
        if (url.startsWith("/api/photos?")) {
          const id = new URL(url, location.href).searchParams.get("listing");
          if (w.delayA && id === "a") {
            w.delayA = false;
            return new Promise((resolve) => {
              w.finishPhotos = () => resolve(Response.json([{ id: "old-a" }]));
            });
          }
          if (w.failPhotos) throw new Error("reload failed");
          return Response.json([{ id: `photo-${id}` }]);
        }
        if (url.startsWith("/api/photos/") && opts.method === "DELETE") {
          if (w.failDelete) throw new Error("delete failed");
          return new Response(null, { status: 204 });
        }
        if (url.endsWith("/submit")) return new Response(null, { status: 400 });
        if (url === "/api/drafts" && opts.method === "POST") {
          w.posts = [...(w.posts || []), JSON.parse(String(opts.body))];
          if (w.autoSave) return Response.json({ id: "new-id" });
          return new Promise((resolve) => {
            w.finishSave = () => resolve(Response.json({ id: "a" }));
          });
        }
        if (url === "/api/drafts?scope=seller")
          return Response.json({
            listings: [
              { id: "a", business_name: "A", submission_token: "token-a" },
              {
                id: "b",
                business_name: "B",
                published: true,
                review_status: "pending",
                submission_token: "token-b",
              },
            ],
            categories: [],
            cities: [],
          });
        return new Response(null, { status: 204 });
      };
    });
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    await page.goto(`http://127.0.0.1:${address.port}/`);
    const selector = page.getByLabel("Pilih draf tersimpan");
    await expect(selector).toHaveValue("a");
    const name = page.locator('[name="business_name"]');
    await name.fill("First edit");
    await page.getByRole("button", { name: "Simpan draf" }).click();
    await expect(selector).toBeDisabled();
    await name.fill("Edit during save");
    await page.evaluate(() => (window as any).finishSave());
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
    await page.waitForFunction(() => Boolean((window as any).finishPhotos));
    await selector.selectOption("b");
    await expect(page.getByRole("button", { name: "Simpan draf" })).toBeEnabled();
    await page.getByRole("button", { name: /Kontak dan foto/ }).click();
    await expect(page.locator('img[src="/api/photos/photo-b"]')).toBeVisible();
    await page.evaluate(() => (window as any).finishPhotos());
    await expect(page.locator('img[src="/api/photos/old-a"]')).toHaveCount(0);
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
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
