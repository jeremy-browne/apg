import type { Map as MapView } from "maplibre-gl";

export function mapStyle() {
  const dark = document.documentElement.classList.contains("dark");
  return "https://tiles.openfreemap.org/styles/" + (dark ? "dark" : "positron");
}

export function syncMapTheme(map: MapView) {
  let current = mapStyle();
  const observer = new MutationObserver(() => {
    const next = mapStyle();
    if (current === next) return;
    current = next;
    // A full style swap always emits style.load, including on rapid toggles.
    map.setStyle(next, { diff: false });
  });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  map.once("remove", () => observer.disconnect());
}
