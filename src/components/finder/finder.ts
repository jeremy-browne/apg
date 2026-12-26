import { regions, states } from "../../directory/regions";
import type { Practice, Category } from "../../directory/types";
import { findPractices, normalise, point, type Location, type Point, type Area } from "./search";
import { mapStyle, syncMapTheme } from "./mapTheme";
import type { Map as MapView, GeoJSONSource } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const form = get<HTMLFormElement>("finder-filters");
const records: Practice[] = JSON.parse(get("finder-data").textContent!);
const matches = get("matches");
const cards = Array.from(matches.querySelectorAll("article"));
const byId = new Map(cards.map((card) => [card.dataset.practice!, card]));
const search = get<HTMLInputElement>("place");
const country = get<HTMLSelectElement>("country");
const region = get<HTMLSelectElement>("region");
const radius = get<HTMLSelectElement>("radius");
const fees = get<HTMLInputElement>("fees");
const near = get<HTMLButtonElement>("near");
const note = get("origin-note");
const types = Array.from(form.querySelectorAll<HTMLInputElement>('[name="type"]'));
const panel = get("selected");
const rotation = Math.floor(Math.random() * 1e6);
const mobile = window.matchMedia("(max-width: 850px)");
let origin: Point | undefined, area: Area | undefined, map: MapView | undefined;
let lookup: Location[] = [];
let town = "",
  requestId = 0;
let results: ReturnType<typeof findPractices> = [];
const pane = document.querySelector<HTMLElement>(".directory-pane")!;
const mapFrame = document.querySelector<HTMLElement>(".map-frame")!;
// A location search from list view must wait until the map has a real size.
let pendingFit = true;

function resizeMap() {
  map?.resize();
  if (pendingFit) fit();
}

