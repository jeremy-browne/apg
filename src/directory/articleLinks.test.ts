import { test } from "node:test";
import assert from "node:assert/strict";
import { markdownToPortableText as parse } from "emdash/client";
import { withFinderLink } from "./articleLinks.ts";

const markdownToPortableText = (text: string) => parse(text).map((block, i) => ({...block,_key:block._key ?? String(i)}));

test("finder links follow medical sections without editing the CMS blocks or duplicating links", () => {
  for (const [slug, section] of [
    ["how-to-become-a-pilot-in-australia", "Get on top of medicals early"],
    [
      "casa-first-solo-flight-requirements",
      "What medical do you need to fly solo?",
    ],
    ["rpl-vs-rpc-in-australia", "Medical requirements"],
    ["part-91-vfr-weather-equipment", "Medical"],
  ]) {
    const input = markdownToPortableText(
      "## " + section + "\n\nText\n\n### Details\n\nText\n\n## Next",
    );
    const linked = withFinderLink(slug, input);
    assert.equal(linked.length, input.length + 1);
    assert.equal(linked.at(-1), input.at(-1));
    assert.equal(linked.at(-2)?._key, "apg-finder");
    assert.equal(withFinderLink(slug, linked), linked);
    assert.equal(withFinderLink("another-article", input), input);
    const manual = markdownToPortableText(
      "## " + section + "\n\n[Find a DAME](/find-a-dame?category=DAO)",
    );
    assert.equal(withFinderLink(slug, manual), manual);
  }
});
