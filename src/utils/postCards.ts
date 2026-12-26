import type { D1Database } from "@cloudflare/workers-types";
import { env } from "cloudflare:workers";
import { getEmDashCollection } from "emdash";
import type { ContentEntry, WithMeta } from "../types";
import { attachMeta } from "./meta";
import { isPersonal } from "./pageCache";

type Row = {
  id: string; slug: string | null; title: string; excerpt: string | null; featured: number | null; featured_image: string | null;
  created_at: string; updated_at: string; published_at: string | null; words: number;
};

// Everything a card or link needs about the published posts, newest first, without the articles.
// emdash can only load whole posts, and reading eight of them to draw a few cards used more CPU
// than the rest of the page. D1 counts the words instead, at the reading-time library's 200 a minute.
// Branch previews use emdash because their database copy has an older set of columns.
export async function postCards(request: Request): Promise<WithMeta<ContentEntry>[]> {
  if (import.meta.env.DEV || __DIRECTORY_PREVIEW__ || isPersonal(request)) {
    const { entries } = await getEmDashCollection("posts", { status: "published", orderBy: { published_at: "desc" } });
    return entries.map((post) => attachMeta(post));
  }
  const { results } = await (env.DB as D1Database)
    .prepare(
      `SELECT id, slug, title, excerpt, featured, featured_image, created_at, updated_at, published_at,
      (SELECT count(DISTINCT b.key) + coalesce(sum(length(c.value ->> 'text') - length(replace(c.value ->> 'text', ' ', ''))), 0)
        FROM json_each(content) b, json_each(b.value, '$.children') c WHERE b.value ->> '_type' = 'block') words
      FROM ec_posts WHERE status='published' AND deleted_at IS NULL ORDER BY published_at DESC, id DESC`,
    )
    .all<Row>();
  return results.map(({ words, ...row }) => ({
    id: row.slug ?? row.id,
    data: {
      id: row.id, slug: row.slug, status: "published", title: row.title, excerpt: row.excerpt ?? undefined,
      featured: row.featured ?? undefined,
      featured_image: row.featured_image ? JSON.parse(row.featured_image) : undefined,
      createdAt: new Date(row.created_at), updatedAt: new Date(row.updated_at),
      publishedAt: row.published_at ? new Date(row.published_at) : null,
    },
    meta: { readingTimeText: words ? `${Math.ceil(words / 200)} min read` : "" },
  })) as WithMeta<ContentEntry>[];
}
