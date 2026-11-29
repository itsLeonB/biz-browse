import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Page, Request, Response, TestInfo } from "@playwright/test";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validatedListingId(value: string | null) {
  return value && uuid.test(value) ? value : undefined;
}

export function capturePhotoResponses(page: Page) {
  const summaries: { status: number; listingId?: string; resultCount: number | null }[] = [];
  const pending = new Set<Promise<void>>();
  const onResponse = (response: Response) => {
    const url = new URL(response.url());
    if (url.pathname !== "/api/photos" || response.request().method() !== "GET") return;
    const summary = {
      status: response.status(),
      listingId: validatedListingId(url.searchParams.get("listing")),
      resultCount: null as number | null,
    };
    summaries.push(summary);
    if (summaries.length > 10) summaries.shift();
    const task = response
      .json()
      .then((body: unknown) => {
        if (Array.isArray(body)) summary.resultCount = body.length;
      })
      .catch(() => {});
    pending.add(task);
    void task.finally(() => pending.delete(task));
  };
  page.on("response", onResponse);
  return async () => {
    page.off("response", onResponse);
    await Promise.race([
      Promise.all(pending),
      new Promise<void>((resolve) => setTimeout(resolve, 1000)),
    ]);
    return summaries;
  };
}

export function capturePhotoUploadStages(page: Page) {
  const stages: { stage: "prepare" | "put" | "complete"; status?: number; failed?: boolean }[] = [];
  const requests = new WeakMap<Request, (typeof stages)[number]>();
  const onRequest = (request: Request) => {
    const path = new URL(request.url()).pathname;
    let stage: (typeof stages)[number]["stage"] | undefined;
    if (request.method() === "POST" && path === "/api/photos") {
      try {
        const action = JSON.parse(request.postData() ?? "null")?.action;
        if (action === "prepare" || action === "complete") stage = action;
      } catch {}
    } else if (request.method() === "PUT" && path.startsWith("/cdn-cgi/local/r2/s3/")) {
      stage = "put";
    }
    if (!stage) return;
    const summary = { stage };
    stages.push(summary);
    if (stages.length > 10) stages.shift();
    requests.set(request, summary);
  };
  const onResponse = (response: Response) => {
    const summary = requests.get(response.request());
    if (summary) summary.status = response.status();
  };
  const onFailed = (request: Request) => {
    const summary = requests.get(request);
    if (summary) summary.failed = true;
  };
  page.on("request", onRequest);
  page.on("response", onResponse);
  page.on("requestfailed", onFailed);
  return () => {
    page.off("request", onRequest);
    page.off("response", onResponse);
    page.off("requestfailed", onFailed);
    return stages;
  };
}

export function redactBrowserDetails(text: string) {
  text = text.replace(/https?:\/\/[^\s"<>]+/g, (value) => {
    try {
      const url = new URL(value);
      return `${url.origin}${url.pathname}`;
    } catch {
      return "<REDACTED URL>";
    }
  });
  for (const value of [process.env.TEST_CLERK_SECRET_KEY, process.env.TEST_CLERK_PUBLISHABLE_KEY]) {
    if (value) text = text.split(value).join("<REDACTED>");
  }
  return text
    .replace(/\b(?:sk|pk)_(?:test|live)_[A-Za-z0-9_-]+/g, "<REDACTED>")
    .replace(/\beyJ[A-Za-z0-9_.-]+/g, "<REDACTED>")
    .replace(/Bearer\s+[^\s"<>]+/gi, "Bearer <REDACTED>")
    .replace(
      /\b(X-Amz-(?:Credential|Signature|Security-Token))(["']?\s*[:=]\s*["']?)[^&\s"'<>,}]+/gi,
      "$1$2<REDACTED>",
    );
}

export async function reportBrowserFailure(
  { page }: { page: Page },
  info: Pick<TestInfo, "status" | "expectedStatus" | "outputPath">,
  extra?: {
    photoResponses: { status: number; listingId?: string; resultCount: number | null }[];
    selectedListingId?: string;
    photoUploadStages?: {
      stage: "prepare" | "put" | "complete";
      status?: number;
      failed?: boolean;
    }[];
  },
  pathOnly = false,
) {
  if (info.status === info.expectedStatus || page.isClosed()) return;
  try {
    const url = new URL(page.url());
    const details = await page.evaluate(() => ({
      title: document.title,
      readyState: document.readyState,
      text: document.body?.innerText.slice(0, 2000),
      inputs: Array.from(document.querySelectorAll("input"), (input) => ({
        name: input.name,
        type: input.type,
      })),
    }));
    const output = JSON.stringify(
      { url: pathOnly ? url.pathname : `${url.origin}${url.pathname}`, ...details, ...extra },
      (_key, value) =>
        typeof value === "string"
          ? redactBrowserDetails(
              pathOnly ? value.replace(/https?:\/\/[^\s"<>]+/g, "<REDACTED URL>") : value,
            )
          : value,
      2,
    );
    const path = info.outputPath("browser-failure.json");
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, output, { mode: 0o600 });
    console.error(`Browser failure details:\n${output}`);
  } catch {
    console.error("Browser failure details unavailable.");
  }
}
