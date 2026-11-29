import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  plugins: [
    {
      name: "test-cloudflare-workers",
      resolveId: (id) => (id === "cloudflare:workers" ? "\0test-cloudflare-workers" : undefined),
      load: (id) =>
        id === "\0test-cloudflare-workers"
          ? "export const env = { PHOTOS: globalThis.testPhotoBucket }"
          : undefined,
    },
  ],
  test: {
    include: [
      "tests/{admin-browser-support,browser-diagnostics,clerk-http-support,auth,separator,test-compose,directory-search,directory-query,directory,profiles-storage,favorites,http,saved-searches,seller-drafts.http,seller-drafts-storage,seller-submission-storage,published-revision-storage,migrations,drafts-storage,photo-deletion,photos,presigned-storage,public-comparison}.test.ts",
    ],
    fileParallelism: false,
  },
});
