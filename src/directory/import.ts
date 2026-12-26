import { parse } from "csv-parse/browser/esm/sync";
import { parseFragment, type DefaultTreeAdapterTypes as Html } from "parse5";
import { labels, type Practice, type Category } from "./types.ts";

export const csvHeader = [
  "id",
  "name",
  "address",
  "city",
  "state",
  "country",
  "postcode",
  "lat",
  "lng",
  "phone",
  "website",
  "booking",
  "examiner",
  "categories",
];
export const reviewedHeader = [...csvHeader, "casaId", "displayName"];
const categories = Object.keys(labels) as Category[];
const countries = new Set(
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(
    " ",
  ),
);
const states = ["ACT", "NSW", "NT", "QLD", "SA", "TAS", "VIC", "WA"];
const normal = (s: string) =>
  s
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const location = (p: Practice) =>
  [p.country, p.state, p.city, p.postcode, p.address].map(normal).join("|");
const clean = (s: string) => s.replace(/\s+/g, " ").trim();

function url(value: string): string | undefined {
  if (!value) return;
  if (!/^https?:\/\//i.test(value) || /\s/.test(value))
    throw Error("Expected public http(s) URL");
  const parsed = new URL(value);
  if (parsed.username || parsed.password || !parsed.hostname.includes("."))
    throw Error("Invalid website");
  return parsed.href;
}

function coordinate(value: string, limit: number) {
  if (!value) return null;
  if (!/^-?\d+(\.\d+)?$/.test(value) || Math.abs(Number(value)) > limit)
    throw Error("Invalid coordinates");
  return Number(value);
}

export const validPhone = (value: string) => /^\+?[\d() .-]{5,40}$/.test(value);

type Row = Record<string, string>;
function fromRow(r: Row): Practice {
  if (
    Object.values(r).some((v) => v.length > 512 || /[\x00-\x1f\x7f<>]/.test(v))
  )
    throw Error("Invalid characters or oversized field");
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(r.id) || r.id.length > 120)
    throw Error("Invalid practice slug");
  if (
    !r.name ||
    !r.city ||
    !r.address ||
    !countries.has(r.country.toUpperCase())
  )
    throw Error("Name, city, address and ISO country required");
  const country = r.country.toUpperCase();
  const state = country === "AU" ? r.state.toUpperCase() : r.state;
  if (
    country === "AU" &&
    (!states.includes(state) || (r.postcode && !/^\d{4}$/.test(r.postcode)))
  )
    throw Error("Invalid Australian state/postcode");
  const lat = coordinate(r.lat, 90),
    lng = coordinate(r.lng, 180);
  if (lat !== null && r.address === "Street address not listed")
    throw Error("Confirm street address before mapping");
  if ((lat === null) !== (lng === null) || (lat === 0 && lng === 0))
    throw Error("Supply both coordinates or neither");
  if (r.phone && !validPhone(r.phone))
    throw Error("Invalid phone number");
  const codes = [
    ...new Set(
      r.categories
        .toUpperCase()
        .split("|")
        .map((s) => s.trim()),
    ),
  ] as Category[];
  if (!codes.every((c) => categories.includes(c)))
    throw Error("Unknown category");
  if (r.casaId && !/^[A-Z]{1,3}\d+$/.test(r.casaId))
    throw Error("Invalid CASA examiner identifier");
  if (!r.examiner && (r.casaId || r.displayName))
    throw Error("Examiner metadata requires a source name");
  if (
    !r.examiner &&
    codes.some((c) => ["DAME", "DAME2", "FOREIGN", "DAO", "CO"].includes(c))
  )
    throw Error("Examiner name required");
  return {
    id: r.id,
    name: r.name,
    address: r.address,
    city: r.city,
    state,
    country,
    postcode: r.postcode,
    lat,
    lng,
    phone: r.phone || undefined,
    website: url(r.website),
    booking: url(r.booking),
    examiners: r.examiner ? [{
      name: r.examiner, categories: [...codes],
      casaId: r.casaId || undefined, displayName: r.displayName || undefined,
    }] : [],
    categories: codes,
  };
}

