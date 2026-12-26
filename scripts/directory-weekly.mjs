// Offline only. The public snapshot must never contain review notes or rejected cards.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  collectPages, parseCsv, reviewedCsv, validateImport, missingAssignments, validPhone,
} from "../src/directory/import.ts";

const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const readJson = async path => JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""));
const fresh = (dir, name, value) => writeFile(join(dir, name),
  typeof value === "string" ? value : JSON.stringify(value, null, 2) + "\n", { flag: "wx" });

export async function inventory(read) {
  const entries = new Map();
  const issues = new Map();
  const sites = await collectPages([], read, (page, row, error) => {
    issues.set(row ? page + ":" + row : error.split(" ").at(-1), error);
  }, (page, row, text, id) => {
    // Include the original contact text. Even changes to a withheld phone,
    // a restricted-access note or a rejected card invalidate prior approval.
    const hash = digest(text);
    const key = id || "rejected:" + hash;
    if (!entries.has(key)) entries.set(key, { hashes: [], cards: [] });
    const item = entries.get(key);
    item.hashes.push(hash);
    item.cards.push({ page, row });
  });
  const byId = new Map(sites.map(p => [p.id, p]));
  return Object.fromEntries([...entries].map(([id, item]) => {
    const site = byId.get(id);
    const { page, row } = item.cards[0];
    const issue = issues.get(site ? id : page + ":" + row)?.replace(/contact \d+ \(/, "contact (");
    if (!site && !issue) throw Error("Unaccounted contact " + id);
    const fingerprint = digest([item.hashes.sort(), site, issue]);
    return [id, { fingerprint, site, issue, cards: item.cards }];
  }));
}

export function prepare(current, prior = {}) {
  const decisions = {};
  const pending = [];
  for (const [id, entry] of Object.entries(current)) {
    const old = prior[id];
    if (old?.fingerprint === entry.fingerprint) decisions[id] = old;
    else {
      pending.push(id);
      decisions[id] = { fingerprint: entry.fingerprint, action: "review", reason: "", evidence: "" };
    }
  }
  const removed = Object.keys(prior).filter(id => !Object.hasOwn(current, id));
  return { decisions, pending, removed };
}

export function publishable(current, decisions) {
  if (Object.keys(current).length !== Object.keys(decisions).length)
    throw Error("Review inventory changed");
  const sites = [];
  for (const [id, entry] of Object.entries(current)) {
    const d = decisions[id];
    if (!d || d.fingerprint !== entry.fingerprint || !d.reason?.trim())
      throw Error("Incomplete or stale review for " + id);
    if (d.action === "exclude") continue;
    if (!["list", "map"].includes(d.action) || !d.evidence?.trim())
      throw Error("Review public enquiries for " + id);
    const p = structuredClone(entry.site ?? d.recovered);
    if (!p) throw Error("Missing reviewed contact " + id);
    // A move changes the source slug. Only use an old ID after confirming
    // continuity, so existing links, reviews and prices follow the practice.
    if (d.retainId) p.id = d.retainId;
    if (d.location) {
      for (const key of Object.keys(d.location)) {
        if (!["address", "city", "state", "country", "postcode"].includes(key))
          throw Error("Invalid location correction for " + id);
        p[key] = d.location[key];
      }
    }
    // null removes a dead source link. A missing field keeps the source value.
    if (d.website === null) delete p.website;
    else if (d.website) p.website = d.website;
    // A missing field keeps the source value. A phone can be corrected, not blanked.
    if (d.phone !== undefined) {
      const phone = typeof d.phone === "string" ? d.phone.trim() : "";
      if (!validPhone(phone)) throw Error("Invalid phone correction for " + id);
      p.phone = phone;
    }
    if (d.booking) p.booking = d.booking;
    if (!p.phone && !p.website && !p.booking) throw Error("Missing public contact for " + id);
    if (d.action === "map") {
      if (!Number.isFinite(d.lat) || !Number.isFinite(d.lng) || !d.positionSource?.trim()
        || /street address not listed|address provided upon booking|^p\.?o\.? box\b|telehealth|mobile aviation/i.test(p.address))
        throw Error("Check map evidence for " + id);
      p.lat = d.lat;
      p.lng = d.lng;
    } else {
      p.lat = p.lng = null;
    }
    for (const e of p.examiners) {
      const name = d.displayNames?.[e.casaId || e.name];
      if (name) e.displayName = name;
    }
    sites.push(p);
  }
  validateImport(sites, []);
  const csv = reviewedCsv(sites);
  const parsed = parseCsv(csv);
  if (parsed.length !== sites.length || missingAssignments(parsed, sites).length)
    throw Error("Review CSV round trip");
  return csv;
}

async function run([mode, folder, out, previous]) {
  if (!folder || !out || !["prepare", "check"].includes(mode))
    throw Error("Use prepare|check pages run [previous-run]");
  const current = await inventory(n => readFile(join(folder, String(n).padStart(3, "0") + ".html"), "utf8"));
  const prior = previous ? await readJson(join(previous, "decisions.json")) : {};
  const priorText = previous ? await readFile(join(previous, "approved.csv"), "utf8") : "";
  if (previous && publishable(await readJson(join(previous, "source.json")), prior) !== priorText)
    throw Error("The prior decisions do not reproduce the approved CSV");
  const baseline = digest([prior, priorText]);
  const { decisions, pending, removed } = prepare(current, prior);
  if (mode === "prepare") {
    await mkdir(out);
    await fresh(out, "source.json", current);
    await fresh(out, "decisions.json", decisions);
    await fresh(out, "changes.json", { baseline, pending, removed });
    console.log({ entries: Object.keys(current).length, pending: pending.length, removed: removed.length });
    return;
  }
  const changes = await readJson(join(out, "changes.json"));
  if (changes.baseline !== baseline) throw Error("Use the same baseline as prepare");
  if (digest(current) !== digest(await readJson(join(out, "source.json"))))
    throw Error("Source pages changed since preparation. Start a fresh run.");
  const csv = publishable(current, await readJson(join(out, "decisions.json")));
  const sites = parseCsv(csv);
  if (previous) {
    const before = parseCsv(priorText);
    const after = new Map(sites.map(p => [p.id, p]));
    const unpinned = before.filter(p => p.lat !== null && after.get(p.id)?.lat === null);
    if (unpinned.length && !changes.pinReview?.trim())
      throw Error("Explain lost map positions in changes.json pinReview: " +
        unpinned.map(p => p.id).join(", "));
    const lost = missingAssignments(before, sites).sort();
    if (lost.length && (!changes.removalReview?.trim()
      || JSON.stringify(lost) !== JSON.stringify(changes.approvedWithdrawals)))
      throw Error("Review these exact withdrawals in changes.json: " + JSON.stringify(lost));
    // Only explicitly reviewed assignments can be dropped. Keep the normal
    // country, coverage and volume checks even for a reviewed withdrawal.
    validateImport(sites, before, lost);
  }
  if (removed.length && !changes.removalReview?.trim())
    throw Error("Document missing source records in changes.json removalReview");
  await fresh(out, "approved.csv", csv);
  console.log({ listed: sites.length, mapped: sites.filter(p => p.lat !== null).length });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  await run(process.argv.slice(2));
