import { test } from "node:test";
import assert from "node:assert/strict";
import { regions } from "./regions.ts";
import { samples } from "./sample.ts";

const fixtures = Array.from({ length: 5 }, (_, i) => ({
  ...samples[0],
  id: String(i),
  address: i + " Main Street",
}));

test("state landing page requires five distinct addresses and suppresses an identical city", () => {
  assert.deepEqual(regions(fixtures.slice(0, 4)), []);
  assert.deepEqual(regions([...fixtures.slice(0, 4), fixtures[0]]), []);
  assert.deepEqual(
    regions(fixtures).map((r) => r.slug),
    ["victoria"],
  );
  assert.deepEqual(
    regions([...fixtures, samples[1]]).map((r) => r.slug),
    ["melbourne-vic-au", "victoria"],
  );
});
test("worldwide city pages disambiguate localities by region and country", () => {
  const places = ["CA", "GB"].flatMap((country) =>
    fixtures.map((p) => ({ ...p, country, state: "", city: "London" })),
  );
  const pages = regions(places);
  assert.deepEqual(
    pages.map((r) => r.slug),
    ["london-ca", "london-gb"],
  );
  assert.ok(pages.every((r) => r.practices.length === 5));
});
