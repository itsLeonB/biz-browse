import { test } from "vitest";
import assert from "node:assert/strict";
import {
  directorySearchFromUrl,
  directorySearchSchema,
  directorySearchToUrl,
  normalizeDirectorySearch,
} from "../src/lib/directory-search";

test("directory URLs keep repeated filters and normalize encoded legacy arrays", () => {
  const parsed = directorySearchFromUrl(
    "q=kopi&category=%5B%222%22%5D&city=2&city=3&operatingModel=Hybrid&scale=Menengah",
  );
  const criteria = normalizeDirectorySearch(parsed);
  assert.deepEqual(criteria, {
    q: "kopi",
    category: ["2"],
    city: ["2", "3"],
    operatingModel: ["Hybrid"],
    scale: ["Menengah"],
    minPrice: "",
    maxPrice: "",
    minRevenue: "",
    maxRevenue: "",
    minProfit: "",
    maxProfit: "",
    minAge: "",
    maxAge: "",
    sort: "name-asc",
    view: "grid",
  });
  assert.deepEqual(normalizeDirectorySearch(criteria ?? {}), criteria);
  assert.equal(
    directorySearchToUrl(criteria ?? {}),
    "?q=kopi&category=2&city=2&city=3&operatingModel=Hybrid&scale=Menengah&sort=name-asc&view=grid",
  );
});

test("directory criteria reject unknown fields, unsupported values, and reversed ranges", () => {
  assert.equal(normalizeDirectorySearch({ category: ["abc"] }), null);
  assert.equal(normalizeDirectorySearch({ category: ["2"], offerType: "asset" }), null);
  assert.equal(directorySearchSchema.safeParse({ minPrice: "20", maxPrice: "10" }).success, false);
});
