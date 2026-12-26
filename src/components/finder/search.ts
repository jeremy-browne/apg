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

export function findPractices(practices: Practice[], filters: Filters, rotation: number) {
  const words = normalise(filters.text)
    .split(/[,\s]+/)
    .filter(Boolean);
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
    if (words.length) {
      const haystack = normalise(
        [
          practice.name,
          practice.address,
          practice.city,
          practice.state,
          practice.country,
          practice.postcode,
          ...practice.examiners.map((e) => e.name),
        ].join(" "),
      );
      if (!words.every((word) => haystack.includes(word))) return [];
    }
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
