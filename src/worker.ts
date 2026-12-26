import { maintainDirectory } from "./directory/scheduled";
import handler from "@astrojs/cloudflare/entrypoints/server";
import { runHealthChecks, sendHealthAlert, type Fetcher } from "./health";

type Env = Record<string, unknown>;
type Ctx = { waitUntil(promise: Promise<unknown>): void; passThroughOnException?(): void };

// Calls the Astro app in-process, so health checks never leave the Worker.
function appFetcher(env: Env, ctx: Ctx): Fetcher {
  const appCtx = {
    waitUntil: (p: Promise<unknown>) => ctx.waitUntil(p),
    passThroughOnException: () => {},
    props: {},
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- adapter handler types are wider than ours
  return (request) => (handler as any).fetch(request, env, appCtx);
}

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
      const results = await runHealthChecks(appFetcher(env, ctx), __DIRECTORY_PREVIEW__ || env.DIRECTORY_PUBLIC === "1", __DIRECTORY_PREVIEW__);
      const ok = results.every((r) => r.ok);
      return Response.json(
        { ok, checkedAt: new Date().toISOString(), results, ...(__DIRECTORY_PREVIEW__ && { scope: "read-only preview" }) },
        { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (handler as any).fetch(request, env, ctx);
  },

  // Daily Cron Trigger (see "triggers" in wrangler.jsonc): email on failure.
  async scheduled(_controller: unknown, env: Env, ctx: Ctx) {
    ctx.waitUntil(maintainDirectory(env, new Date()));
    const results = await runHealthChecks(appFetcher(env, ctx), env.DIRECTORY_PUBLIC === "1");
    const failed = results.filter((r) => !r.ok);
    console.log("[health]", failed.length ? `${failed.length} failing` : "all ok", JSON.stringify(results));
    const apiKey = env.RESEND_API_KEY;
    if (failed.length && typeof apiKey === "string") await sendHealthAlert(apiKey, results);
  },
};
