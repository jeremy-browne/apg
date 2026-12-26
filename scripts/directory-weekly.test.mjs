import test from "node:test";
import assert from "node:assert/strict";
import { inventory, prepare, publishable } from "./directory-weekly.mjs";
import { parseCsv, validateImport } from "../src/directory/import.ts";

const page = (note = "", city = "Darwin") => async () =>
  '<p>Showing 1 - 1 of 1 results</p><div class="card-search-results-table">' +
  '<span class="field--name-title">Dr Test - N123 - Darwin</span>' +
  '<p class="field--name-field-tx-dame-types-services">DAME</p>' +
  '<p class="field--name-field-address-1">1 Main St</p>' +
  '<p class="field--name-field-tx-country">Australia</p>' +
  '<p class="field--name-field-tx-state-territory">NT</p>' +
  '<p class="field--name-field-phone">08 1111 1111</p>' +
  '<p class="field--name-field-tx-suburb-town-city">' + city + '</p>' + note + '</div>';

test("unchanged locations keep their pin and display name, changed access requires fresh review", async () => {
  const source = await inventory(page());
  const { decisions, pending: [id] } = prepare(source);
  assert.throws(() => publishable(source, decisions));
  Object.assign(decisions[id], { action: "map", reason: "Booking page", evidence: "Example clinic",
    displayNames: { N123: "Dr Example Test" }, positionSource: "Example address register", lat: -12.4, lng: 130.8 });
  const next = prepare(source, decisions);
  assert.deepEqual(next.pending, []);
  const [site] = parseCsv(publishable(source, next.decisions));
  assert.equal(site.lat, -12.4);
  assert.equal(site.examiners[0].displayName, "Dr Example Test");
  const changed = await inventory(page("Employees only"));
  assert.deepEqual(prepare(changed, decisions).pending, [id]);
  assert.throws(() => publishable(changed, decisions), /stale/);
  assert.deepEqual(prepare(await inventory(page("", "Palmerston")), decisions).removed, [id]);
});

test("exclusions persist, missing evidence and missing public contact block export", async () => {
  const source = await inventory(page());
  const { decisions, pending: [id] } = prepare(source);
  Object.assign(decisions[id], { action: "exclude", reason: "Restricted" });
  assert.equal(prepare(source, decisions).decisions[id].action, "exclude");
  assert.throws(() => publishable(source, decisions), /Empty/);
  decisions[id].action = "list";
  assert.throws(() => publishable(source, decisions), /enquiries/);
  decisions[id].evidence = "Phone";
  delete source[id].site.phone;
  assert.throws(() => publishable(source, decisions), /contact/);
  decisions[id].booking = "https://clinic.example/book";
  assert.equal(parseCsv(publishable(source, decisions))[0].lat, null);
  Object.assign(decisions[id], { action: "map", lat: 10, lng: 20, positionSource: "Example" });
  source[id].site.address = "Street address not listed";
  assert.throws(() => publishable(source, decisions), /map evidence/);
});

test("a decision can keep, replace or clear the source website", async () => {
  const source = await inventory(page('<p class="field--name-field-website">https://dead.example/</p>'));
  const { decisions, pending: [id] } = prepare(source);
  Object.assign(decisions[id], { action: "list", reason: "Phone enquiries", evidence: "Phone" });
  const website = () => parseCsv(publishable(source, decisions))[0].website;
  assert.equal(website(), "https://dead.example/");
  decisions[id].website = "https://clinic.example/";
  assert.equal(website(), "https://clinic.example/");
  decisions[id].website = null;
  assert.equal(website(), undefined);
  // The cleared value survives the JSON file and the next unchanged week.
  const next = prepare(source, JSON.parse(JSON.stringify(decisions)));
  assert.deepEqual(next.pending, []);
  assert.equal(parseCsv(publishable(source, next.decisions))[0].website, undefined);
  assert.equal(source[id].site.website, "https://dead.example/");
  // Another public contact is still required.
  delete source[id].site.phone;
  assert.throws(() => publishable(source, decisions), /Missing public contact/);
  decisions[id].booking = "https://clinic.example/book";
  assert.equal(website(), undefined);
});

test("rejected contacts stay blocked and withdrawal approval cannot bypass loss checks", async () => {
  await assert.rejects(inventory(page("", "")), /Empty/);
  const source = await inventory(async () =>
    (await page("", "")()).replace("1 - 1 of 1", "1 - 2 of 2") + (await page()()));
  const { decisions, pending: [id] } = prepare(source);
  assert.match(id, /^rejected:/);
  assert.throws(() => publishable(source, decisions));
  const sites = Object.values(await inventory(page())).map(r => r.site);
  assert.throws(() => validateImport([], sites, ["anything"]));
  const changed = structuredClone(sites);
  changed[0].examiners[0].casaId = "N222";
  assert.throws(() => validateImport(changed, sites, ["another change"]), /removed/);
  validateImport(changed, sites, [sites[0].id + " / N123 / DAME"]);
});
