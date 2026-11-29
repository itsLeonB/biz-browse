import { test, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createServer } from "node:http";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { createRequire } from "node:module";
import { png } from "./image-fixtures";

const assets = await readdir("dist/client/assets").catch(() => []);
const stylesheet = assets.find((name) => /^styles-.*\.css$/.test(name));
const listing = {
  id: "10000000-0000-4000-8000-000000000001",
  business_name: "Warung Mawar Uji",
  category: "Kuliner",
  city: "Bandung",
  asking_price: "100000000",
  description: "Bisnis kuliner yang dijual oleh pemilik.",
  price_includes: "Peralatan dan persediaan",
  price_excludes: "Properti",
  address: "Jalan Mawar, Bandung",
  whatsapp: "628123456701",
  photos: ["photo", "photo-2"],
  photo: "photo",
  revenue_amount: "20000000",
  revenue_period: "per bulan",
  revenue_meaning: "Pendapatan kotor",
  profit_amount: null,
  operating_model: "Dikelola pemilik",
  business_scale: "Satu outlet",
  district: "Coblong",
  sale_reason: "Pindah kota",
  business_age_years: 8,
  staff_count: 6,
  monthly_revenue_amount: null,
  monthly_net_profit_amount: null,
  public_email: "owner@example.id",
};
const directory = {
  listings: [
    listing,
    {
      ...listing,
      id: "10000000-0000-4000-8000-000000000002",
      business_name: "Usaha dengan beberapa cabang dan pelanggan tetap",
      photo: null,
      revenue_period: "per tahun",
    },
    { ...listing, id: "10000000-0000-4000-8000-000000000003", business_name: "Bisnis Ketiga" },
    { ...listing, id: "10000000-0000-4000-8000-000000000004", business_name: "Bisnis Keempat" },
  ],
  categories: [{ id: "2", name: "Kuliner" }],
  cities: [{ id: "2", name: "Bandung" }],
  operatingModels: ["Dikelola pemilik"],
  scales: ["Satu outlet"],
};

