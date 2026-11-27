import { createRouter, defaultParseSearch, defaultStringifySearch } from "@tanstack/react-router";
import { directorySearchFromUrl } from "./lib/directory-search";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  return createRouter({
    routeTree,
    scrollRestoration: true,
    parseSearch: (search) => ({
      ...defaultParseSearch(search),
      ...directorySearchFromUrl(search),
    }),
    stringifySearch: (search) => {
      const params = new URLSearchParams(defaultStringifySearch(search));
      for (const key of [
        "q",
        "category",
        "city",
        "operatingModel",
        "scale",
        "minPrice",
        "maxPrice",
        "minRevenue",
        "maxRevenue",
        "minProfit",
        "maxProfit",
        "minAge",
        "maxAge",
        "sort",
        "view",
      ]) {
        params.delete(key);
        const value = search[key];
        if (Array.isArray(value)) {
          for (const item of value) params.append(key, String(item));
        } else if (typeof value === "string" && value) {
          params.set(key, value);
        }
      }
      const result = params.toString();
      return result ? `?${result}` : "";
    },
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
