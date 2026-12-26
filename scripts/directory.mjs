import { readFile } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { join } from "node:path";
import { parse } from "csv-parse";
import {
  csvHeader,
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
  const rows = [csvHeader.join(",")];
  for (const p of practices) {
    const emit = (examiner, codes) => {
      const row = { ...p, examiner, categories: codes.join("|") };
      rows.push(
        csvHeader
          .map((k) => '"' + String(row[k] ?? "").replaceAll('"', '""') + '"')
          .join(","),
      );
    };
    for (const e of p.examiners) emit(e.name, e.categories);
    const rest = p.categories.filter(
      (c) => !p.examiners.some((e) => e.categories.includes(c)),
    );
    if (rest.length) emit("", rest);
  }
  const csv = rows.join("\n");
  parseCsv(csv);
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
  case "audit": {
    let rejected = 0;
    const practices = await collectPages(
      source ? await load(source) : [],
      (page) =>
        readFile(join(input, String(page).padStart(3, "0") + ".html"), "utf8"),
      (page, row, error) => {
        if (!row) {
          console.error(error);
          return;
        }
        rejected++;
        console.error("Page " + page + " row " + row + ": " + error);
      },
    );
    console.error("QA ONLY. Rejected " + rejected + " contacts for review.");
    exportCsv(practices);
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
      "Use audit folder | pages folder [previous.csv] | page saved.html | fetch [previous.csv] | check snapshot.csv [previous.csv] | geocode snapshot.csv addresses.csv",
    );
}
