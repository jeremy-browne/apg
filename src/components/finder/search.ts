import type { Category, Practice } from "../../directory/types.ts";

export type Point = [number, number]; // longitude, latitude
export type Area = [number, number, number, number]; // west, south, east, north
export type Location = [string, string, string, number, number];
export type Filters = {
  categories: Category[];
  country: string;
  state: string;
  text: string;
  origin?: Point;
  area?: Area;
  radius?: number;
  pricesOnly: boolean;
};

export function point(p: Practice): Point | undefined {
  if (p.lng != null && p.lat != null && Math.abs(p.lng) <= 180 && Math.abs(p.lat) <= 90) return [p.lng, p.lat];
}

export function distance([x, y]: Point, [lng, lat]: Point) {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((lat - y) * rad) / 2) ** 2 +
    Math.cos(y * rad) * Math.cos(lat * rad) * Math.sin(((lng - x) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, a)));
}

export function inside([lng, lat]: Point, [w, s, e, n]: Area) {
  const width = e < w ? e + 360 - w : e - w;
  return lat >= s && lat <= n && (((lng - w) % 360) + 360) % 360 <= width;
}

export function normalise(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

function wordsOf(text: string): string[] {
  return normalise(text).replace(/[.’']/g, "").match(/[\p{L}\p{N}]+/gu) ?? [];
}

const streetTypes = new Map([["road", "rd"], ["street", "st"], ["avenue", "ave"], ["highway", "hwy"]]);
function matchesText(practice: Practice, words: string[]) {
  const address = wordsOf(practice.address);
  const tokens = new Set([
    ...address,
    ...wordsOf([practice.name, practice.city, practice.state, practice.country, practice.postcode].join(" ")),
    ...practice.examiners.flatMap(e => wordsOf([e.name, e.displayName, e.casaId].join(" "))),
  ]);
  for (const [full, short] of streetTypes) {
    if (address.includes(full)) tokens.add(short);
    if (address.includes(short)) tokens.add(full);
  }
  // Short names such as Ng must not match the end of Dandenong.
  const unmatched = words.filter(word => !tokens.has(word) &&
    !(word.length > 2 && [...tokens].some(token => token.includes(word))));
  if (!unmatched.length) return true;
  if (unmatched.length !== 1) return false;
  // CASA often supplies only initials. Require the exact surname as well,
  // and never expand the source name or override a reviewed full name.
  const given = unmatched[0];
  return practice.examiners.some(e => {
    if (e.displayName) return false;
    const parts = wordsOf(e.name).filter(part => !["dr", "mr", "ms", "mrs", "prof"].includes(part));
    const surname = parts.at(-1);
    return parts.length >= 2 && surname && words.includes(surname) &&
      parts[0].length === 1 && given.length > 1 && given[0] === parts[0];
  });
}

export function findPractices(practices: Practice[], filters: Filters, rotation: number) {
  const words = wordsOf(filters.text);
  const results = practices.flatMap((practice) => {
    const location = point(practice);
    if (
      !practice.categories.some((c) => filters.categories.includes(c)) ||
      (filters.country && practice.country !== filters.country) ||
      (filters.state && practice.state !== filters.state) ||
      (filters.pricesOnly && !practice.prices?.length) ||
      (filters.area && (!location || !inside(location, filters.area)))
    )
      return [];
    if (words.length && !matchesText(practice, words)) return [];
    const km = location && filters.origin ? distance(location, filters.origin) : undefined;
    if (filters.origin && filters.radius && (km == null || km > filters.radius)) return [];
    return [{ practice, km, sponsored: false }];
  });
  results.sort(
    (a, b) => (a.km ?? Infinity) - (b.km ?? Infinity) || a.practice.name.localeCompare(b.practice.name, "en-AU"),
  );
  // Rotate the two paid slots. Everyone else retains their organic order.
  const eligible = results.filter((r) => r.practice.sponsored);
  const promoted =
    eligible.length > 2
      ? [eligible[rotation % eligible.length], eligible[(rotation + 1) % eligible.length]]
      : eligible;
  for (const row of promoted) row.sponsored = true;
  return [...promoted, ...results.filter((row) => !row.sponsored)];
}
