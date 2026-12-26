import test from "node:test";
import assert from "node:assert/strict";
import {
  csvHeader,
  reviewedHeader,
  missingAssignments,
  parseCsv,
  parseCasaPage,
  validateImport,
  reconcile,
  collectPages,
  fetchCasa,
} from "./import.ts";
const head = csvHeader.join(",") + "\n";
const row =
  'clinic-1,Clinic,"Suite 2, 3 Street",Sydney,NSW,AU,2000,-33,151,+61234567890,https://example.com,,Dr One,DAME';
const csv = head + row;
test("CSV joins multiple clinicians and duplicate qualifications", () => {
  const [practice] = parseCsv(
    csv + "\n" + row + "2\n" + row.replace("Dr One,DAME", "Dr Two,DAO"),
  );
  assert.equal(practice.examiners.length, 2);
  assert.deepEqual(practice.categories, ["DAME", "DAME2", "DAO"]);
  assert.equal(practice.address, "Suite 2, 3 Street");
});
test("Reject malformed or non-public fields", () => {
  for (const [a, b] of [
    ["clinic-1", "../traversal"],
    ["-33,151", ",151"],
    ["AU", "ZZ"],
    ["DAME", "GP"],
    ["-33", "-98"],
    ["https://example.com", "javascript:alert(1)"],
    ["Dr One", ""],
  ])
    assert.throws(() => parseCsv(csv.replace(a, b)));
  assert.throws(() => parseCsv(csv + "\n" + row.replace("Sydney", "Bathurst")));
});
test("Do not replace live data on partial or mismatched snapshots", async () => {
  const prior = parseCsv(csv);
  assert.throws(() => validateImport([], prior));
  assert.throws(() =>
    validateImport(parseCsv(csv.replace("DAME", "DAO")), prior),
  );
  assert.throws(() =>
    validateImport(parseCsv(csv.replace("clinic-1", "clinic-2")), prior),
  );
  await assert.rejects(fetchCasa(prior, "http://example.com"));
  assert.throws(() => parseCasaPage("<h1>Service unavailable</h1>"));
});
const field = (name: string, value: string) =>
  '<div class="field--name-field-' +
  name +
  '"><span class="field__item">' +
  value +
  "</span></div>";
const card =
  '<div class="card-search-results-table"><span class="field--name-title">Dr Lee - N999 - SYDNEY NSW</span>' +
  field("address-1", "Practice Clinic") +
  field("address-2", "3 Hope Street") +
  field("tx-country", "Australia") +
  field("tx-state-territory", "NSW") +
  field("tx-suburb-town-city", "Sydney") +
  field("tx-dame-types-services", "DAME") +
  field("casa-approved-aviation-con", "Yes") +
  "</div>";