test("pages reflow, expose named controls, and pass axe with fixture data", async ({ page }) => {
  test.setTimeout(90_000);
  if (!stylesheet) throw new Error("Run npm run build before UI checks");
  const bundle = await build({
    stdin: {
      contents: `import React from 'react';
          import {createRoot} from 'react-dom/client';
          import {renderToString} from 'react-dom/server.browser';
          import {Route as shell} from './src/routes/__root.tsx';
          import {Route as home} from './src/routes/index.tsx';
          import {Route as directory} from './src/routes/explore.tsx';
          import {Route as compare} from './src/routes/compare.tsx';
          import {Route as detail} from './src/routes/listings.$listingId.tsx';
          import {Route as admin} from './src/routes/admin.tsx';
          import {Route as signIn} from './src/routes/sign-in.$.tsx';
          import {Route as profile} from './src/routes/profile.tsx';
          import {Route as sell} from './src/routes/sell.tsx';
          window.fixtureAuth={isLoaded:true,isSignedIn:true,sessionId:'fixture-session'};
          const page=new URLSearchParams(location.search).get('page');
          const route=({home,directory,compare,detail,'detail-no-email':detail,admin,signIn,profile,sell,homeError:{component:home.errorComponent},exploreError:{component:directory.errorComponent},notFound:{component:shell.notFoundComponent}})[page] || directory;
          window.renderDetail = () => renderToString(React.createElement(detail.component));
          const root = createRoot(document);
          const render = () => root.render(React.createElement(shell.shellComponent, null, React.createElement(route.component)));
          window.setListingId = id => { window.listing = {...window.listing, id}; render(); };
          render();`,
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
        name: "fixture-transport",
        setup(build) {
          build.onResolve(
            {
              filter:
                /\.server$|\.css\?url$|^@tanstack\/react-(router|start)$|^@clerk\/tanstack-react-start$/,
            },
            (args) => ({ path: args.path, namespace: "fixture" }),
          );
          build.onLoad({ filter: /.*/, namespace: "fixture" }, (args) => ({
            contents: args.path.endsWith(".css?url")
              ? 'export default "/styles.css";'
              : args.path.includes("router")
                ? `export const createRootRoute=o=>o;
                    export const createFileRoute=path=>o=>({...o,useLoaderData:()=>(path==='/'||path==='/explore')?window.directory:window.listing,useSearch:()=>new URLSearchParams(location.search).get('view')==='list'?{view:'list'}:{},useParams:()=>({listingId:window.listing.id})});
                    export const redirect=()=>{}; export const notFound=()=>{};
                    export const HeadContent=()=>React.createElement('link',{rel:'stylesheet',href:'/styles.css'});
                    export const Outlet=()=>null; export const Scripts=()=>null;
                    export const Link=({to,activeOptions,reloadDocument,...props})=>React.createElement('a',{href:to,...props});
                    import React from 'react';`
                : args.path.includes("clerk")
                  ? `import React from 'react'; export const ClerkProvider=({children})=>children; export const UserButton=()=>null; export const useAuth=()=>React.useSyncExternalStore((fn)=>{window.addEventListener('fixture-auth',fn);return()=>window.removeEventListener('fixture-auth',fn)},()=>window.fixtureAuth,()=>window.fixtureAuth);
                      export const SignIn=()=>React.createElement('p',null,'Formulir masuk disediakan oleh Clerk.');`
                  : args.path.includes("start")
                    ? "export const createServerFn=()=>({validator(){return this},handler(){return this}});"
                    : "export const isAdmin=()=>true; export const isSignedIn=()=>true;",
            loader: "js",
            resolveDir: process.cwd(),
          }));
        },
      },
    ],
  });
  const css = await readFile(join("dist/client/assets", stylesheet));
  const require = createRequire(import.meta.url);
  const axe = await readFile(require.resolve("axe-core/axe.min.js"));
  const savedSearchRows: { id: string; name: string; criteria: Record<string, unknown> }[] = [];
  let fixtureUnpublished = false;
  let fixtureUnpublishFails = false;
  const server = createServer((req, res) => {
    if (req.url === "/bundle.js") {
      res.setHeader("Content-Type", "text/javascript");
      res.end(bundle.outputFiles[0].text);
    } else if (req.url === "/styles.css") {
      res.setHeader("Content-Type", "text/css");
      res.end(css);
    } else if (req.url === "/axe.js") {
      res.setHeader("Content-Type", "text/javascript");
      res.end(axe);
    } else if (req.url?.startsWith("/api/comparison?ids=")) {
      const ids = new URL(req.url, "http://fixture").searchParams.get("ids")?.split(",") ?? [];
      const hidden =
        (globalThis as typeof globalThis & { hiddenComparisonIds?: string[] })
          .hiddenComparisonIds ?? [];
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          listings: directory.listings.filter(
            (item) => ids.includes(item.id) && !hidden.includes(item.id),
          ),
        }),
      );
    } else if (req.url === "/api/favorites") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify([listing]));
    } else if (req.url === "/api/saved-searches") {
      res.setHeader("Content-Type", "application/json");
      if (req.method === "POST") {
        let body = "";
        req.on("data", (chunk) => {
          body += chunk;
        });
        req.on("end", () => {
          const value = JSON.parse(body) as { name: string; criteria: Record<string, unknown> };
          const row = { id: "saved-search-1", ...value };
          savedSearchRows.push(row);
          res.end(JSON.stringify(row));
        });
      } else if (req.method === "DELETE") {
        let body = "";
        req.on("data", (chunk) => {
          body += chunk;
        });
        req.on("end", () => {
          const { id } = JSON.parse(body) as { id: string };
          const index = savedSearchRows.findIndex((row) => row.id === id);
          if (index >= 0) savedSearchRows.splice(index, 1);
          res.end(JSON.stringify({ removed: index >= 0 }));
        });
      } else res.end(JSON.stringify(savedSearchRows));
    } else if (req.url === "/api/profile") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ active: "buyer" }));
    } else if (req.url?.match(/^\/api\/drafts\/[^/]+\/unpublish$/)) {
      res.statusCode = fixtureUnpublishFails ? 500 : 200;
      if (!fixtureUnpublishFails) fixtureUnpublished = true;
      res.end(fixtureUnpublishFails ? "Failed" : "Unpublished");
    } else if (req.url === "/api/drafts" || req.url === "/api/drafts?scope=seller") {
      res.setHeader("Content-Type", "application/json");
      if (req.method === "POST") {
        const id = req.headers.cookie?.includes("ui-page=admin")
          ? "20000000-0000-4000-8000-000000000002"
          : listing.id;
        setTimeout(() => res.end(JSON.stringify({ id })), 500);
      } else {
        const admin = req.headers.cookie?.includes("ui-page=admin");
        const seller = req.headers.cookie?.includes("ui-page=sell");
        res.end(
          JSON.stringify(
            admin || seller
              ? {
                  ...directory,
                  listings: [
                    {
                      ...listing,
                      review_status: seller && fixtureUnpublished ? "returned" : "pending",
                      review_reason:
                        seller && fixtureUnpublished
                          ? "Listing ditarik dari publik. Revisi tetap tersimpan dan dapat diedit."
                          : null,
                      publication_version: 1,
                      submission_token: "fixture-submission-token",
                      owner_user_id: "seller",
                      public_content: {
                        business_name: "Warung Mawar versi publik",
                        description: "Deskripsi publik yang disetujui.",
                        asking_price: "90000000",
                        whatsapp: "628123456700",
                      },
                      published: seller ? !fixtureUnpublished : true,
                    },
                  ],
                }
              : directory,
          ),
        );
      }
    } else if (req.url === "/api/photos/photo") {
      res.setHeader("Content-Type", "image/png");
      res.end(png);
    } else if (req.url === "/fixture-photo-put" && req.method === "PUT") {
      res.statusCode = 204;
      res.end();
    } else if (req.url === "/api/photos" && req.method === "POST") {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        const input = JSON.parse(body);
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify(
            input.action === "prepare"
              ? { uploadId: "fixture-upload", url: `http://${req.headers.host}/fixture-photo-put` }
              : { id: "photo" },
          ),
        );
      });
    } else if (req.url?.startsWith("/api/photos")) {
      res.setHeader("Content-Type", "application/json");
      res.end(
        req.headers.cookie?.includes("ui-page=admin") ? JSON.stringify([{ id: "photo" }]) : "[]",
      );
    } else if (req.headers["sec-fetch-dest"] === "document") {
      res.setHeader("Content-Type", "text/html");
      res.setHeader(
        "Set-Cookie",
        `ui-page=${new URL(req.url ?? "/", "http://localhost").searchParams.get("page") ?? ""}; Path=/`,
      );
      res.end(
        `<!doctype html><html lang="id"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><script>window.directory=${JSON.stringify(req.url?.includes("page=empty") ? { ...directory, listings: [] } : req.url?.includes("page=invalid") ? null : directory)};window.listing=${JSON.stringify(req.url?.includes("page=detail-no-email") ? { ...listing, public_email: null } : listing)};window.hiddenComparisonIds=[];</script><script src="/bundle.js"></script></body></html>`,
      );
    } else {
      res.statusCode = 404;
      res.end("Not found");
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const pageErrors: string[] = [];
  let currentPage = "";
  page.on("pageerror", (error) => pageErrors.push(error.stack ?? error.message));
  const retry = async (fn: () => Promise<unknown>) => {
    for (let i = 0; i < 100; i++) {
      const value = await fn().catch(() => null);
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(
      `${currentPage}: browser did not reach expected state${pageErrors.length ? `: ${pageErrors.join("; ")}` : ""}`,
    );
  };
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const evaluate = (expression: string) => page.evaluate(expression);
    let favoriteReads = 0;
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/favorites" && request.method() === "GET")
        favoriteReads++;
    });
    for (const name of [
      "home",
      "directory",
      "detail",
      "detail-no-email",
      "admin",
      "signIn",
      "profile",
      "sell",
      "empty",
      "invalid",
      "homeError",
      "exploreError",
      "notFound",
    ]) {
      currentPage = name;
      pageErrors.length = 0;
      if (name === "admin") {
        await page.route(
          "**/bundle.js",
          async (route) => {
            await page.request.get(`http://127.0.0.1:${address.port}/favicon.ico`);
            await route.continue();
          },
          { times: 1 },
        );
      }
      favoriteReads = 0;
      await page.goto(`http://127.0.0.1:${address.port}/?page=${name}`);
      await retry(() => evaluate("!!document.querySelector('main h1')"));
      if (name === "home" || name === "directory") {
        await page.getByRole("button", { name: "Hapus Warung Mawar Uji" }).waitFor();
        assert.equal(favoriteReads, 1, `${name}: favorite collection reads`);
      }
      if (name === "admin") {
        await retry(() => evaluate("!!document.querySelector('.draft-list button')"));
        await page.getByRole("button", { name: /Warung Mawar Uji/ }).click();
        await page.getByRole("heading", { name: "Tinjauan pengajuan" }).waitFor();
        await page.getByRole("img", { name: "Foto publik 1" }).waitFor();
        await expect(
          page.getByRole("heading", { name: "Versi publik saat ini", exact: true }),
        ).toBeVisible();
        await expect(page.getByText("Warung Mawar versi publik")).toBeVisible();
        await expect(
          page.getByRole("heading", { name: "Foto revisi yang diajukan" }),
        ).toBeVisible();
        await page.getByLabel("Alasan pengembalian kepada penjual").focus();
        await page.keyboard.type("Lengkapi rincian aset.");
        await page.getByRole("button", { name: "Kembalikan dengan alasan" }).focus();
        for (const width of [390, 768, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          await page.screenshot({ path: `/tmp/issue31-admin-review-${width}.png`, fullPage: true });
        }
        await page.getByRole("button", { name: "Draf baru" }).click();
      }
      if (name === "sell") {
        await page.getByRole("heading", { name: "Siapkan penawaran bisnis" }).waitFor();
        await page.getByText("Informasi akuisisi", { exact: true }).waitFor();
        await page.setViewportSize({ width: 390, height: 900 });
        await page.screenshot({ path: "/tmp/issue30-sell-step1-390.png", fullPage: true });
        const nextStep = page.getByRole("button", { name: "Lanjut" });
        await nextStep.focus();
        await page.keyboard.press("Enter");
        await page.getByText("Lokasi, harga, dan rincian", { exact: true }).waitFor();
        assert.match(await page.evaluate("document.activeElement.textContent"), /Lokasi, harga/);
        await page.screenshot({ path: "/tmp/issue30-sell-step2-390.png", fullPage: true });
        await page.getByLabel("Harga yang diminta (IDR)").fill("123456789012345678");
        await page.getByRole("button", { name: "Lanjut" }).click();
        await page.getByText("Kontak dan foto", { exact: true }).waitFor();
        await page.screenshot({ path: "/tmp/issue30-sell-step3-390.png", fullPage: true });
        await page.getByRole("button", { name: "Lanjut" }).click();
        await page.getByRole("heading", { name: "Pratinjau dan kesiapan" }).waitFor();
        await expect(
          page.getByText("Harga yang diminta: Rp 123.456.789.012.345.678"),
        ).toBeVisible();
        await page.getByRole("button", { name: "2. Lokasi dan harga" }).click();
        await page.getByLabel("Harga yang diminta (IDR)").fill("not-an-amount");
        await page.getByRole("button", { name: "Lanjut" }).click();
        await page.getByRole("button", { name: "Lanjut" }).click();
        await page.getByRole("heading", { name: "Pratinjau dan kesiapan" }).waitFor();
        await expect(page.getByText("Harga yang diminta: Harga tidak valid")).toBeVisible();
        await page.getByRole("button", { name: "2. Lokasi dan harga" }).click();
        await page.getByLabel("Harga yang diminta (IDR)").fill("123456789012345678");
        await page.getByRole("button", { name: "Lanjut" }).click();
        await page.getByRole("button", { name: "Lanjut" }).click();
        await page.getByRole("heading", { name: "Pratinjau dan kesiapan" }).waitFor();
        await expect(
          page.getByRole("status").filter({ hasText: "Revisi menunggu tinjauan" }),
        ).toBeVisible();
        const unpublish = page.getByRole("button", { name: "Tarik listing dari publik" });
        await unpublish.focus();
        fixtureUnpublishFails = true;
        await page.keyboard.press("Enter");
        await expect(
          page.getByRole("status").filter({ hasText: "Listing sudah berubah" }),
        ).toBeVisible();
        fixtureUnpublishFails = false;
        await unpublish.click();
        await expect(
          page.getByRole("status").filter({ hasText: "Listing tidak lagi publik" }),
        ).toBeVisible();
        await expect(page.getByRole("button", { name: "Kirim untuk ditinjau" })).toHaveCount(0);
        for (const width of [390, 768, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          await page.screenshot({ path: `/tmp/issue30-sell-preview-${width}.png`, fullPage: true });
        }
      }
      if (name === "invalid") {
        await expect(page.getByText("Filter tidak valid")).toBeVisible();
        await expect(page.getByRole("link", { name: "hapus semua filter" })).toHaveAttribute(
          "href",
          "/explore",
        );
      }
      if (name === "profile") {
        let draftAttempts = 0;
        await page.route("**/api/drafts?scope=seller", async (route) => {
          draftAttempts++;
          if (draftAttempts === 1) await route.fulfill({ status: 500, body: "failure" });
          else await route.fulfill({ json: { listings: [] } });
        });
        const seller = page.getByRole("button", { name: "Penjual" });
        await seller.focus();
        await page.keyboard.press("Enter");
        await page.getByRole("heading", { name: "Profil penjual", level: 2 }).waitFor();
        await expect(
          page.getByRole("alert").filter({ hasText: "Draf tidak dapat dimuat" }),
        ).toBeVisible();
        await page.getByRole("button", { name: "Coba lagi" }).click();
        await expect(page.getByText("Belum ada draf bisnis.")).toBeVisible();
        assert.equal(draftAttempts, 2);
        await page.unroute("**/api/drafts?scope=seller");
        favoriteReads = 0;
        await page.getByRole("button", { name: "Pembeli" }).click();
        await page.getByRole("heading", { name: "Listing tersimpan", level: 2 }).waitFor();
        await page.getByRole("link", { name: /Warung Mawar Uji/ }).waitFor();
        await page.getByRole("button", { name: "Hapus Warung Mawar Uji" }).waitFor();
        assert.equal(favoriteReads, 1, "saved listings: favorite collection reads");
        await page.getByRole("button", { name: "Pencarian tersimpan" }).click();
        await page.getByRole("heading", { name: "Pencarian tersimpan", level: 2 }).waitFor();
        await page.getByRole("heading", { name: "Warung Bandung", level: 3 }).waitFor();
        await page.getByRole("link", { name: "Buka pencarian" }).waitFor();
        await page.getByRole("button", { name: "Hapus" }).click();
        await page.getByRole("status").getByText("Pencarian dihapus.").waitFor();
      }
      assert.equal(await evaluate("document.querySelectorAll('main').length"), 1);
      if (name === "home") {
        const search = page.locator('form[action="/explore"]');
        await search.getByLabel("Kategori").selectOption("2");
        await search.getByLabel("Kota/kabupaten").selectOption("2");
        await search.getByRole("button", { name: "Cari bisnis" }).click();
        assert.equal(new URL(page.url()).pathname, "/explore");
        assert.equal(new URL(page.url()).search, "?q=&category=2&city=2");
        await page.goBack();
        await retry(() => evaluate("!!document.querySelector('main h1')"));
      }
      if (name === "directory") {
        const saveSearch = page.locator(".save-search-form");
        await saveSearch.getByLabel("Simpan pencarian ini").fill("Warung Bandung");
        await saveSearch.getByRole("button", { name: "Simpan pencarian" }).click();
        await page
          .getByRole("status")
          .getByText("Pencarian tersimpan di profil pembeli.")
          .waitFor();
        const search = page.locator('form[action="/explore"]');
        await search.getByLabel("Cari bisnis").fill("Warung");
        await search.getByRole("checkbox", { name: "Kuliner" }).check();
        await search.getByRole("button", { name: "Terapkan filter" }).click();
        assert.equal(new URL(page.url()).searchParams.get("q"), "Warung");
        assert.deepEqual(new URL(page.url()).searchParams.getAll("category"), ["2"]);
        await page.goto(`http://127.0.0.1:${address.port}/?page=directory`);
        await page.getByRole("link", { name: "Tampilan daftar" }).click();
        await page.locator(".directory-list-view").waitFor();
        assert.equal(
          await page
            .locator(".listing-card")
            .evaluateAll((cards) =>
              cards.every((card) =>
                [...card.children].every(
                  (child) =>
                    child.getBoundingClientRect().bottom <= card.getBoundingClientRect().bottom + 1,
                ),
              ),
            ),
          true,
          "list actions stay inside card",
        );
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.screenshot({ path: "/tmp/issue25-explore-list-1440.png", fullPage: true });
        await page.goto(`http://127.0.0.1:${address.port}/?page=directory`);
      }
      if (name === "detail" || name === "detail-no-email") {
        await page.getByRole("heading", { name: "Tentang usaha ini" }).waitFor();
        assert.equal(
          await page.evaluate(() => {
            const template = document.createElement("template");
            template.innerHTML = (
              window as typeof window & { renderDetail: () => string }
            ).renderDetail();
            const form = template.content.querySelector<HTMLFormElement>(".detail-enquiry form")!;
            return (
              [...form.querySelectorAll("input, textarea, button")].every(
                (control) => (control as HTMLInputElement).disabled,
              ) && [...new FormData(form)].length === 0
            );
          }),
          true,
          "server-rendered enquiry cannot send private fields before hydration",
        );
        await page.setViewportSize({ width: 390, height: 900 });
        await expect(page.getByRole("img", { name: "Foto 2: Warung Mawar Uji" })).toBeVisible();
        assert.equal(await page.getByText("Belum diberikan").count(), 2);
        assert.equal(await page.getByText("Coblong, Bandung").count(), 1);
        assert.equal(await page.getByText("Dikelola pemilik").count(), 1);
        assert.equal(await page.getByRole("link", { name: "Buka WhatsApp" }).count(), 0);
        assert.equal(await page.getByRole("link", { name: "Buka email" }).count(), 0);
        assert.equal(await page.getByLabel("Nama").getAttribute("required"), "");
        assert.equal(await page.getByLabel("Pesan").getAttribute("required"), "");
        assert.equal(await page.getByLabel("Anggaran (opsional)").getAttribute("required"), null);
        assert.equal(
          await page.getByLabel("Kontak balasan (opsional)").getAttribute("required"),
          null,
        );
        await page.getByLabel("Nama").fill("Sari Uji");
        await page.getByLabel("Anggaran (opsional)").fill("Rp 250 jt & lebih");
        await page.getByLabel("Kontak balasan (opsional)").fill("buyer+uji@example.id");
        await page.getByLabel("Pesan").fill('Saya tertarik & ingin tahu? Harga "final" / café.');
        await page.getByRole("button", { name: "Siapkan pesan" }).click();
        const expectedMessage =
          'Halo, saya Sari Uji. Saya tertarik dengan Warung Mawar Uji.\nAnggaran: Rp 250 jt & lebih.\nKontak balasan: buyer+uji@example.id.\nSaya tertarik & ingin tahu? Harga "final" / café.';
        assert.equal(
          await page.getByRole("link", { name: "Buka WhatsApp" }).getAttribute("href"),
          `https://wa.me/628123456701?text=${encodeURIComponent(expectedMessage)}`,
        );
        if (name === "detail") {
          assert.equal(
            await page.getByRole("link", { name: "Buka email" }).getAttribute("href"),
            `mailto:owner@example.id?subject=Pertanyaan%20tentang%20Warung%20Mawar%20Uji&body=${encodeURIComponent(expectedMessage)}`,
          );
        } else {
          assert.equal(await page.getByRole("link", { name: "Buka email" }).count(), 0);
        }
        await page.getByLabel("Anggaran (opsional)").fill("Rp 300 jt");
        await expect(page.getByRole("link", { name: "Buka WhatsApp" })).toHaveCount(0);
        await page.getByLabel("Kontak balasan (opsional)").fill("buyer@@example.id");
        await page.getByRole("button", { name: "Siapkan pesan" }).click();
        await page
          .getByRole("alert")
          .getByText("Masukkan email atau nomor telepon yang valid.")
          .waitFor();
        assert.equal(await page.getByRole("link", { name: "Buka WhatsApp" }).count(), 0);
        await page.reload();
      }
      if (name === "directory") {
        assert.equal(
          await page
            .locator(".listing-card")
            .evaluateAll((cards) =>
              cards.every((card) =>
                [...card.children].every(
                  (child) =>
                    child.getBoundingClientRect().bottom <= card.getBoundingClientRect().bottom + 1,
                ),
              ),
            ),
          true,
          "grid actions stay inside card",
        );
        const firstChoice = page.getByRole("checkbox", {
          name: "Bandingkan bisnis ini: Warung Mawar Uji",
        });
        await firstChoice.check();
        await firstChoice.check();
        assert.deepEqual(
          await page.evaluate(() =>
            JSON.parse(sessionStorage.getItem("alihusaha.comparison.v1") ?? "[]"),
          ),
          ["10000000-0000-4000-8000-000000000001"],
        );
        for (const business of [
          "Usaha dengan beberapa cabang dan pelanggan tetap",
          "Bisnis Ketiga",
        ]) {
          await page.getByRole("checkbox", { name: `Bandingkan bisnis ini: ${business}` }).check();
        }
        await expect(page.getByText("3/3 dipilih")).toBeVisible();
        await expect(
          page.getByRole("checkbox", { name: "Bandingkan bisnis ini: Bisnis Keempat" }),
        ).toBeDisabled();
        await page.reload();
        await expect(page.getByText("3/3 dipilih")).toBeVisible();
        await page.goto(`http://127.0.0.1:${address.port}/compare?page=compare`);
        await expect(
          page.getByRole("table", { name: "Perbandingan bisnis pilihan" }),
        ).toBeVisible();
        await expect(page.getByText("Periode berbeda; angka tidak setara.")).toBeVisible();
        await expect(page.getByText("Belum diberikan").first()).toBeVisible();
        await page
          .getByRole("button", { name: "Hapus Warung Mawar Uji dari perbandingan" })
          .click();
        await expect(page.getByRole("table")).toBeVisible();
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.screenshot({ path: "/tmp/issue26-compare-1440.png", fullPage: true });
        await page.setViewportSize({ width: 768, height: 900 });
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          true,
        );
        await page.setViewportSize({ width: 390, height: 900 });
        const tableRegion = page.getByRole("region", { name: "Tabel perbandingan bisnis" });
        await tableRegion.focus();
        await expect(tableRegion).toBeFocused();
        assert.equal(
          await tableRegion.evaluate((element) => element.scrollWidth > element.clientWidth),
          true,
        );
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          true,
        );
        await page.screenshot({ path: "/tmp/issue26-compare-390.png", fullPage: true });
        await page.setViewportSize({ width: 320, height: 900 });
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          true,
        );
        await page.setViewportSize({ width: 390, height: 900 });
        await evaluate(
          "new Promise(resolve=>{const s=document.createElement('script');s.src='/axe.js';s.onload=resolve;document.head.append(s)})",
        );
        const comparisonViolations = await evaluate(
          "axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}}).then(r=>r.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))})))",
        );
        assert.deepEqual(comparisonViolations, [], "comparison: accessibility failures");
        await page.getByRole("button", { name: "Kosongkan pilihan", exact: true }).click();
        await expect(page.getByText("Belum ada bisnis untuk dibandingkan.")).toBeVisible();
        let failing = true;
        let release!: () => void;
        const waiting = new Promise<void>((resolve) => {
          release = resolve;
        });
        await page.route("**/api/comparison?ids=**", async (route) => {
          if (failing) await route.fulfill({ status: 500, body: "failed" });
          else {
            await waiting;
            await route.fulfill({
              json: { listings: [{ ...listing, id: "a0000000-0000-4000-8000-000000000001" }] },
            });
          }
        });
        await page.evaluate(() =>
          sessionStorage.setItem(
            "alihusaha.comparison.v1",
            JSON.stringify(["A0000000-0000-4000-8000-000000000001"]),
          ),
        );
        await page.reload();
        await expect(
          page.getByRole("alert").filter({ hasText: "Perbandingan belum" }),
        ).toBeVisible();
        failing = false;
        await page.getByRole("button", { name: "Coba lagi" }).click();
        await expect(page.getByText("Memeriksa listing pilihan…")).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Hapus pilihan tidak tersedia" }),
        ).toHaveCount(0);
        release();
        await expect(
          page.getByRole("button", { name: "Hapus Warung Mawar Uji dari perbandingan" }),
        ).toBeVisible();
        await page
          .getByRole("button", { name: "Hapus Warung Mawar Uji dari perbandingan" })
          .click();
        await expect(page.getByText("Belum ada bisnis untuk dibandingkan.")).toBeVisible();
        await page.unroute("**/api/comparison?ids=**");
        await page.evaluate(() =>
          sessionStorage.setItem(
            "alihusaha.comparison.v1",
            JSON.stringify(["10000000-0000-4000-8000-000000000005"]),
          ),
        );
        await page.reload();
        await expect(page.getByText("1 pilihan tidak lagi tersedia secara publik.")).toBeVisible();
        await expect(page.getByText("Hapus pilihan tidak tersedia")).toBeVisible();
        await page.getByRole("button", { name: "Hapus pilihan tidak tersedia" }).click();
        await expect(page.getByText("Belum ada bisnis untuk dibandingkan.")).toBeVisible();
        await page.goto(`http://127.0.0.1:${address.port}/?page=directory`);
        await page.locator(".listing-card").first().waitFor();
      }
      if (name === "home" || name === "directory") {
        await page.setViewportSize({ width: 390, height: 900 });
        const menu = page.getByText("Menu", { exact: true });
        await menu.focus();
        await page.keyboard.press("Enter");
        assert.equal(
          await page
            .locator(".mobile-navigation")
            .evaluate((element: HTMLDetailsElement) => element.open),
          true,
        );
        assert.equal(
          await page
            .locator(".mobile-navigation")
            .getByRole("link", { name: "Jelajahi bisnis" })
            .isVisible(),
          true,
        );
        await page.keyboard.press("Enter");
      }
      await evaluate(
        "new Promise(resolve=>{const s=document.createElement('script');s.src='/axe.js';s.onload=resolve;document.head.append(s)})",
      );
      for (const width of ["detail", "directory", "sell"].includes(name)
        ? [320, 390, 768, 1440]
        : [390, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        if ((name === "home" || name === "directory" || name === "profile") && width !== 320) {
          await page.screenshot({ path: `/tmp/issue23-${name}-${width}.png`, fullPage: true });
        }
        if (name === "directory" && width !== 320) {
          await page.screenshot({ path: `/tmp/issue25-explore-${width}.png`, fullPage: true });
        }
        if (name === "detail" && width !== 320) {
          await page.screenshot({ path: `/tmp/issue24-detail-${width}.png`, fullPage: true });
        }
        if (width !== 320) {
          const widthViolations = await evaluate(
            "axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}}).then(r=>r.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))})))",
          );
          assert.deepEqual(widthViolations, [], `${name}: accessibility failures at ${width}px`);
        }
        assert.equal(
          await evaluate("document.documentElement.scrollWidth <= innerWidth"),
          true,
          `${name}: overflow at ${width}px: ${JSON.stringify(await evaluate("[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth).slice(0,8).map(e=>({tag:e.tagName,cls:e.className}))"))}`,
        );
      }
      await page.setViewportSize({ width: 375, height: 900 });
      await evaluate(
        "Promise.all(document.getAnimations().filter(a=>a.effect.getComputedTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})))",
      );
      await page.emulateMedia({ reducedMotion: "reduce" });
      assert.equal(await evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches"), true);
      if (name === "home") {
        const session = await page.context().newCDPSession(page);
        await session.send("Emulation.setEmulatedMedia", {
          features: [{ name: "prefers-reduced-transparency", value: "reduce" }],
        });
        assert.equal(
          await evaluate("getComputedStyle(document.querySelector('.site-header')).backdropFilter"),
          "none",
          "site header uses an opaque surface for reduced transparency",
        );
        assert.equal(
          await evaluate(
            "getComputedStyle(document.querySelector('.site-header')).backgroundColor",
          ),
          "rgb(249, 251, 246)",
        );
        await session.detach();
      }
      if (name === "admin") {
        await evaluate("document.querySelector('form button[type=submit]').click()");
        await retry(() => evaluate("!!document.querySelector('[data-slot=spinner]')"));
        assert.equal(
          await evaluate(
            "getComputedStyle(document.querySelector('[data-slot=spinner]')).animationName",
          ),
          "none",
          "save indicator respects reduced motion",
        );
        assert.equal(
          await evaluate("document.querySelector('form button[type=submit]').disabled"),
          true,
          "saving disables duplicate submits",
        );
        await retry(() => evaluate("!document.querySelector('form button[type=submit]').disabled"));
      }
      await evaluate(
        "document.activeElement?.blur(); document.querySelector('.skip-link').focus()",
      );
      await page.keyboard.press("Enter");
      assert.equal(
        await evaluate("document.activeElement.id"),
        "main-content",
        `${name}: skip link target`,
      );
    }
    let releaseFavorites!: () => void;
    const waitFavorites = new Promise<void>((resolve) => {
      releaseFavorites = resolve;
    });
    let favoriteRequests = 0;
    await page.route("**/api/favorites", async (route) => {
      if (route.request().method() === "POST") return route.fulfill({ status: 401 });
      favoriteRequests++;
      if (favoriteRequests > 1) await waitFavorites;
      await route.fulfill({ json: [listing] });
    });
    await page.goto(`http://127.0.0.1:${address.port}/?page=detail`);
    await expect(page.getByRole("button", { name: "Hapus Warung Mawar Uji" })).toBeVisible();
    await page.evaluate(() =>
      (window as typeof window & { setListingId: (id: string) => void }).setListingId(
        "20000000-0000-4000-8000-000000000002",
      ),
    );
    await expect(page.getByText("Memuat status…")).toBeVisible();
    await expect(page.getByRole("button", { name: "Hapus Warung Mawar Uji" })).toHaveCount(0);
    releaseFavorites();
    await expect(page.getByRole("button", { name: "Simpan Warung Mawar Uji" })).toBeVisible();
    await page.getByRole("button", { name: "Simpan Warung Mawar Uji" }).click();
    await expect(
      page.getByRole("link", { name: "Masuk untuk menyimpan Warung Mawar Uji" }),
    ).toBeVisible();
    await page.unroute("**/api/favorites");
    await page.goto(`http://127.0.0.1:${address.port}/?page=profile`);
    await expect(page.getByRole("link", { name: /Warung Mawar Uji/ })).toBeVisible();
    await page.evaluate(() => {
      (window as typeof window & { fixtureAuth: object }).fixtureAuth = {
        isLoaded: true,
        isSignedIn: false,
        sessionId: null,
      };
      window.dispatchEvent(new Event("fixture-auth"));
    });
    await expect(page.getByRole("link", { name: /Warung Mawar Uji/ })).toHaveCount(0);
    await expect(page.getByText("Sesi berakhir.")).toBeVisible();
    await page.route("**/api/profile", (route) => route.fulfill({ json: { active: "seller" } }));
    await page.route("**/api/drafts?scope=seller", (route) => route.fulfill({ status: 403 }));
    await page.goto(`http://127.0.0.1:${address.port}/?page=profile`);
    await expect(page.getByRole("heading", { name: "Masuk ke akun", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Coba lagi", exact: true })).toHaveCount(0);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
