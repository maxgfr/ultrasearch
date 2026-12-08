import { describe, expect, it } from "vitest";
import { calendarOffer, calendarWindows } from "../src/flight-calendar.js";

describe("open-destination fare calendar", () => {
  it("covers the remaining departure dates at each distinct airport, including leap day", () => {
    const windows = calendarWindows("cdg,ory,CDG ANY 2028-02", "3", "2028-02-22");
    expect(windows.map((w) => [w.origin, w.from, w.to])).toEqual([
      ["CDG", "2028-02-22", "2028-02-28"],
      ["ORY", "2028-02-22", "2028-02-28"],
      ["CDG", "2028-02-29", "2028-02-29"],
      ["ORY", "2028-02-29", "2028-02-29"],
    ]);
    expect(() => calendarWindows("BVA ANY 2027-01", "4-2", "2026-12-01")).toThrow();
    expect(() => calendarWindows("BVA ANY 2027-01", "2-4", "2027-02-01")).toThrow();
  });
  it("requires a complete EUR round trip inside the requested stay and departure window", () => {
    const w = calendarWindows("BVA ANY 2027-01", "2-4", "2027-01-30")[0]!;
    const out = { departureAirport: { iataCode: "BVA" }, arrivalAirport: { iataCode: "BLQ" }, departureDate: "2027-01-30T06:00:00" };
    const back = { departureAirport: { iataCode: "BLQ" }, arrivalAirport: { iataCode: "BVA" }, departureDate: "2027-02-01T22:00:00" };
    const fare = { outbound: out, inbound: back, summary: { price: { value: 34.98, currencyCode: "EUR" } } };
    expect(calendarOffer(fare, w)).toMatchObject({ fareEUR: 34.98, nights: 2, returnDate: "2027-02-01" });
    expect(calendarOffer({ ...fare, inbound: { ...back, departureDate: "2027-02-05" } }, w)).toBeUndefined();
    expect(calendarOffer({ ...fare, inbound: { ...back, arrivalAirport: { iataCode: "CDG" } } }, w)).toBeUndefined();
    expect(calendarOffer({ ...fare, summary: { price: { value: 20, currencyCode: "GBP" } } }, w)).toBeUndefined();
  });
});