function view(showMap: boolean, remember = true) {
  pane.classList.toggle("show-map", showMap);
  get("list-view").setAttribute("aria-pressed", String(!showMap));
  get("map-view").setAttribute("aria-pressed", String(showMap));
  if (remember) {
    const url = new URL(location.href);
    url.searchParams.set("view", showMap ? "map" : "list");
    history.replaceState(history.state, "", url);
  }
  if (showMap && map) resizeMap();
}
function fit(allResults = false) {
  if (!map || !map.getContainer().offsetWidth) {
    pendingFit = true;
    return;
  }
  pendingFit = false;
  // Focus a nearby search on the closest sites, even when distant sponsors exist.
  const visible = origin && !allResults
    ? results
        .filter((r) => r.km != null)
        .sort((a, b) => a.km! - b.km!)
        .slice(0, 5)
    : results;
  const pts = visible.map((r) => point(r.practice)).filter((p) => !!p);
  if (origin && !allResults) pts.push(origin);
  if (!pts.length || (!allResults && !locality && !origin && !town && !search.value && !country.value && !region.value)) {
    map.fitBounds([111, -45, 155, -9], { padding: 25, duration: 0 });
  } else {
    const xs = pts.map((p) => p[0]),
      ys = pts.map((p) => p[1]);
    map.fitBounds([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], {
      padding: 45,
      maxZoom: 13,
      duration: 0,
    });
  }
  get("area").hidden = true;
}
// Filtering changes the pins, never the camera.
function updateMap() {
  const source = map?.getSource<GeoJSONSource>("practices");
  if (!source) return;
  source.setData({
    type: "FeatureCollection",
    features: results.flatMap(({ practice: p, sponsored }) => {
      const coords = point(p);
      return coords
        ? [
            {
              type: "Feature" as const,
              geometry: { type: "Point" as const, coordinates: coords },
              properties: { id: p.id, sponsored },
            },
          ]
        : [];
    }),
  });
  get("fit-results").hidden = !!area || !results.some(row => point(row.practice));
}
function selectCard(id: string, focusNext = false) {
  const card = byId.get(id);
  if (!card || card.hidden) return;
  pane.querySelector("article.selected")?.classList.remove("selected");
  card.classList.add("selected");
  matches.scrollTop = card.offsetTop;
  const copy = card.cloneNode(true) as HTMLElement;
  copy.removeAttribute("data-directory-event");
  copy.querySelector("button")?.remove();
  const close = document.createElement("button");
  close.className = "plain";
  close.textContent = "Close";
  close.onclick = clearCard;
  panel.replaceChildren(close, copy);
  panel.hidden = false;
  panel.scrollTop = 0;
  // At street level MapLibre splits clusters, but identical points still overlap.
  const site = results.find(({ practice }) => practice.id === id)?.practice;
  if (!site || !point(site)) return;
  const shared = results.filter(({ practice }) =>
    practice.lat === site.lat && practice.lng === site.lng
  );
  if (shared.length > 1) {
    const index = shared.findIndex(({ practice }) => practice.id === id);
    const next = document.createElement("button");
    next.type = "button";
    next.className = "plain next-at-pin";
    next.textContent = `Next listing at this pin (${index + 1} of ${shared.length})`;
    next.onclick = () => selectCard(shared[(index + 1) % shared.length].practice.id, true);
    panel.insertBefore(next, copy);
    if (focusNext) next.focus({ preventScroll: true });
  }
}
function clearCard() {
  panel.hidden = true;
  pane.querySelector("article.selected")?.classList.remove("selected");
}
function updateRegions() {
  const scope = country.value || "AU";
  const options = records
    .filter((p) => scope === p.country)
    .map((p) => p.state)
    .filter(Boolean);
  const domestic = scope === "AU";
  region.setAttribute("aria-label", domestic ? "Browse by state or territory" : "Browse by region");
  region.replaceChildren(
    new Option(domestic ? "Browse by state" : "All regions", ""),
    ...[...new Set(options)].sort().map(v => new Option(domestic ? states[v] || v : v, v)),
  );
  region.hidden = !options.length;
}
function render() {
  clearCard();
  const categories = types.filter((c) => c.checked).map((c) => c.value as Category);
  const filters = {
    categories,
    country: country.value || (region.value ? "AU" : ""),
    state: region.value,
    text: town || opening || locality ? "" : search.value,
    radius: Number(radius.value),
    origin,
    area,
    pricesOnly: fees.checked,
  };
  results = findPractices(opening ? [opening] : (locality?.practices ?? records), filters, rotation);
  const params = new URLSearchParams();
  const selectedView = new URLSearchParams(location.search).get("view");
  if (selectedView === "list" || selectedView === "map") params.set("view", selectedView);
  if (opening) params.set("practice", opening.id);
  if (locality) params.set("location", locality.slug);
  const allTypes = categories.length === types.length;
  if (!opening && categories.join() !== "DAME,DAME2") params.set("types", allTypes ? "all" : categories.join());
  if (country.value) params.set("country", country.value);
  if (region.value) params.set("state", region.value);
  if (fees.checked) params.set("fees", "1");
  if (town) params.set("place", town);
  if (town && radius.value) params.set("km", radius.value);
  // Keep precise device position and free-text searches out of URLs and analytics.
  const url = location.pathname + (params.size ? "?" + params : "");
  if (location.pathname + location.search !== url) history.replaceState(history.state, "", url);
  const extra =
    (allTypes ? 0 : types.filter(t => t.checked && t.closest("#extras")).length) +
    [country.value, fees.checked].filter(Boolean).length;
  get("toggle-types").textContent = allTypes ? "Clear all types" : "Select all types";
  get("view-all").hidden = !records.length || (allTypes && results.length === records.length);
  get("filters-button").querySelector("span")!.textContent = extra
    ? "More filters (" + extra + ")"
    : "More filters";
  get("clear-area").hidden = !area;
  radius.disabled = !origin;
  get("match-count").textContent = results.length + (results.length === 1 ? " practice" : " practices");
  get("order-note").textContent = opening
    ? "Reset to see all practices"
    : [origin ? "Straight-line distance" : "Alphabetical", area ? "Map area only" : ""]
        .filter(Boolean)
        .join(" · ");
  get("empty").hidden = results.length > 0;
  get("empty").textContent = !records.length
    ? "No listings are available here yet. Use the CASA directory below."
    : !categories.length
      ? "Select at least one examiner or testing category."
      : "No matches. Try another location, widen the distance or reset your filters.";
  cards.forEach((c) => (c.hidden = true));
  const fragment = document.createDocumentFragment();
  for (const row of results) {
    const card = byId.get(row.practice.id)!;
    card.hidden = false;
    card.querySelector<HTMLElement>(".km")!.textContent = row.km == null ? "" : row.km.toFixed(1) + " km";
    card.querySelector<HTMLElement>(".paid")!.hidden = !row.sponsored;
    fragment.append(card);
  }
  matches.append(fragment);
  matches.scrollTop = 0;
  updateMap();
}
function startOrigin(coords: Point, name: string, km = "") {
  area = undefined;
  origin = coords;
  town = name;
  search.value = town;
  radius.value = km;
  near.disabled = false;
  note.textContent = (name ? "Sorted from " + name : "Sorted from your device") + " · Straight-line distances";
  get("places").hidden = true;
  render();
  fit();
}
function stopOrigin() {
  locality = undefined;
  requestId++;
  near.disabled = false;
  origin = undefined;
  town = note.textContent = radius.value = "";
}
const label = (row: Location) => row.slice(0, 3).join(" ");
function options() {
  const container = get("places");
  const value = normalise(search.value);
  const suggestions =
    !town && value.length >= 2
      ? lookup.filter((l) => normalise(l[0]).startsWith(value) || String(l[2]).startsWith(value)).slice(0, 6)
      : [];
  container.hidden = !suggestions.length;
  container.replaceChildren(
    ...suggestions.map((l) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Near " + label(l);
      button.onclick = () => {
        startOrigin([l[4], l[3]], label(l));
        search.focus();
      };
      return button;
    }),
  );
}
const params = new URLSearchParams(location.search);
let opening = records.find((p) => p.id === params.get("practice"));
let locality =
  !opening && params.has("location") ? regions(records).find((r) => r.slug === params.get("location")) : undefined;
