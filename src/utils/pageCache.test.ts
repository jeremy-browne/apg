import test from "node:test";
import assert from "node:assert/strict";
import { cacheRule } from "./pageCache.ts";

test("only public pages can be saved, each with the tag its publisher clears", () => {
  for (const path of ["/find-a-dame", "/find-a-dame/", "/find-a-dame/practice/x", "/find-a-dame/locations/victoria", "/api/examiners", "/pages.xml"])
    assert.deepEqual(cacheRule(path)?.tags, ["directory"], path);
  for (const path of ["/", "/blog", "/blog/", "/blog/x", "/blog/x.md", "/authors/x", "/rss.xml", "/llms.txt", "/llms-full.txt"])
    assert.ok(cacheRule(path)?.tags.includes("posts"), path);
  for (const path of ["/about", "/legal/privacy-policy"]) assert.ok(cacheRule(path), path);
  for (const path of ["/_emdash/admin", "/_emdash/api/content/posts", "/directory-admin", "/contact", "/newsletter", "/search",
    "/api/search", "/api/reviews", "/api/directory-event", "/api/directory-confirm", "/api/newsletter/confirm", "/api/health",
    "/robots.txt", "/find-a-dame-admin", "/_actions/contact"]) assert.equal(cacheRule(path), undefined, path);
});
