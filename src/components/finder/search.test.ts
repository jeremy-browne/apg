import { test } from "node:test";
import assert from "node:assert/strict";
import { findPractices, distance, inside, type Filters } from "./search.ts";
import { samples } from "../../directory/sample.ts";
import { parseCsv, reviewedHeader } from "../../directory/import.ts";

const filters: Filters = { categories: ["DAME", "DAME2"], text: "", country: "", state: "", pricesOnly: false };
test("CASA initials, reviewed names, short surnames, IDs and street aliases find the mapped practice", () => {
  const csv = reviewedHeader.join(",") + "\n" +
    'clinic,Example Clinic,"1341 Dandenong Road, Chadstone",Melbourne,VIC,AU,3148,-37.887,145.085,,,,Dr K NG,DAME,V418,Dr Kevin J. Ng';
  const sites = parseCsv(csv + "\n" + csv.split("\n")[1].replace("clinic,", "other,").replace("Dr K NG", "Dr A Lee").replace("V418,Dr Kevin J. Ng", "V419,"));
  for (const text of ["Kevin Ng", "Dr Kevin Ng", "Dr. K. Ng", "K Ng Chadstone", "Ng", "V418", "Dr Kevin J Ng 3148"]) {
    const rows = findPractices(sites, { ...filters, text, origin: [145.08, -37.89], radius: 5 }, 0);
    assert.deepEqual(rows.map(r => r.practice.id), ["clinic"], text);
  }
  assert.equal(findPractices(sites, { ...filters, text: "1341 Dandenong Rd" }, 0).length, 2);
  assert.equal(findPractices(sites, { ...filters, text: "Kenneth Ng" }, 0).length, 0);
  const initialsOnly = parseCsv(csv.replace("Dr Kevin J. Ng", ""));
  assert.equal(findPractices(initialsOnly, { ...filters, text: "Kevin Ng" }, 0)[0].practice.examiners[0].name, "Dr K NG");
  assert.equal(findPractices(initialsOnly, { ...filters, text: "Alex Ng" }, 0).length, 0);
});
test("OR filters match once, with foreign approvals independent of country", () => {
  assert.equal(findPractices(samples, filters, 0).length, samples.length - 1);
  assert.deepEqual(
    findPractices(samples, { ...filters, categories: ["FOREIGN"], country: "AU" }, 0).map(
      (row) => row.practice.city,
    ),
    ["Lilydale"],
  );
  assert.deepEqual(findPractices(samples, { ...filters, categories: [] }, 0), []);
  assert.equal(findPractices(samples, { ...filters, text: "examiner 7 perth" }, 0)[0].practice.city, "Perth");
  assert.equal(findPractices(samples, { ...filters, text: "0800" }, 0)[0].practice.city, "Darwin");
});
test("nearby results sort locally, respect radius and exclude unknown locations", () => {
  assert.ok(Math.abs(distance([144.96, -37.81], [151.21, -33.87]) - 714) < 5);
  const records = [...samples, { ...samples[0], lat: null, id: "unknown" }];
  const nearby = { ...filters, origin: [144.96, -37.81] as [number, number] };
  assert.equal(findPractices(records, nearby, 0).at(-1)?.practice.id, "unknown");
  assert.deepEqual(
    findPractices(records, { ...nearby, radius: 50 }, 0).map((r) => r.practice.city),
    ["Melbourne", "Lilydale"],
  );
  assert.ok(inside([-179, 0], [170, -10, 190, 10]));
  assert.ok(!inside([150, 0], [170, -10, -170, 10]));
});
test("two sponsored positions rotate, never bypass filters or duplicate organic rows", () => {
  const data = samples.map((p) => ({ ...p, sponsored: true }));
  const first = findPractices(data, filters, 0);
  const second = findPractices(data, filters, 1);
  assert.equal(first.filter((r) => r.sponsored).length, 2);
  assert.notEqual(first[0].practice.id, second[0].practice.id);
  assert.equal(new Set(first.map((r) => r.practice.id)).size, samples.length - 1);
  assert.equal(findPractices(data, { ...filters, pricesOnly: true }, 0).length, 0);
});
