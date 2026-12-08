import type { ModeProfile } from "../types.js";

export const flightsMode: ModeProfile = {
  name: "flights",
  description: "Live flight prices for an itinerary, seller checks and nearby alternatives. Use the flights command for live observations.",
  backends: ["duckduckgo", "searxng"],
  deepOnly: [],
  extras: [],
  searchAngles: [
    "Google Flights exact dates and airports, including the Cheapest tab",
    "Skyscanner exact itinerary and named booking agents",
    "the operating airline's direct booking page for the same flights",
    "seller total for all passengers with required bags, taxes and mandatory fees",
    "shift both dates by up to three days while keeping the stay length",
    "airports serving the same city or within 100 km, including ground transfers",
    "compare interface languages with market, currency, seller and fare conditions fixed",
    "separate tickets, self transfers, overnight connections and fare restrictions",
  ],
  template: [
    "## Lowest observed exact fare",
    "Show up to three comparable offers with party total, baggage, times, stops, seller, source link and observation time. Use the latest seller total when available.",
    "## Flexible alternatives",
    "Show up to three cheaper alternatives and the saving versus the exact trip. Include transfer costs when known.",
    "## Open questions and coverage",
    "List unknown charges, unavailable sources, starting prices and unconfirmed offers separately. Give prefilled links if no comparable total is available.",
    "## Sources",
  ].join("\n"),
};
