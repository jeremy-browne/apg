import { regions, regionalPath } from "../directory/regions";
import { published,demo,rawPractices } from "../directory/db";
import type { APIRoute } from "astro";
import { getCollection } from "astro:content";

export const GET: APIRoute = async ({ site }) => {
  const authors = await getCollection("authors");
  const paths = [
    "/", "/blog", "/about", "/contact", "/newsletter",
    ...(authors.length > 1 ? ["/authors"] : []),
    ...authors.map(a => "/authors/" + encodeURIComponent(a.id)),
    ...(await getCollection("legal")).map(doc => "/legal/" + encodeURIComponent(doc.id)),
  ];
  if (published() && !demo) {
    paths.push("/find-a-dame", "/find-a-dame/about", "/find-a-dame/advertise");
    const practices = await rawPractices();
    for (const region of regions(practices)) paths.push(regionalPath(region.slug));
    for (const practice of practices) paths.push("/find-a-dame/practice/" + encodeURIComponent(practice.id));
  }
  const urls = paths.map(path => `<url><loc>${new URL(path, site).href}</loc></url>`);
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>`, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
};