if (locality) {
  search.value = locality.title;
  params.delete("place");
}
if (opening) {
  params.delete("place");
  params.delete("country");
  params.delete("state");
  params.delete("fees");
  params.set("types", opening.categories.join());
  search.value = opening.name;
}
form.addEventListener(
  "input",
  (e) => {
    if (opening && e.target !== search) search.value = "";
    opening = undefined;
  },
  true,
);
near.addEventListener("click", () => {
  opening = undefined;
});
const requestedTypes = params.get("types")?.split(",");
// Old links may refer to a category absent from the current import.
if (requestedTypes && (requestedTypes[0] === "" || requestedTypes.includes("all") || types.some(c => requestedTypes.includes(c.value)))) {
  types.forEach(c => (c.checked = requestedTypes.includes("all") || requestedTypes.includes(c.value)));
}
country.value = params.get("country") ?? "";
updateRegions();
region.value = params.get("state") ?? "";
fees.checked = params.get("fees") === "1";
form.hidden = false;
view(params.get("view") === "map" || (!mobile.matches && params.get("view") !== "list"), false);
fetch("/locations.json")
  .then((r) => r.json())
  .then((data: Location[]) => {
    lookup = data;
    const selected = params.get("place") && lookup.find((l) => label(l) === params.get("place"));
    if (selected && !search.value && !origin && !requestId)
      startOrigin([selected[4], selected[3]], label(selected), params.get("km") ?? "");
    if (document.activeElement === search) options();
  })
  .catch(() => {
    /* Text filtering remains available without the locality index. */
  });
near.onclick = () => {
  stopOrigin();
  search.value = "";
  const current = requestId;
  near.disabled = true;
  note.textContent = "Finding your position…";
  const fail = () => {
    if (requestId !== current) return;
    near.disabled = false;
    note.textContent = "Location unavailable. Enter a suburb or postcode instead.";
    render();
  };
  if (!navigator.geolocation) return fail();
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      if (requestId === current) startOrigin([coords.longitude, coords.latitude], "");
    },
    fail,
    { timeout: 12000, maximumAge: 60000 },
  );
};
get("filters-button").onclick = () => {
  const extras = get("extras");
  extras.hidden = !extras.hidden;
  get("filters-button").setAttribute("aria-expanded", String(!extras.hidden));
};
document.addEventListener("click", (e) => {
  if (!(e.target as Element).closest(".location-box")) get("places").hidden = true;
});
search.onkeydown = (e) => {
  if (e.key === "Escape") get("places").hidden = true;
};
search.oninput = () => {
  stopOrigin();
  area = undefined;
  options();
  render();
};
form.onsubmit = (e) => {
  e.preventDefault();
  const places = get("places");
  const onlyChoice = places.querySelector<HTMLButtonElement>("button:only-child");
  if (!places.hidden && onlyChoice) return onlyChoice.click();
  places.hidden = true;
  render();
  if (search.value.trim() && results.some(row => point(row.practice))) fit();
};
form.onchange = (e) => {
  if (e.target === search) return;
  if (locality && (e.target === country || e.target === region)) {
    locality = undefined;
    search.value = "";
  }
  if (e.target === country) updateRegions();
  if (e.target === country || e.target === region) area = undefined;
  render();
};
function resetFilters(allTypes: boolean) {
  opening = undefined;
  stopOrigin();
  area = undefined;
  country.value = search.value = "";
  updateRegions();
  fees.checked = false;
  types.forEach(t => (t.checked = allTypes || t.defaultChecked));
  get("places").hidden = true;
  render();
}
form.onreset = (e) => {
  e.preventDefault();
  resetFilters(false);
  fit();
};
get("view-all").onclick = () => {
  view(false);
  resetFilters(true);
  matches.focus({ preventScroll: true });
};
get("toggle-types").onclick = () => {
  const checked = !types.every(t => t.checked);
  types.forEach(t => (t.checked = checked));
  if (opening) {
    opening = undefined;
    search.value = "";
  }
  render();
};
get("map-view").onclick = () => view(true);
get("list-view").onclick = () => view(false);
get("fit-results").onclick = () => {
  clearCard();
  fit(true);
};
get("clear-area").onclick = () => {
  area = undefined;
  render();
};
get("area").onclick = () => {
  if (!map) return;
  opening = undefined;
  const bounds = map.getBounds();
  area = [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()];
  get("area").hidden = true;
  render();
};
render();

