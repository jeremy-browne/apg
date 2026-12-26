import { readFile } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { join } from "node:path";
import { parse } from "csv-parse";
import {
  reviewedHeader,
  missingAssignments,
  parseCsv,
  fetchCasa,
  parseCasaPage,
  reconcile,
  collectPages,
  validateImport,
} from "../src/directory/import.ts";

const [, , command, input, source] = process.argv;
const load = async (filename) => parseCsv(await readFile(filename, "utf8"));
const normal = (text) =>
  text.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
const key = (p) =>
  [p.country, p.state, p.city, p.postcode, p.address].map(normal).join("|");

function exportCsv(practices) {
  const rows = [reviewedHeader.join(",")];
  for (const p of practices) {
    const emit = (e, codes) => {
      const row = { ...p, examiner: e?.name, casaId: e?.casaId, displayName: e?.displayName, categories: codes.join("|") };
      rows.push(
        reviewedHeader
          .map((k) => '"' + String(row[k] ?? "").replaceAll('"', '""') + '"')
          .join(","),
      );
    };
    for (const e of p.examiners) emit(e, e.categories);
    const rest = p.categories.filter(
      (c) => !p.examiners.some((e) => e.categories.includes(c)),
    );
    if (rest.length) emit(null, rest);
  }
  const csv = rows.join("\n");
  validateImport(parseCsv(csv), practices);
  console.error(
    practices.length +
      " sites, " +
      practices.filter((p) => p.lat === null).length +
      " require coordinate review",
  );
  console.log(csv);
}

// Keep only exact candidate matches. Never assign a town centroid to a clinic.
async function enrich(practices, stream) {
  const todo = new Map(
    practices.filter((p) => p.lat === null).map((p) => [key(p), new Set()]),
  );
  for await (const candidate of stream) {
    if (!candidate.lat && !candidate.lng) continue;
    todo
      .get(key(candidate))
      ?.add(JSON.stringify([candidate.lat, candidate.lng]));
  }
  for (const p of practices) {
    const possible = todo.get(key(p));
    if (p.lat === null && possible?.size === 1)
      [p.lat, p.lng] = JSON.parse([...possible][0]);
  }
  return practices;
}

switch (command) {
  case "verify":
  case "audit": {
    let rejected = 0, conflicts = 0;
    const verify = command === "verify";
    const candidate = source ? await load(source) : [];
    const practices = await collectPages(
      verify ? [] : candidate,
      (page) =>
        readFile(join(input, String(page).padStart(3, "0") + ".html"), "utf8"),
      (page, row, error) => {
        if (!row) {
          conflicts++;
          console.error(error);
          return;
        }
        rejected++;
        console.error("Page " + page + " row " + row + ": " + error);
      },
    );
    console.error("QA ONLY. Rejected " + rejected + " contacts for review.");
    if (!verify) {
      exportCsv(practices);
      break;
    }
    if (!source) throw Error("Supply the snapshot CSV to verify.");
    const missing = missingAssignments(practices, candidate);
    const unexpected = missingAssignments(candidate, practices);
    const sites = new Map(candidate.map(p => [p.id, p]));
    const moved = practices.filter(p => {
      const site = sites.get(p.id);
      return !site || key(site) !== key(p) || normal(site.name) !== normal(p.name);
    });
    for (const id of missing) console.error("Missing:", id);
    for (const id of unexpected) console.error("Additional:", id);
    for (const p of moved) console.error("Changed or missing site:", p.id);
    const mapped = candidate.filter(p => p.lat !== null).length;
    console.log(JSON.stringify({
      rejected, conflicts, sourceSites: practices.length, snapshotSites: candidate.length,
      missing: missing.length, additional: unexpected.length, changedSites: moved.length,
      mapped, listOnly: candidate.length - mapped,
    }));
    if (rejected || conflicts || missing.length || unexpected.length || moved.length) process.exitCode = 1;
    break;
  }
  case "pages":
    exportCsv(
      await collectPages(source ? await load(source) : [], (page) =>
        readFile(join(input, String(page).padStart(3, "0") + ".html"), "utf8"),
      ),
    );
    break;
  case "page":
    exportCsv(
      reconcile(parseCasaPage(await readFile(input, "utf8")).records, []),
    );
    break;
  case "fetch":
    exportCsv(await fetchCasa(input ? await load(input) : []));
    break;
  case "preview": {
    const practices = await load(input);
    validateImport(practices, []);
    if (practices.some(p => p.id.startsWith("sample-")))
      throw Error("Do not mix example practices into a CASA preview.");
    // Only the public fields accepted by parseCsv, never the raw import or notes.
    console.log(JSON.stringify({ checkedAt: new Date().toISOString(), practices }));
    break;
  }
  case "check": {
    const practices = await load(input);
    validateImport(practices, source ? await load(source) : []);
    console.log(practices.length + " valid locations");
    break;
  }
  case "geocode": {
    const candidates = createReadStream(source).pipe(
      parse({ bom: true, columns: true, trim: true, skip_empty_lines: true }),
    );
    exportCsv(await enrich(await load(input), candidates));
    break;
  }
  default:
    throw Error(
      "Use preview snapshot.csv | verify folder snapshot.csv | audit folder | pages folder [previous.csv] | page saved.html | fetch [previous.csv] | check snapshot.csv [previous.csv] | geocode snapshot.csv addresses.csv",
    );
}
