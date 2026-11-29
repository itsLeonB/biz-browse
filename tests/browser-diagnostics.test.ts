import { afterEach, expect, test, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page, TestInfo } from "@playwright/test";
import {
  capturePhotoResponses,
  capturePhotoUploadStages,
  redactBrowserDetails,
  reportBrowserFailure,
  validatedListingId,
} from "./browser-diagnostics.ts";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

test("browser diagnostics omit credentials and URL query strings", () => {
  vi.stubEnv("TEST_CLERK_SECRET_KEY", "synthetic-secret-value");
  vi.stubEnv("TEST_CLERK_PUBLISHABLE_KEY", "synthetic-public-value");
  const result = redactBrowserDetails(
    "synthetic-secret-value synthetic-public-value sk_test_example pk_live_example " +
      "eyJhbGciOiJIUzI1NiJ9.payload.signature Bearer opaque-token " +
      "https://example.com/sign-in?ticket=sk_test_example&next=private-next#private-fragment " +
      "X-Amz-Credential=example%2Fscope&X-Amz-Signature=synthetic-signature&" +
      'X-Amz-Security-Token=synthetic-session {"x-amz-signature":"json-secret"}',
  );
  expect(result).toBe(
    "<REDACTED> <REDACTED> <REDACTED> <REDACTED> " +
      "<REDACTED> Bearer <REDACTED> https://example.com/sign-in " +
      "X-Amz-Credential=<REDACTED>&X-Amz-Signature=<REDACTED>&" +
      'X-Amz-Security-Token=<REDACTED> {"x-amz-signature":"<REDACTED>"}',
  );
});

test("photo summaries keep only status, count and validated listing IDs", async () => {
  let listener: (response: never) => void = () => {};
  const page = {
    on: (_event: string, callback: typeof listener) => {
      listener = callback;
    },
    off: () => {},
  } as unknown as Page;
  const snapshot = capturePhotoResponses(page);
  const respond = (url: string, status: number, body: unknown, method = "GET") =>
    listener({
      url: () => url,
      status: () => status,
      request: () => ({ method: () => method }),
      json: async () => body,
    } as never);
  const id = "12345678-1234-1234-1234-123456789abc";
  respond(`https://example.com/api/photos?listing=${id}&token=private`, 200, [
    { secret: "private" },
  ]);
  respond("https://example.com/api/photos?listing=private", 500, { secret: "private" });
  respond("https://example.com/api/photos?listing=private", 200, [], "POST");
  expect(await snapshot()).toEqual([
    { status: 200, listingId: id, resultCount: 1 },
    { status: 500, listingId: undefined, resultCount: null },
  ]);

  const boundedSnapshot = capturePhotoResponses(page);
  for (let i = 0; i < 12; i++) respond("https://example.com/api/photos", 200, []);
  expect(await boundedSnapshot()).toHaveLength(10);
});

test("upload diagnostics record only bounded stages and status", () => {
  const listeners = new Map<string, (value: never) => void>();
  const page = {
    on: (event: string, callback: (value: never) => void) => listeners.set(event, callback),
    off: (event: string) => listeners.delete(event),
  } as unknown as Page;
  const snapshot = capturePhotoUploadStages(page);
  const emit = (event: string, value: unknown) => listeners.get(event)?.(value as never);
  const prepare = {
    url: () => "http://localhost/api/photos?secret=private",
    method: () => "POST",
    postData: () => JSON.stringify({ action: "prepare", secret: "private" }),
  };
  const put = {
    url: () => "http://localhost/cdn-cgi/local/r2/s3/bucket/key?signature=private",
    method: () => "PUT",
  };
  emit("request", prepare);
  emit("response", { request: () => prepare, status: () => 200 });
  emit("request", put);
  emit("requestfailed", put);
  expect(snapshot()).toEqual([
    { stage: "prepare", status: 200 },
    { stage: "put", failed: true },
  ]);
  expect(listeners.size).toBe(0);
});

test("failure reports redact URL parameters before writing files or stderr", async () => {
  const directory = await mkdtemp(join(tmpdir(), "browser-diagnostics-"));
  const path = join(directory, "browser-failure.json");
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const page = {
    isClosed: () => false,
    url: () => "https://example.com/?ticket=private-ticket#private-fragment",
    evaluate: vi.fn().mockResolvedValue({
      title: "Failed page",
      text:
        "https://example.com/sign-in?key=sk_test_example&next=private-next#private-fragment " +
        '{"x-amz-signature":"json-secret","X-Amz-Credential":"json-scope","x-amz-security-token":"json-session","authorization":"Bearer nested-token"}',
      inputs: [],
    }),
  } as unknown as Page;
  const info = {
    status: "failed",
    expectedStatus: "passed",
    outputPath: () => path,
  } satisfies Pick<TestInfo, "status" | "expectedStatus" | "outputPath">;
  try {
    await reportBrowserFailure({ page }, info, {
      selectedListingId: validatedListingId("not-a-uuid?secret=private"),
      photoResponses: [{ status: 200, resultCount: 0 }],
    });
    const stored = await readFile(path, "utf8");
    expect(JSON.parse(stored)).toEqual({
      url: "https://example.com/",
      title: "Failed page",
      text:
        "https://example.com/sign-in " +
        '{"x-amz-signature":"<REDACTED>","X-Amz-Credential":"<REDACTED>","x-amz-security-token":"<REDACTED>","authorization":"Bearer <REDACTED>"}',
      inputs: [],
      photoResponses: [{ status: 200, resultCount: 0 }],
    });
    expect(error).toHaveBeenCalledExactlyOnceWith(`Browser failure details:\n${stored}`);
    await reportBrowserFailure({ page }, info, { photoResponses: [] }, true);
    const sellerReport = await readFile(path, "utf8");
    expect(JSON.parse(sellerReport).url).toBe("/");
    expect(sellerReport).not.toContain("https://example.com");
    expect(sellerReport).not.toContain("private-next");
    expect(sellerReport).not.toContain("nested-token");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
