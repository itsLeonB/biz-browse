import { test, expect } from "@playwright/test";
import { build, type Plugin } from "esbuild";
import { createServer, type Server } from "node:http";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { reportBrowserFailure } from "./browser-diagnostics.ts";

const fixtureTransport: Plugin = {
  name: "directory-fixture-transport",
  setup(build) {
    build.onResolve(
      {
        filter:
          /\.server$|^@tanstack\/react-(router|start)$|^@\/components\/(favorite-button|comparison)$/,
      },
      (args) => ({ path: args.path, namespace: "fixture" }),
    );
    build.onLoad({ filter: /.*/, namespace: "fixture" }, (args) => ({
      contents: args.path.includes("router")
        ? `export const createFileRoute = () => options => ({...options, options,
             useLoaderData: () => ({categories:[],cities:[],operatingModels:[],scales:[],listings:[]}),
             useSearch: () => Object.fromEntries(new URLSearchParams(location.search))});`
        : args.path.includes("start")
          ? "export const createServerFn=()=>({validator(){return this},handler(){return this}});"
          : "export const FavoriteButton=()=>null; export const CompareControl=()=>null; export const getDirectory=()=>null;",
      loader: "js",
    }));
  },
};

let server: Server;
let base: string;
let browserBundle: string;
let errorHtml: string;
let retryRequests: string[] = [];
let temporary: string;

test.beforeAll(async () => {
  temporary = await mkdtemp(join(process.cwd(), ".directory-fixture-"));
  const browser = await build({
    stdin: {
      contents: `import React from 'react'; import {createRoot} from 'react-dom/client'; import {Route} from './src/routes/explore.tsx'; createRoot(document.getElementById('root')).render(React.createElement(Route.component));`,
      resolveDir: process.cwd(),
      loader: "jsx",
    },
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
    jsx: "automatic",
    plugins: [fixtureTransport],
  });
  browserBundle = browser.outputFiles[0].text;
  const node = await build({
    stdin: {
      contents: `import React from 'react'; import {renderToString} from 'react-dom/server'; import {Route} from './src/routes/explore.tsx'; export const html=renderToString(React.createElement(Route.options.errorComponent, {reset:undefined}));`,
      resolveDir: process.cwd(),
      loader: "jsx",
    },
    bundle: true,
    write: false,
    packages: "external",
    platform: "node",
    format: "esm",
    jsx: "automatic",
    plugins: [fixtureTransport],
  });
  const path = join(temporary, "error.mjs");
  await writeFile(path, node.outputFiles[0].text);
  errorHtml = (await import(pathToFileURL(path).href)).html as string;
  server = createServer((req, res) => {
    if (req.url === "/bundle.js") {
      res.writeHead(200, { "content-type": "text/javascript" }).end(browserBundle);
    } else if (req.url?.startsWith("/retry?")) {
      retryRequests.push(req.url);
      res
        .writeHead(200, { "content-type": "text/html" })
        .end(retryRequests.length === 1 ? errorHtml : "<h1>Directory recovered</h1>");
    } else {
      res
        .writeHead(200, { "content-type": "text/html" })
        .end('<div id="root"></div><script src="/bundle.js"></script>');
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Fixture server did not start");
  base = `http://127.0.0.1:${address.port}`;
});

test.afterEach(reportBrowserFailure);
test.afterAll(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
  if (temporary) await rm(temporary, { recursive: true, force: true });
});

test("SSR loader error retry requests the same filtered URL without JavaScript", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    const query = "?q=kopi&category=02&city=2&city=3&minPrice=999999999999999999";
    retryRequests = [];
    await page.goto(`${base}/retry${query}`);
    await expect(page.getByRole("heading", { name: "Bisnis belum dapat dimuat" })).toBeVisible();
    await page.getByText("Coba lagi", { exact: true }).click();
    await expect(page.getByRole("heading", { name: "Directory recovered" })).toBeVisible({
      timeout: 2000,
    });
    expect(retryRequests).toEqual([`/retry${query}`, `/retry${query}`]);
  } finally {
    await context.close();
  }
});

test("pending name returns only with its own search", async ({ page }) => {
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

test("cleanup failure after a successful POST still reports success", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.removeItem = () => {
      throw new Error("Storage cleanup blocked");
    };
  });
  await page.route("**/api/saved-searches", (route) => route.fulfill({ status: 200, body: "{}" }));
  await page.goto(`${base}/explore?q=kopi`);
  await page.locator("#saved-search-name").fill("Kopi");
  await page.getByRole("button", { name: "Simpan pencarian" }).click();
  await expect(page.getByText("Pencarian tersimpan di profil pembeli.")).toBeVisible({
    timeout: 2000,
  });
});

test("write failure still sends the buyer to sign-in with the search", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new Error("Storage writes blocked");
    };
  });
  await page.route("**/api/saved-searches", (route) => route.fulfill({ status: 401 }));
  await page.route("**/sign-in?**", (route) =>
    route.fulfill({ contentType: "text/html", body: "Sign in" }),
  );
  await page.goto(`${base}/explore?q=kopi`);
  await page.locator("#saved-search-name").fill("Kopi");
  await page.getByRole("button", { name: "Simpan pencarian" }).click();
  await expect(page).toHaveURL(/\/sign-in\?/, { timeout: 2000 });
  expect(
    new URL(new URL(page.url()).searchParams.get("redirect_url")!, base).searchParams.get("q"),
  ).toBe("kopi");
});
