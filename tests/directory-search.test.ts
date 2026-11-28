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

test("GET filters ignore blank selects but keep repeated selections", () => {
  const criteria = normalizeDirectorySearch(
    directorySearchFromUrl("category=&category=2&city=&city=2&city=3"),
  );
  assert.deepEqual(criteria?.category, ["2"]);
  assert.deepEqual(criteria?.city, ["2", "3"]);
});

test("taxonomy IDs are canonical without losing precision", () => {
  const criteria = normalizeDirectorySearch(
    directorySearchFromUrl("category=0002&city=9007199254740993"),
  );
  assert.deepEqual(criteria?.category, ["2"]);
  assert.deepEqual(criteria?.city, ["9007199254740993"]);
});

test("literal array-like model labels remain literal", () => {
  const criteria = normalizeDirectorySearch(
    directorySearchFromUrl(`operatingModel=${encodeURIComponent('["Hybrid"]')}`),
  );
  assert.deepEqual(criteria?.operatingModel, ['["Hybrid"]']);
});

test("stored filter labels longer than 80 characters remain usable", () => {
  const criteria = normalizeDirectorySearch(directorySearchFromUrl(`scale=${"x".repeat(81)}`));
  assert.deepEqual(criteria?.scale, ["x".repeat(81)]);
});

test("directory criteria reject unknown fields, unsupported values, and reversed ranges", () => {
  assert.equal(normalizeDirectorySearch({ category: ["abc"] }), null);
  assert.equal(normalizeDirectorySearch({ category: ["2"], offerType: "asset" }), null);
  assert.equal(directorySearchSchema.safeParse({ minPrice: "20", maxPrice: "10" }).success, false);
});