function combine(a: Practice, b: Practice) {
  a.categories = [...new Set([...a.categories, ...b.categories])];
  for (const e of b.examiners) {
    // Some additional approvals are listed separately with no examiner ID.
    const existing = a.examiners.find((x) => normal(x.name) === normal(e.name)
      && (!x.casaId || !e.casaId || x.casaId === e.casaId));
    if (existing) {
      if (existing.displayName && e.displayName && existing.displayName !== e.displayName)
        throw Error("Conflicting reviewed examiner names");
      existing.casaId ||= e.casaId;
      existing.displayName ||= e.displayName;
      existing.categories = [
        ...new Set([...existing.categories, ...e.categories]),
      ];
    } else a.examiners.push(e);
  }
}

/** A complete reviewed snapshot, one row per practitioner/site. */
export function parseCsv(text: string): Practice[] {
  if (text.length > 4_000_000) throw Error("Directory CSV exceeds 4 MB");
  const [header, ...rows]: string[][] = parse(text, {
    bom: true,
    skip_empty_lines: true,
    trim: true,
    max_record_size: 4096,
  });
  if (!header || ![csvHeader, reviewedHeader].some((cols) =>
    cols.length === header.length && cols.every((key, i) => header[i] === key)))
    throw Error("Expected CSV header: " + csvHeader.join(","));
  if (!rows.length || rows.length > 10000)
    throw Error("Expected 1–10000 listings");
  const practices = new Map<string, Practice>();
  for (const [index, fields] of rows.entries()) {
    try {
      const p = fromRow(
        Object.fromEntries(header.map((key, i) => [key, fields[i].trim()])),
      );
      const existing = practices.get(p.id);
      if (!existing) practices.set(p.id, p);
      else {
        for (const key of [
          "name",
          "address",
          "city",
          "state",
          "country",
          "postcode",
          "lat",
          "lng",
          "phone",
          "website",
          "booking",
        ] as const)
          if (existing[key] !== p[key])
            throw Error("Inconsistent " + key + " for a shared practice ID");
        combine(existing, p);
      }
    } catch (err) {
      throw Error(
        "CSV row " +
          (index + 2) +
          ": " +
          (err instanceof Error ? err.message : "Invalid listing"),
      );
    }
  }
  return [...practices.values()];
}

type Examiner = Practice["examiners"][number];
const sameExaminer = (a: Examiner, b: Examiner) =>
  a.casaId === b.casaId && normal(a.name) === normal(b.name);

// Check assignments individually. Practice and category counts alone cannot
// detect one doctor disappearing from a shared clinic.
export function missingAssignments(expected: Practice[], actual: Practice[]) {
  const sites = new Map(actual.map(p => [p.id, p]));
  const missing: string[] = [];
  for (const p of expected) {
    const site = sites.get(p.id);
    for (const e of p.examiners) {
      for (const c of e.categories)
        if (!site?.examiners.some(x => normal(x.name) === normal(e.name)
          && (!e.casaId || x.casaId === e.casaId) && x.categories.includes(c)))
          missing.push([p.id, e.casaId || e.name, c].join(" / "));
    }
    for (const c of p.categories)
      if (!p.examiners.some(e => e.categories.includes(c)) && !site?.categories.includes(c))
        missing.push([p.id, c].join(" / "));
  }
  return missing;
}

export function validateImport(next: Practice[], previous: Practice[], approvedWithdrawals: readonly string[] = []) {
  const ids = new Map(next.map((p) => [p.id, p]));
  if (!next.length || next.length !== ids.size)
    throw Error("Empty import or duplicate practice IDs");
  const changed = previous.filter((p) => {
    const match = ids.get(p.id);
    return (
      !match ||
      location(p) !== location(match) ||
      (p.lat != null && match.lat == null)
    );
  });
  if (changed.length > previous.length * 0.1)
    throw Error(
      "More than 10% of previous locations changed or disappeared. Review the snapshot.",
    );
  const countriesSeen = new Set(next.map((p) => p.country));
  if (previous.some((p) => !countriesSeen.has(p.country)))
    throw Error("A country disappeared. Review the snapshot.");
  for (const c of categories) {
    const count = (all: Practice[]) =>
      all.filter((p) => p.categories.includes(c)).length;
    if (count(next) < count(previous) * 0.9)
      throw Error(
        "Significant loss of " + c + " listings. Review the snapshot.",
      );
  }
  const missing = missingAssignments(previous, next).filter(item => !approvedWithdrawals.includes(item));
  if (missing.length)
    throw Error(`Review ${missing.length} removed examiner or service assignments, starting with ${missing[0]}`);
}

