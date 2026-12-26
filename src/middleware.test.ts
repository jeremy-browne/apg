import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// Stand-ins for the two imports that only exist inside Astro.
const stubs: Record<string, string> = {
  "astro:middleware": "export const defineMiddleware = fn => fn;",
  "./directory/db": "export const demo = false; export const published = () => true;",
};
registerHooks({
  resolve: (specifier, context, next) => Object.hasOwn(stubs, specifier)
    ? { url: "data:text/javascript," + encodeURIComponent(stubs[specifier]), shortCircuit: true }
    : next(specifier, context),
});
Object.assign(globalThis, { __DIRECTORY_PREVIEW__: false });
const { onRequest } = await import("./middleware.ts");

async function visit(path: string, status = 200, init?: RequestInit) {
  const url = new URL(path, "https://aussiepilotguide.com");
  const saved: unknown[] = [];
  const context = { url, site: url, request: new Request(url, init), cache: { set: (rule: unknown) => saved.push(rule) } };
  const response = await onRequest(context as unknown as Parameters<typeof onRequest>[0], async () => new Response("", { status }));
  return { headers: (response as Response).headers, saved: saved.length === 1 };
}
const policy = async (path: string, status?: number) => (await visit(path, status)).headers.get("Referrer-Policy");

test("only the directory admin page lets its own forms send their origin", async () => {
  assert.equal(await policy("/directory-admin"), "same-origin");
  assert.equal(await policy("/directory-admin/"), "same-origin");
  assert.equal(await policy("/directory-admin", 403), "same-origin");
  for (const path of ["/", "/find-a-dame", "/contact", "/api/directory-confirm", "/directory-administrator"])
    assert.equal(await policy(path), "no-referrer", path);
  assert.equal(await policy("/_emdash/admin"), null);
});

test("only successful, anonymous page views are saved", async () => {
  for (const path of ["/", "/blog/x", "/find-a-dame", "/api/examiners"]) assert.equal((await visit(path)).saved, true, path);
  for (const status of [302, 404, 500]) assert.equal((await visit("/find-a-dame/practice/x", status)).saved, false);
  assert.equal((await visit("/", 200, { headers: { Cookie: "astro-session=abc" } })).saved, false);
  assert.equal((await visit("/", 200, { headers: { Cookie: "emdash-edit-mode=true" } })).saved, false);
  assert.equal((await visit("/blog/x?_preview=token")).saved, false);
  assert.equal((await visit("/blog", 200, { method: "POST" })).saved, false);
  for (const path of ["/directory-admin", "/_emdash/admin", "/contact"]) assert.equal((await visit(path)).saved, false, path);
});
