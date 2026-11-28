import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { png } from "./image-fixtures";
import { reportBrowserFailure } from "./browser-diagnostics";

const listingId = "10000000-0000-4000-8000-000000000001";
let appOrigin = "";
let storageOrigin = "";
let crossOrigin = false;
let failure = "";
let actions: Record<string, unknown>[] = [];
let appCookies: (string | undefined)[] = [];
let uploads: { cookie: string | undefined; type: string | undefined; bytes: Buffer }[] = [];
let bundle = "";

async function storage(req: IncomingMessage, res: ServerResponse) {
  res.setHeader("Access-Control-Allow-Origin", appOrigin);
  res.setHeader("Access-Control-Allow-Methods", "PUT");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") {
    res.writeHead(204).end();
    return;
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  uploads.push({
    cookie: req.headers.cookie,
    type: req.headers["content-type"],
    bytes: Buffer.concat(chunks),
  });
  res.writeHead(failure === "put" ? 403 : 200).end();
}
const store = createServer((req, res) => void storage(req, res));
const app = createServer(async (req, res) => {
  if (req.url?.startsWith("/direct-store")) return storage(req, res);
  if (req.url === "/bundle.js") {
    res.writeHead(200, { "Content-Type": "text/javascript" }).end(bundle);
    return;
  }
  if (req.url === "/api/photos" && req.method === "POST") {
    const chunks = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString());
    } catch {
      res.writeHead(400).end();
      return;
    }
    actions.push(body);
    appCookies.push(req.headers.cookie);
    if (failure === body.action || failure === `${body.action}-auth`) {
      res.writeHead(failure.endsWith("-auth") ? 403 : 400).end();
      return;
    }
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify(
        body.action === "prepare"
          ? {
              uploadId: "fixture-intent",
              url: `${crossOrigin ? storageOrigin : appOrigin}/direct-store?X-Amz-Signature=synthetic`,
            }
          : { id: "20000000-0000-7000-8000-000000000001" },
      ),
    );
    return;
  }
  if (req.url === "/") {
    res
      .writeHead(200, {
        "Content-Type": "text/html",
        "Set-Cookie": "private_session=synthetic; HttpOnly; SameSite=Lax; Path=/",
      })
      .end('<h1>Photo upload fixture</h1><script src="/bundle.js"></script>');
    return;
  }
  res.writeHead(404).end();
});

test.beforeAll(async () => {
  const result = await build({
    stdin: {
      contents: `import {uploadListingPhoto} from './src/lib/upload-listing-photo.ts'; window.sendPhoto=()=>uploadListingPhoto('${listingId}',new File([Uint8Array.from(atob('${png.toString("base64")}'),c=>c.charCodeAt(0))],'photo.png',{type:'image/png'}));`,
      resolveDir: process.cwd(),
      loader: "ts",
    },
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
  });
  bundle = result.outputFiles[0].text;
  await new Promise<void>((resolve) => app.listen(0, "127.0.0.1", resolve));
  await new Promise<void>((resolve) => store.listen(0, "127.0.0.1", resolve));
  const appAddress = app.address();
  const storageAddress = store.address();
  if (
    !appAddress ||
    typeof appAddress === "string" ||
    !storageAddress ||
    typeof storageAddress === "string"
  )
    throw new Error("Fixture servers did not start");
  appOrigin = `http://127.0.0.1:${appAddress.port}`;
  storageOrigin = `http://127.0.0.1:${storageAddress.port}`;
});
test.afterEach(reportBrowserFailure);
test.afterAll(async () => {
  for (const server of [app, store]) {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
test.beforeEach(async ({ page }) => {
  actions = [];
  appCookies = [];
  uploads = [];
  failure = "";
  await page.goto(appOrigin);
});

for (const target of ["same-origin", "cross-origin"]) {
  test(`photo bytes go directly to ${target} storage without session cookies`, async ({ page }) => {
    crossOrigin = target === "cross-origin";
    await page.evaluate(() => (window as any).sendPhoto());
    expect(actions).toEqual([
      { action: "prepare", listingId, contentType: "image/png", size: png.length },
      { action: "complete", listingId, uploadId: "fixture-intent" },
    ]);
    expect(appCookies).toEqual(["private_session=synthetic", "private_session=synthetic"]);
    expect(uploads).toEqual([{ cookie: undefined, type: "image/png", bytes: png }]);
  });
}

test("failed upload stages stop completion and preserve session-expiry feedback", async ({
  page,
}) => {
  crossOrigin = true;
  for (const stage of ["prepare", "prepare-auth", "put", "complete", "complete-auth"]) {
    failure = stage;
    actions = [];
    uploads = [];
    const message = await page.evaluate(() =>
      (window as any)
        .sendPhoto()
        .then(() => "unexpected success")
        .catch((error: Error) => error.message),
    );
    expect(message).toContain(stage.endsWith("-auth") ? "Sesi berakhir." : "Foto gagal diunggah.");
    expect(actions.map((action) => action.action)).toEqual(
      stage.startsWith("complete") ? ["prepare", "complete"] : ["prepare"],
    );
    expect(uploads).toHaveLength(stage.startsWith("prepare") ? 0 : 1);
  }
});
