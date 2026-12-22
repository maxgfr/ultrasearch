import { describe, expect, it } from "vitest";
import { rankFlightOffers } from "../src/flight-offers.js";

describe("the freshest observation of an offer decides, in any order", () => {
  const now = Date.parse("2026-12-22T12:00:00Z");
  const quote = (amountEUR: number, hoursAgo: number) => ({
    url: "https://fares.test/x",
    observedAt: new Date(now - hoursAgo * 3_600_000).toISOString(),
    amountEUR,
    priceBasis: "party",
    requiredExtrasEUR: 0,
  });
  const base = { itinerary: "A", seller: "S", conditions: "C", passengers: 1 };
  const orders = <T>(rows: T[]): T[][] =>
    rows.length < 2 ? [rows] : rows.flatMap((r, i) => orders([...rows.slice(0, i), ...rows.slice(i + 1)]).map((rest) => [r, ...rest]));

  it("an old row without a transfer does not make a saving", () => {
    for (const rows of orders([
      { ...base, variant: false, displayed: quote(100, 1) },
      { ...base, variant: true, extraTransferEUR: 40, displayed: quote(80, 1) },
      { ...base, variant: true, extraTransferEUR: 0, displayed: quote(80, 48) },
    ])) {
      const r = rankFlightOffers(rows, now);
      expect(r.exact.map((x) => x.totalEUR)).toEqual([100]);
      expect(r.variants).toEqual([]);
    }
  });

  it("the fresh total is the one kept, whatever a row leaves out", () => {
    for (const rows of orders([
      { ...base, variant: true, extraTransferEUR: 40, displayed: quote(80, 2) },
      { ...base, variant: true, displayed: quote(85, 1) },
      { ...base, variant: true, extraTransferEUR: 0, displayed: quote(80, 48) },
    ]))
      expect(rankFlightOffers(rows, now).variants).toMatchObject([{ totalEUR: 125, airfareOnly: false }]);
  });

  it("yesterday's seller page does not hide today's price, nor two prices of one minute depend on the order", () => {
    for (const rows of orders([
      { ...base, variant: false, verified: quote(90, 48) },
      { ...base, variant: false, displayed: quote(120, 1) },
      { ...base, variant: false, displayed: quote(110, 1) },
    ])) {
      const r = rankFlightOffers(rows, now);
      expect(r.exact).toMatchObject([{ totalEUR: 120, status: "comparator" }]);
      expect(r.stale).toEqual([]);
    }
  });
});