function identifier(row: Row) {
  // Keep the source key short even for non-Latin names.
  const label = normal(row.name + " " + row.city)
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 75)
    .replace(/^-|-$/g, "");
  const key = [
    row.name,
    row.address,
    row.city,
    row.state,
    row.country,
    row.postcode,
  ]
    .map(normal)
    .join("|");
  let code = 2166136261;
  for (const c of key) code = Math.imul(code ^ c.codePointAt(0)!, 16777619);
  return (label || "clinic") + "-" + (code >>> 0).toString(36);
}
function sourcePractice(fields: Row): Practice {
  const row = Object.fromEntries(reviewedHeader.map((k) => [k, fields[k] || ""]));
  row.id = identifier(row);
  return fromRow(row);
}

function phoneDigits(p: Practice) {
  const digits = p.phone?.replace(/\D/g, "") || "";
  return p.country === "AU"
    ? digits.replace(/^(?:61|0)(?=\d{9}$)/, "")
    : digits;
}

function sameSite(p: Practice, other: Practice) {
  return (
    location(p) === location(other) && normal(p.name) === normal(other.name)
  );
}

export function reconcile(
  records: Practice[],
  previous: Practice[],
  conflict?: (id: string) => void,
) {
  const withheld = new Set<string>();
  const incoming = new Map<string, Practice>();
  const previousSites = new Map(
    previous.map((p) => [location(p) + "|" + normal(p.name), p]),
  );
  for (const p of records) {
    const match = previousSites.get(location(p) + "|" + normal(p.name));
    for (const e of p.examiners)
      e.displayName ||= match?.examiners.find(old => sameExaminer(e, old))?.displayName;
    const id = match?.id || p.id;
    const existing = incoming.get(id);
    if (existing) {
      if (!sameSite(existing, p)) throw Error("Review ID conflict for " + id);
      if (
        existing.phone &&
        p.phone &&
        phoneDigits(existing) !== phoneDigits(p)
      ) {
        if (!conflict) throw Error("Review conflicting records for " + id);
        conflict(id);
        withheld.add(id);
        existing.phone = undefined;
      }
      if (!withheld.has(id)) existing.phone ??= p.phone;
      existing.website ??= p.website;
      combine(existing, p);
    } else {
      incoming.set(id, {
        ...p,
        id,
        lat: match?.lat ?? null,
        lng: match?.lng ?? null,
        website: match?.website ?? p.website,
        booking: match?.booking,
      });
    }
  }
  // Credentialed optometrists are an external source and remain manually reviewed.
  for (const p of previous.filter((p) => p.categories.includes("CO"))) {
    const co: Practice = {
      ...p,
      categories: ["CO"],
      examiners: p.examiners
        .filter((e) => e.categories.includes("CO"))
        .map((e) => ({ name: e.name, categories: ["CO"] })),
    };
    const existing = incoming.get(p.id);
    if (existing) combine(existing, co);
    else incoming.set(p.id, co);
  }
  return [...incoming.values()];
}

const casaUrl =
  "https://www.casa.gov.au/search-centre/aviation-medical-contacts";
const services: Record<string, Category> = {
  DAME: "DAME",
  DAME2: "DAME2",
  DAO: "DAO",
  Cardiologist: "CARDIO",
  "DAMEs for Overseas Flight Crew Licensing Authorities": "FOREIGN",
  "Australian Operational Colour Vision Assessment (AOCVA)": "AOCVA",
  "CAD testing": "CAD",
  "Optec 900": "OPTEC",
  "Farnsworth Lantern testing": "FALANT",
  "Occupational physician": "OCCUPATIONAL",
  Psychiatrist: "PSYCHIATRY",
  Urologist: "UROLOGY",
  "Addiction medicine specialist": "ADDICTION",
};

