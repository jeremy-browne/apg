import { demo, published } from "./directory/db";
import { defineMiddleware } from "astro:middleware";
import { cacheRule, isPersonal } from "./utils/pageCache.ts";

// Ported from the old Netlify public/_headers. On Cloudflare Workers, _headers
// only applies to static assets served by the ASSETS binding, not to SSR HTML —
// so set the security headers here for rendered pages too.
const PERMISSIONS_POLICY =
  "accelerometer=(), autoplay=(), camera=(), cross-origin-isolated=(), display-capture=(), encrypted-media=(self), fullscreen=(self), geolocation=(), gyroscope=(), keyboard-map=(), magnetometer=(), microphone=(), midi=(), payment=(), picture-in-picture=(), publickey-credentials-get=(), screen-wake-lock=(), sync-xhr=(), usb=(), web-share=(self), xr-spatial-tracking=()";

const SECURITY_HEADERS: Record<string, string> = {
  "X-Robots-Tag": "index, follow",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "X-XSS-Protection": "0",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": PERMISSIONS_POLICY,
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains; preload",
  "Content-Security-Policy": "form-action 'self';",
};

const APEX = "aussiepilotguide.com";

export const onRequest = defineMiddleware(async (context, next) => {
  // Canonical host: redirect www -> apex, preserving path + query.
  if (context.url.hostname === `www.${APEX}`) {
    const target = new URL(context.url);
    target.hostname = APEX;
    return context.redirect(target.toString(), 301);
  }

  const path = context.url.pathname;
  if (path === "/sitemap-index.xml" || path === "/sitemap-0.xml") {
    return context.redirect("/sitemap.xml", 301);
  }

  const finder = path === "/find-a-dame" || path.startsWith("/find-a-dame/");
  if (finder && !published()) return new Response("Directory not published.", { status: 404 });
  let response = await next();
  // Keep EmDash's dynamic post sitemaps, pagination and crawler preferences.
  if (response.ok && (path === "/sitemap.xml" || path === "/robots.txt")) {
    const body = await response.text();
    const pages = new URL("/pages.xml", context.site).href;
    const content = path === "/sitemap.xml"
      ? body.replace("</sitemapindex>", `  <sitemap><loc>${pages}</loc></sitemap>\n</sitemapindex>`)
      : body.replace("# Disallow admin and API routes", "Allow: /_emdash/api/media/file/");
    const headers = new Headers(response.headers);
    headers.delete("Content-Length");
    headers.delete("ETag");
    response = new Response(content, { headers, status: response.status });
  }

  // Apply security headers to public responses only. The emdash admin/API
  // (/_emdash/*) manages its own framing/CSP and uses WebAuthn — applying
  // X-Frame-Options: DENY or `publickey-credentials-get=()` there would break
  // the admin's preview iframes and passkey login.
  if (!context.url.pathname.startsWith("/_emdash")) {
    for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
      if (!response.headers.has(key)) response.headers.set(key, value);
    }
  }
  if (path === "/search" || path === "/search/" || (path.startsWith("/blog/") && path.endsWith(".md"))) {
    response.headers.set("X-Robots-Tag", "noindex, follow");
  }
  if (path === "/find-a-dame" || path === "/find-a-dame/") {
    response.headers.set("Permissions-Policy", PERMISSIONS_POLICY.replace("geolocation=()", "geolocation=(self)"));
  }
  // no-referrer makes browsers post forms with "Origin: null", which fails the
  // admin page's own origin check. Cross-site requests still get no referrer.
  if (path === "/directory-admin" || path === "/directory-admin/") {
    response.headers.set("Referrer-Policy", "same-origin");
  }
  if (__DIRECTORY_PREVIEW__ || (demo && finder) || path.startsWith("/directory-admin") || path.startsWith("/api/directory-")) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    response.headers.set("Cache-Control", "private, no-store");
  }
  const rule = cacheRule(path);
  if (rule && response.status === 200 && context.request.method === "GET" && !isPersonal(context.request) && !__DIRECTORY_PREVIEW__) {
    context.cache.set(rule);
  }
  return response;
});