test("CASA cards with street first keep the practice name and street separate", () => {
  const reversed = card
    .replace("Practice Clinic", "2 Hospital Road")
    .replace("3 Hope Street", "Example Hospital");
  const [p] = parseCasaPage(reversed).records;
  assert.equal(p.address, "2 Hospital Road");
  assert.equal(p.name, "Example Hospital");
  const withSuburb = card.replace("Practice Clinic", "1341 Dandenong Road, Chadstone")
    .replace("3 Hope Street", "Example Medical Centre Chadstone");
  assert.equal(parseCasaPage(withSuburb).records[0].name, "Example Medical Centre Chadstone");
  const suite = card.replace("Practice Clinic", "1 Centre Road").replace("3 Hope Street", "Suite 2");
  assert.equal(parseCasaPage(suite).records[0].address, "1 Centre Road, Suite 2");
});
test("CASA result card categories and cached coordinates", () => {
  const { records } = parseCasaPage(card);
  assert.deepEqual(records[0].categories, ["DAME", "CAAC"]);
  assert.equal(records[0].examiners[0].name, "Dr Lee");
  assert.equal(records[0].examiners[0].casaId, "N999");
  const [preserved] = reconcile(records, [
    { ...records[0], id: "clinic", lat: -33, lng: 151 },
  ]);
  assert.equal(preserved.id, "clinic");
  assert.equal(preserved.lat, -33);
  assert.throws(() => parseCasaPage(card.replace("DAME", "Unknown")));
});
test("Reviewed names survive a refresh only at the same site and for the same CASA examiner", () => {
  const reviewed = reviewedHeader.join(",") + "\n" + row + ",N999,Dr Alex One";
  const [p] = parseCsv(reviewed);
  const source = parseCsv(reviewed.replace("Dr Alex One", ""));
  assert.equal(reconcile(source, [p])[0].examiners[0].displayName, "Dr Alex One");
  const changed = parseCsv(reviewed.replace("N999,Dr Alex One", "N001,"));
  assert.equal(reconcile(changed, [p])[0].examiners[0].displayName, undefined);
  assert.throws(() => validateImport(changed, [p]), /N999/);
  assert.throws(() => parseCsv(reviewed.replace("N999", "bad-id")));
});
test("Losing an examiner at a shared practice fails even when totals are unchanged", () => {
  const before = parseCsv(csv + "\n" + row.replace("Dr One", "Dr Two"));
  const after = parseCsv(csv);
  assert.deepEqual(missingAssignments(before, after), ["clinic-1 / Dr Two / DAME"]);
  assert.throws(() => validateImport(after, before), /Dr Two/);
});
test("Check total count, page continuity and stop on truncation", async () => {
  await assert.rejects(
    collectPages([], async () => "Showing 1 - 1 of 2 results" + card),
    /Incomplete/,
  );
  const pages = [
    "Showing 1 - 1 of 2 results" +
      card +
      '<li class="pager__item--next"><a href="?page=1">Next</a></li>',
    "Showing 2 - 2 of 2 results" +
      card.replace("3 Hope Street", "4 Hope Street"),
  ];
  assert.equal((await collectPages([], async (i) => pages[i])).length, 2);
});
test("Audit mode quarantines missing addresses and still checks all record counts", async () => {
  const body = "Showing 1 - 2 of 2 results" + card + card.replace("Sydney", "");
  await assert.rejects(
    collectPages([], async () => body),
    /city/,
  );
  const rejected: number[] = [];
  const [p] = await collectPages(
    [],
    async () => body,
    (_page, row) => rejected.push(row),
  );
  assert.deepEqual(rejected, [2]);
  assert.equal(p.name, "Practice Clinic");
  await assert.rejects(
    collectPages(
      [],
      async () => body.replace("of 2", "of 3"),
      () => {},
    ),
    /Incomplete/,
  );
});
test("Non-Australian listing preserves contact fields with no inferred coordinates", () => {
  const foreign = card
    .replace("Australia", "United Kingdom")
    .replace("NSW", "UK")
    .replace("Sydney", "London")
    .replace("DAME", "DAO")
    .replace("</div>", "</div>" + field("website", "https://example.org"));
  const [p] = reconcile(parseCasaPage(foreign).records, []);
  assert.equal(p.country, "GB");
  assert.equal(p.website, "https://example.org/");
  assert.equal(p.lat, null);
});
test("Feed failures and suspicious CSV do not replace existing records", async (t) => {
  const snapshots = [csv, csv.replace("clinic-1", "clinic-2")];
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(snapshots.shift() || "offline", {
        status: snapshots.length ? 503 : 200,
      }),
  );
  const previous = parseCsv(csv);
  await assert.rejects(
    fetchCasa(previous, "https://example.org/records"),
    /HTTP 503/,
  );
  await assert.rejects(
    fetchCasa(previous, "https://example.org/records"),
    /10%/,
  );
});
test("Same site and local or international formatting for an Australian phone", () => {
  const [a] = parseCsv(csv);
  const [b] = parseCsv(
    csv.replace("+61234567890", "02 3456 7890").replace("Dr One", "Dr Two"),
  );
  const sites = reconcile([a, b], []);
  assert.equal(sites.length, 1);
  assert.equal(sites[0].examiners.length, 2);
  assert.throws(
    () => reconcile([a, { ...b, phone: "02 9999 9999" }], []),
    /conflicting/,
  );
});