function find(node: Html.Node, cls: string): Html.Element[] {
  if (
    "attrs" in node &&
    node.attrs.some(
      (a) => a.name === "class" && a.value.split(/\s+/).includes(cls),
    )
  )
    return [node];
  return "childNodes" in node
    ? node.childNodes.flatMap((n) => find(n, cls))
    : [];
}
function content(node: Html.Node): string {
  if ("value" in node) return node.value;
  return "childNodes" in node
    ? clean(node.childNodes.map(content).join(" "))
    : "";
}
const countryLabels = new Intl.DisplayNames(["en"], {
  type: "region",
  style: "short",
});
const isoCodes = new Map(
  [...countries].map((c) => [normal(countryLabels.of(c) || c), c]),
);

const longLabels = new Intl.DisplayNames(["en"], { type: "region" });
for (const code of countries)
  isoCodes.set(normal(longLabels.of(code) || code), code);
isoCodes.set("people s republic of china", "CN");
isoCodes.set("united states of america", "US");
isoCodes.set("auck", "NZ");
isoCodes.set("auckland", "NZ");

export function parseCasaPage(
  html: string,
  reject?: (row: number, error: string) => void,
  observe?: (row: number, text: string, id?: string) => void,
) {
  const doc = parseFragment(html);
  const cards = find(doc, "card-search-results-table");
  if (!cards.length)
    throw Error(
      "Missing CASA contacts. Check availability or use a reviewed CSV.",
    );
  const records: Practice[] = cards.flatMap((card, i) => {
    try {
      function values(key: string) {
        const box = find(card, "field--name-field-" + key)[0];
        if (!box) return [];
        const items = find(box, "field__item");
        return (items.length ? items : [box]).map(content);
      }
      const get = (key: string) => values(key)[0] || "";
      const title = find(card, "field--name-title")[0];
      if (!title) throw Error("Missing CASA contact title");
      const [examiner, casaId] = content(title).split(/\s+-\s+([A-Z]{1,3}\d+)\s+-/);
      const codes = values("tx-dame-types-services").map((service) => {
        if (!Object.hasOwn(services, service))
          throw Error("Review unknown CASA category: " + service);
        return services[service];
      });
      if (get("casa-approved-aviation-con") === "Yes") codes.push("CAAC");
      const state = get("tx-state-territory").replace(/^\.$/, "");
      const countryName = get("tx-country");
      const country = countryName
        ? isoCodes.get(normal(countryName)) || ""
        : states.includes(state.toUpperCase())
          ? "AU"
          : isoCodes.get(normal(state)) || "";
      let line1 = get("address-1"),
        line2 = get("address-2");
      // A street like "1 Centre Road" or "12 Carey Street" isn't a clinic.
      const street = /^\d+[a-z]?\s+.+\s+(road|street|rd|st|ave|avenue)\b/i;
      const facility = /clinic|practice|medical|centre|hospital|surgery|care\b|health|optometr/i;
      if (street.test(line1) && facility.test(line2) && !street.test(line2)) {
        [line1, line2] = [line2, line1];
      }
      const clinic = line2 && !street.test(line1) && facility.test(line1);
      const website = get("website");
      const postcode = get("postcode").replace(/^\.$/, "");
      const phone = get("phone")
        .split(/(?: or |[;,/])/i)[0]
        .trim();
      try {
        const practice = sourcePractice({
          name: clinic ? line1 : get("contact-name") || examiner,
          address: clinic
            ? line2
            : [line1, line2].filter(Boolean).join(", ") ||
              "Street address not listed",
          city:
            get("tx-suburb-town-city") ||
            (["HK", "SG", "MO"].includes(country) ? countryName : ""),
          state,
          country,
          postcode:
            country === "AU" && !/^\d{4}$/.test(postcode) ? "" : postcode,
          phone: validPhone(phone) ? phone : "",
          website:
            website && !/^https?:/i.test(website)
              ? "https://" + website
              : website,
          examiner: codes.every((c) => c === "OPTEC") ? "" : examiner,
          casaId: codes.every((c) => c === "OPTEC") ? "" : casaId || "",
          categories: codes.join("|"),
        });
        observe?.(i + 1, content(card), practice.id);
        return practice;
      } catch (err) {
        throw Error(
          "Review CASA contact " +
            (i + 1) +
            " (" +
            examiner +
            "): " +
            (err instanceof Error ? err.message : "invalid"),
        );
      }
    } catch (err) {
      if (!reject) throw err;
      observe?.(i + 1, content(card));
      reject(i + 1, err instanceof Error ? err.message : "Invalid contact");
      return [];
    }
  });
  const next = find(doc, "pager__item--next")[0];
  if (!next) return { records, next: null };
  const link = next.childNodes.find((n) => "tagName" in n && n.tagName === "a");
  const page =
    link &&
    "attrs" in link &&
    link.attrs.find((a) => a.name === "href")?.value.match(/^\?page=(\d+)$/);
  if (!page) throw Error("Unexpected CASA pagination");
  return { records, next: Number(page[1]) };
}

