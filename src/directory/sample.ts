import type { Category, Practice } from "./types";
const locations: [string, string, string, string, number, number, Category[]][] = [
  ["Melbourne", "VIC", "3000", "AU", -37.81, 144.963, ["DAME", "DAME2"]],
  ["Lilydale", "VIC", "3140", "AU", -37.756, 145.35, ["DAME2", "FOREIGN"]],
  ["Essendon", "VIC", "3040", "AU", -37.75, 144.91, ["DAO", "CO"]],
  ["Sydney", "NSW", "2000", "AU", -33.8688, 151.2093, ["DAME", "FALANT"]],
  ["Brisbane", "QLD", "4000", "AU", -27.47, 153.026, ["DAME2", "DAME"]],
  ["Adelaide", "SA", "5000", "AU", -34.929, 138.601, ["DAME", "CAD"]],
  ["Perth", "WA", "6000", "AU", -31.95, 115.86, ["DAME", "OPTEC"]],
  ["Darwin", "NT", "0800", "AU", -12.46, 130.84, ["DAME"]],
  ["Canberra", "ACT", "2600", "AU", -35.28, 149.13, ["DAME2"]],
  ["Hobart", "TAS", "7000", "AU", -42.88, 147.33, ["DAME"]],
  ["Auckland", "", "1010", "NZ", -36.85, 174.76, ["DAME", "FOREIGN"]],
  ["Geelong", "VIC", "3220", "AU", -38.149, 144.36, ["DAME", "CARDIO", "CAAC"]],
  ["Ballarat", "VIC", "3350", "AU", -37.56, 143.85, ["DAME2", "AOCVA"]],
  ["London", "", "", "GB", 51.507, -0.127, ["DAME", "DAO"]],
];
export const samples: Practice[] = locations.map(
  ([city, state, postcode, country, lat, lng, categories], i) => ({
    id: "sample-" + city.toLowerCase(),
    name: city + " · Example practice",
    address: "Demonstration only",
    city,
    state,
    postcode,
    country,
    lat,
    lng,
    categories,
    examiners: [{ name: "Example examiner " + (i + 1), categories }],
  }),
);
export const previewDetails = {
  description: "Fictional listing to illustrate a paid placement.",
  reviews: [
    {
      booking: 5,
      wait: 4,
      accessibility: 5,
      display: "Example pilot",
      month: "2026-12",
      comment: "The booking page was easy to use.",
    },
  ],
  prices: [
    {
      service: "Class 2 initial",
      amount: 215,
      currency: "AUD",
      date: "2026-12",
      source: "practice" as const,
      inclusions: "Consultation only",
      count: 1,
      stale: false,
    },
    {
      service: "Class 2 initial",
      amount: 210,
      currency: "AUD",
      date: "2026-11",
      source: "pilot" as const,
      inclusions: "Consultation only",
      count: 3,
      stale: false,
    },
  ],
  logo: undefined,
};
export function examples(practices: Practice[]) {
  return practices.map((p) =>
    p.id === "sample-melbourne"
      ? { ...p, sponsored: true, rating: 4.7, reviewCount: 1, prices: previewDetails.prices }
      : p,
  );
}
