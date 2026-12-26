import { WorkerEntrypoint } from "cloudflare:workers";
import { maintainDirectory } from "./directory/scheduled";
import handler from "@astrojs/cloudflare/entrypoints/server";
import { runHealthChecks, sendHealthAlert, type Fetcher } from "./health";
import { cacheRule, isPersonal } from "./utils/pageCache";

type Env = Record<string, unknown>;
type Ctx = {
  waitUntil(promise: Promise<unknown>): void;
  exports?: { Site?: { fetch(request: Request): Promise<Response> } };
};

// Renders with the Astro app. Always called through one of the two entrypoints below.
function render(request: Request, env: Env, ctx: Ctx): Promise<Response> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- adapter handler types are wider than ours
  return (handler as any).fetch(request, env, ctx);
}

// The site itself. Workers Cache sits in front of this entrypoint, so a saved page
// is returned without running any of it. A purge only reaches pages saved by the
// entrypoint that calls it, so every request that changes content must come here.
export class Site extends WorkerEntrypoint {
  fetch(request: Request) {
    return render(request, this.env, this.ctx);
  }
}

function route(request: Request, env: Env, ctx: Ctx): Promise<Response> {
  const site = ctx.exports?.Site;
  const url = new URL(request.url);
  const rule = ["GET", "HEAD"].includes(request.method) && cacheRule(url.pathname);
  // Saved copies are found by path alone, so www (a redirect) and signed-in readers skip them.
  if (!site || __DIRECTORY_PREVIEW__ || (rule && (url.hostname.startsWith("www.") || isPersonal(request)))) {
    return render(request, env, ctx);
  }
  if (rule && url.search) {
    // These pages ignore the query string on the server. Dropping it keeps one copy per page.
    url.search = "";
    request = new Request(url, request);
  }
  return site.fetch(request);
}

// Each health check is its own invocation, so together they stay inside the free CPU limit.
const checkFetcher = (env: Env, ctx: Ctx): Fetcher => (request) => route(request, env, ctx);

export default {
  ...handler,

  async fetch(request: Request, env: Env, ctx: Ctx) {
    if (__DIRECTORY_PREVIEW__) {
      // Public branch demos have no editor, setup flow or writable CMS API.
      const url = new URL(request.url);
      if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405 });
      if (url.pathname.startsWith("/_emdash/api/media/file/")) {
        return Response.redirect("https://aussiepilotguide.com" + url.pathname + url.search, 302);
      }
      if (url.pathname.startsWith("/_emdash")) return new Response(null, { status: 404 });
    }
    if (new URL(request.url).pathname === "/api/health") {
      const results = await runHealthChecks(checkFetcher(env, ctx), __DIRECTORY_PREVIEW__ || env.DIRECTORY_PUBLIC === "1", __DIRECTORY_PREVIEW__);
      const ok = results.every((r) => r.ok);
      return Response.json(
        { ok, checkedAt: new Date().toISOString(), results, ...(__DIRECTORY_PREVIEW__ && { scope: "read-only preview" }) },
        { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    return route(request, env, ctx);
  },

  // Daily Cron Trigger (see "triggers" in wrangler.jsonc): email on failure.
  async scheduled(_controller: unknown, env: Env, ctx: Ctx) {
    ctx.waitUntil(maintainDirectory(env, new Date()));
    const results = await runHealthChecks(checkFetcher(env, ctx), env.DIRECTORY_PUBLIC === "1");
    const failed = results.filter((r) => !r.ok);
    console.log("[health]", failed.length ? `${failed.length} failing` : "all ok", JSON.stringify(results));
    const apiKey = env.RESEND_API_KEY;
    if (failed.length && typeof apiKey === "string") await sendHealthAlert(apiKey, results);
  },
};
