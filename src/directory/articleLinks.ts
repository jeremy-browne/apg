import type { PortableTextBlock } from "emdash";

const sections = new Map([
  ["how-to-become-a-pilot-in-australia", "get on top of medicals early"],
  [
    "casa-first-solo-flight-requirements",
    "what medical do you need to fly solo?",
  ],
  ["rpl-vs-rpc-in-australia", "medical requirements"],
  ["part-91-vfr-weather-equipment", "medical"],
]);

// Append at the end of the medical section, preserving lists and nested headings.
// An editor-provided finder link always takes precedence.
export function withFinderLink(
  slug: string,
  blocks: PortableTextBlock[],
): PortableTextBlock[] {
  const heading = sections.get(slug);
  if (
    !heading ||
    blocks.some(
      (block) =>
        block._type === "block" &&
        Array.isArray(block.markDefs) &&
        block.markDefs.some(
          (mark) =>
            typeof mark?.href === "string" &&
            /^(?:https?:\/\/(?:www\.)?aussiepilotguide\.com)?\/find-a-dame(?:[/?#]|$)/i.test(
              mark.href,
            ),
        ),
    )
  )
    return blocks;

  const index = blocks.findIndex(
    (block) =>
      block._type === "block" &&
      /^h[1-6]$/.test(String(block.style)) &&
      Array.isArray(block.children) &&
      block.children
        .map((span) => span?.text ?? "")
        .join("")
        .trim()
        .replace(/\s+/g, " ")
        .toLowerCase() === heading,
  );
  if (index === -1) return blocks;
  const level = String((blocks[index] as { style?: unknown }).style);
  const end = blocks.findIndex(
    (block, i) =>
      i > index &&
      block._type === "block" &&
      /^h[1-6]$/.test(String(block.style)) &&
      String(block.style) <= level,
  );
  const at = end === -1 ? blocks.length : end;
  const paragraph: PortableTextBlock = {
    _type: "block",
    _key: "apg-finder",
    style: "normal",
    markDefs: [{ _type: "link", _key: "finder", href: "/find-a-dame" }],
    children: [
      {
        _type: "span",
        _key: "intro",
        marks: [],
        text: "To plan an appointment, ",
      },
      {
        _type: "span",
        _key: "link",
        marks: ["finder"],
        text: "find an aviation medical examiner near you",
      },
      { _type: "span", _key: "end", marks: [], text: "." },
    ],
  };
  return [...blocks.slice(0, at), paragraph, ...blocks.slice(at)];
}