async function readPage(url: string) {
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error("Import returned HTTP " + response.status);
  const text = await response.text();
  if (text.length > 4_000_000 || text.includes("\ufffd"))
    throw Error("Review source size or encoding");
  return text;
}

export async function collectPages(
  previous: Practice[],
  read: (page: number) => Promise<string>,
  audit?: (page: number, row: number, error: string) => void,
  observe?: (page: number, row: number, text: string, id?: string) => void,
) {
  let total = 0,
    scanned = 0;
  const records: Practice[] = [];
  const seen = new Set<string>();
  for (let page = 0; page < 200; page++) {
    const body = await read(page);
    let rejected = 0;
    const parsed = parseCasaPage(
      body,
      audit
        ? (row, error) => {
            rejected++;
            audit(page, row, error);
          }
        : undefined,
      observe && ((row, text, id) => observe(page, row, text, id)),
    );
    const summary = /Showing ([0-9]+) - ([0-9]+) of ([0-9,]+) results/.exec(
      body,
    );
    if (!summary) throw Error("Missing result count");
    const expected = Number(summary[3].replaceAll(",", ""));
    if (!page) total = expected;
    if (
      expected !== total ||
      Number(summary[1]) !== scanned + 1 ||
      Number(summary[2]) !== scanned + parsed.records.length + rejected
    )
      throw Error("Unexpected CASA totals");
    scanned = Number(summary[2]);
    const key = parsed.records.map((r) => r.id).join("/");
    if (seen.has(key)) throw Error("Repeated CASA page");
    seen.add(key);
    records.push(...parsed.records);
    if (parsed.next === null) {
      if (scanned !== total) throw Error("Incomplete CASA directory");
      const next = reconcile(
        records,
        previous,
        audit
          ? (id) => audit(page, 0, "Phone conflict withheld for " + id)
          : undefined,
      );
      validateImport(next, previous);
      return next;
    }
    if (parsed.next !== page + 1) throw Error("CASA page missing");
  }
  throw Error("Unexpected directory length");
}

export async function fetchCasa(
  previous: Practice[],
  csvUrl?: string,
): Promise<Practice[]> {
  if (csvUrl) {
    if (!csvUrl.startsWith("https://"))
      throw Error("Use HTTPS for reviewed CSV");
    const next = parseCsv(await readPage(csvUrl));
    validateImport(next, previous);
    return next;
  }
  return collectPages(previous, (page) =>
    readPage(casaUrl + (page ? "?page=" + page : "")),
  );
}

export function reviewedCsv(practices: Practice[]) {
  const rows = [reviewedHeader.join(",")];
  for (const p of practices) {
    const emit = (e: Practice["examiners"][number] | null, codes: Category[]) => {
      const row: Record<string, unknown> = { ...p, examiner: e?.name, casaId: e?.casaId, displayName: e?.displayName, categories: codes.join("|") };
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
  return csv + "\n";
}