async function loadMap() {
  mapFrame.hidden = false;
  const ml = await import("maplibre-gl");
  ml.setWorkerUrl(workerUrl);
  const m = new ml.Map({
    container: "finder-map",
    style: mapStyle(),
    center: [133, -27],
    zoom: 3,
    renderWorldCopies: false,
    cooperativeGestures: true,
  });
  map = m;
  syncMapTheme(m);
  m.addControl(new ml.NavigationControl({ showCompass: false }));
  mobile.addEventListener("change", resizeMap);
  const mapIssue = () => {
    get("map-status").hidden = false;
    get("map-status").textContent = "Some map data could not load. Try the list.";
  };
  const timer = window.setTimeout(mapIssue, 15000);
  m.on("error", mapIssue);
  // MapLibre discards custom layers on a style change. Restore the current
  // results without moving the camera or registering click handlers again.
  m.on("style.load", () => {
    window.clearTimeout(timer);
    get("map-status").hidden = true;
    m.addSource("practices", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
      cluster: true,
      clusterRadius: 36,
      clusterMaxZoom: 15,
    });
    m.addLayer({
      id: "sites",
      type: "circle",
      source: "practices",
      paint: {
        "circle-radius": ["case", ["has", "point_count"], 17, 10],
        "circle-stroke-width": 2,
        "circle-stroke-color": "#fff",
        "circle-color": ["case", ["==", ["get", "sponsored"], true], "#c4560c", "#135882"],
      },
    });
    m.addLayer({
      id: "counts",
      type: "symbol",
      source: "practices",
      filter: ["has", "point_count"],
      layout: {
        "text-field": ["get", "point_count_abbreviated"],
        "text-size": 13,
        "text-font": ["Noto Sans Regular"],
        "text-allow-overlap": true,
      },
      paint: { "text-color": "#fff" },
    });
    updateMap();
  });
  m.on("load", () => {
    m.on("click", "sites", async (event) => {
      const f = event.features?.[0];
      if (!f || f.geometry.type !== "Point") return;
      if (f.properties.cluster) {
        const zoom = await m
          .getSource<GeoJSONSource>("practices")!
          .getClusterExpansionZoom(f.properties.cluster_id);
        m.easeTo({ center: f.geometry.coordinates as Point, zoom });
      } else selectCard(f.properties.id);
    });
    m.on("mouseenter", "sites", () => (m.getCanvas().style.cursor = "pointer"));
    m.on("mouseleave", "sites", () => (m.getCanvas().style.cursor = ""));
    m.on("zoomend", () => (get("area").hidden = false));
    m.on("dragend", () => (get("area").hidden = false));
    for (const record of records) {
      const button = byId.get(record.id)?.querySelector<HTMLButtonElement>(".locate");
      const position = point(record);
      if (!button || !position) continue;
      button.hidden = false;
      button.onclick = () => {
        if (!pane.classList.contains("show-map")) {
          view(true);
        }
        mapFrame.scrollIntoView({ block: "nearest" });
        m.easeTo({
          center: position,
          zoom: 14,
          offset: [0, mobile.matches ? -90 : 0],
          duration: 0,
        });
        selectCard(record.id);
      };
    }
    if (pendingFit) fit();
    if (opening) byId.get(opening.id)?.querySelector<HTMLButtonElement>(".locate")?.click();
  });
}
loadMap().catch(() => {
  get("map-status").textContent = "Map unavailable. Use the list to browse practices.";
});
