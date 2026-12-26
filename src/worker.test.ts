import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stubs: Record<string, string> = {
  "cloudflare:workers": "export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }",
  "@astrojs/cloudflare/entrypoints/server": "export default { fetch: async request => new Response('fresh ' + request.url) }",
  "./directory/scheduled": "export const maintainDirectory = async () => {};",
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(stubs, specifier)) {
      return { url: "data:text/javascript," + encodeURIComponent(stubs[specifier]), shortCircuit: true };
    }
    return next(specifier === "./health" || specifier === "./utils/pageCache" ? specifier + ".ts" : specifier, context);
  },
});
Object.assign(globalThis, { __DIRECTORY_PREVIEW__: false });
const { default: worker } = await import("./worker.ts");

const origin = "https://aussiepilotguide.com";
async function visit(path: string, init?: RequestInit) {
  const seen: Request[] = [];
  const ctx = {
    waitUntil() {},
    exports: { Site: { fetch: async (request: Request) => (seen.push(request), new Response("saved")) } },
  };
  const response = await worker.fetch(new Request(new URL(path, origin), init), {}, ctx);
  return { body: await response.text(), url: seen[0]?.url };
}

test("public pages share one saved copy whatever the query string", async () => {
  assert.deepEqual(await visit("/find-a-dame/practice/x?contribute=report"), { body: "saved", url: origin + "/find-a-dame/practice/x" });
  assert.deepEqual(await visit("/?utm_source=x"), { body: "saved", url: origin + "/" });
  // Pages that read the query string keep it.
  assert.equal((await visit("/newsletter?confirmed=1")).url, origin + "/newsletter?confirmed=1");
  assert.equal((await visit("/api/search?q=ppl")).url, origin + "/api/search?q=ppl");
});

test("signed-in readers, drafts and www never receive a saved page", async () => {
  for (const [path, headers] of [
    ["/", { Cookie: "a=1; astro-session=abc" }],
    ["/blog/x", { Cookie: "emdash-edit-mode=true" }],
    ["/find-a-dame", { Authorization: "Bearer x" }],
    ["/blog/x?_preview=token", {}],
    ["https://www.aussiepilotguide.com/", {}],
  ] as const) assert.match((await visit(path, { headers })).body, /^fresh /, path);
});

test("changes run in the entrypoint that owns the saved pages, so they can clear them", async () => {
  const headers = { Cookie: "astro-session=abc" };
  for (const path of ["/directory-admin", "/_emdash/api/content/posts/1/publish", "/api/directory-confirm"])
    assert.equal((await visit(path, { method: "POST", headers })).body, "saved", path);
});
