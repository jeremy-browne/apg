import { labels, type Practice } from "../../directory/types.ts";
import { point } from "./search.ts";

const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&#34;", "'": "&#39;" };
const text = (value: unknown) => String(value).replace(/[&<>"']/g, (c) => entities[c]);
// The page defines both symbols once, before the list.
const icon = (name: string) =>
  `<svg width="1em" height="1em" viewBox="0 0 24 24" data-icon="${name}"><use href="#ai:${name}"></use></svg>`;
const arrow = icon("lucide:arrow-right");
const pin = icon("lucide:map-pin");

export const profile = (id: string) => "/find-a-dame/practice/" + encodeURIComponent(id);

// One finder result as plain HTML. The page has about 800, and building them as
// Astro markup used most of the CPU time Cloudflare allows on the free plan.
export function listing(p: Practice, country: string) {
  const id = text(p.id);
  const link = `<a href="${text(profile(p.id))}" data-directory-event="profile" data-practice="${id}">`;
  const types = p.categories.filter((t) => t !== "OPTEC").join(" · ");
  const examiners = p.examiners.map((e) => e.displayName || e.name).filter((name) => name !== p.name).join(", ");
  const price = p.prices?.[0];
  const amount = price && new Intl.NumberFormat("en-AU", { style: "currency", currency: price.currency, currencyDisplay: "code" }).format(price.amount);
  return `<article data-practice="${id}" data-directory-event="impression"><div class="result-meta"><strong class="paid" hidden>Sponsored</strong>` +
    (types && `<span>${text(types)}</span>`) +
    (p.categories.includes("OPTEC") ? `<span class="testing-label">${text(labels.OPTEC)}${p.categories.length === 1 ? " only" : ""}</span>` : "") +
    `<span class="km"></span></div><h3>${link}${text(p.name)}</a></h3>` +
    (p.examiners.length ? `<p>${text(examiners)}</p>` : "") +
    `<p>${text([p.address, p.city, p.state, p.postcode, country].filter(Boolean).join(", "))}</p>` +
    (p.reviewCount && p.rating ? `<p>Service rating ${p.rating.toFixed(1)}/5 (${p.reviewCount} ${p.reviewCount === 1 ? "review" : "reviews"})</p>` : "") +
    (price ? `<p>${text(price.service)} · ${text(amount)} · ${price.source === "practice" ? "Practice confirmed" : "Community reported"} ${text(price.date)}</p>` : "") +
    `<div class="result-links">${link}View practice ${arrow}</a>` +
    (point(p) ? `<button type="button" hidden class="plain locate">${pin}Show on map</button>` : "<span>List only</span>") +
    `</div></article>`;
}
