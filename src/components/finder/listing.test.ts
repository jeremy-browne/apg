import test from "node:test";
import assert from "node:assert/strict";
import { listing } from "./listing.ts";
import { samples } from "../../directory/sample.ts";

test("finder results escape directory text", () => {
  const bad = `"><script>alert('1')</script>&`;
  const html = listing({ ...samples[0], id: bad, name: bad, address: bad, examiners: [{ name: bad + "x", categories: ["DAME"] }] }, bad);
  assert.doesNotMatch(html, /<script/);
  assert.match(html, /&lt;script&gt;/);
});

test("finder results show ratings, prices and missing map pins", () => {
  const html = listing({ ...samples[0], lat: null, lng: null, rating: 4.7, reviewCount: 1,
    prices: [{ service: "Class 2", amount: 210, currency: "AUD", date: "2026-11", source: "pilot" }] }, "Australia");
  assert.match(html, /Service rating 4\.7\/5 \(1 review\)/);
  assert.match(html, /Class 2 · AUD\s210\.00 · Community reported 2026-11/);
  assert.match(html, /<span>List only<\/span>/);
});
