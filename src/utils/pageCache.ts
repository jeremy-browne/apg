// Which public pages Cloudflare may keep and hand out without rendering them again.
// Used by the Worker (which copy to look for) and the middleware (whether to keep one).
type Rule = { maxAge: number; swr: number; tags: string[] };
const HOUR = 3600;

// Publishing clears these by tag, so the times only limit how long a change made
// outside the admin can go unnoticed (a byline edit, or a sponsorship reaching its end date).
export function cacheRule(pathname: string): Rule | undefined {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (/^\/(find-a-dame(\/.*)?|api\/examiners|pages\.xml)$/.test(path))
    return { maxAge: 6 * HOUR, swr: 24 * HOUR, tags: ["directory"] };
  // emdash clears "posts" whenever a post changes, and the taxonomy tags for term edits.
  if (/^\/(blog(\/[^/]+)?|authors(\/[^/]+)?|rss\.xml|llms(-full)?\.txt)?$/.test(path))
    return { maxAge: HOUR, swr: 24 * HOUR, tags: ["posts", "emdash:taxonomy:category", "emdash:taxonomy:tag"] };
  if (/^\/(about|legal\/[^/]+)$/.test(path)) return { maxAge: 24 * HOUR, swr: 24 * HOUR, tags: [] };
}

// Anyone signed in, editing or previewing a draft always gets a fresh page that is never kept.
export function isPersonal(request: Request) {
  return (
    request.headers.has("Authorization") ||
    /(^|;)\s*(astro-session|emdash-edit-mode)=/.test(request.headers.get("Cookie") ?? "") ||
    new URL(request.url).searchParams.has("_preview")
  );
}
