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

async function policy(path: string, status = 200) {
  const url = new URL(path, "https://aussiepilotguide.com");
  const context = { url, site: url } as unknown as Parameters<typeof onRequest>[0];
  const response = await onRequest(context, async () => new Response("", { status }));
  return (response as Response).headers.get("Referrer-Policy");
}

test("only the directory admin page lets its own forms send their origin", async () => {
  assert.equal(await policy("/directory-admin"), "same-origin");
  assert.equal(await policy("/directory-admin/"), "same-origin");
  assert.equal(await policy("/directory-admin", 403), "same-origin");
  for (const path of ["/", "/find-a-dame", "/contact", "/api/directory-confirm", "/directory-administrator"])
    assert.equal(await policy(path), "no-referrer", path);
  assert.equal(await policy("/_emdash/admin"), null);
});
