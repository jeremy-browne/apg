import type { Practice } from "./types.ts";

export const states: Record<string, string> = {
  ACT: "Australian Capital Territory",
  NSW: "New South Wales",
  NT: "Northern Territory",
  QLD: "Queensland",
  SA: "South Australia",
  TAS: "Tasmania",
  VIC: "Victoria",
  WA: "Western Australia",
};
const countryName = new Intl.DisplayNames("en-AU", { type: "region" });
const normal = (value: string) => value.trim().normalize("NFC").toLowerCase();
const key = (value: string) =>
  normal(value)
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");

interface Region {
  slug: string;
  title: string;
  type: "state" | "city";
  practices: Practice[];
}
export const regionalPath = (slug: string) => "/find-a-dame/locations/" + encodeURIComponent(slug);

export function regions(practices: Practice[]): Region[] {
  const groups = new Map<string, Region>();
  function add(group: string, slug: string, title: string, type: Region["type"], practice: Practice) {
    if (!groups.has(group)) groups.set(group, { slug, title, type, practices: [] });
    groups.get(group)!.practices.push(practice);
  }
  for (const p of practices) {
    const state = p.country === "AU" ? states[p.state] : undefined;
    if (typeof state === "string") add(p.state, key(state), state, "state", p);
    if (!key(p.city)) continue;
    const slug = [p.city, p.state, p.country].filter(Boolean).map(key).join("-");
    const city = [p.city, p.state, state ? "" : countryName.of(p.country)].filter(Boolean).join(", ");
    add(JSON.stringify([p.country, p.state, normal(p.city)]), slug, city, "city", p);
  }
  // Avoid thin landing pages, ambiguous slugs, and a city identical to its parent state.
  const slugs = new Map<string, number>();
  for (const r of groups.values()) slugs.set(r.slug, (slugs.get(r.slug) ?? 0) + 1);
  return [...groups.values()]
    .filter((r) => {
      if (slugs.get(r.slug) !== 1 || r.practices.length < 5) return false;
      if (
        r.type === "city" &&
        r.practices[0].country === "AU" &&
        groups.get(r.practices[0].state)?.practices.length === r.practices.length
      )
        return false;
      const addresses = new Set(
        r.practices.map((p) => normal([p.address, p.city, p.state, p.postcode].join(" "))),
      );
      return addresses.size >= 5;
    })
    .sort((a, b) => a.title.localeCompare(b.title, "en-AU"));
}
