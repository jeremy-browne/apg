// Curated paths use the public slugs. Only render links to published entries.
export const start = "how-to-become-a-pilot-in-australia";
export const trainingStages = [
    { title: "Getting started", icon: "lucide:compass", links: [
        [start, "How to become a pilot"],
        ["choosing-a-flight-school", "Choosing a flight school"],
        ["rpl-vs-rpc-in-australia", "RPL or RPC?"],
    ] },
    { title: "Learning to fly", icon: "lucide:plane-takeoff", links: [
        ["prepare-for-flight-lesson", "Preparing for a lesson"],
        ["casa-first-solo-flight-requirements", "First solo under CASA"],
        ["raaus-first-solo-flight-requirements", "First solo with RAAus"],
    ] },
    { title: "Planning a flight", icon: "lucide:map", links: [
        ["part-91-vfr-weather-equipment", "VFR weather and equipment"],
        ["how-to-submit-a-vfr-flight-plan", "Filing a flight plan in NAIPS"],
    ] },
];
