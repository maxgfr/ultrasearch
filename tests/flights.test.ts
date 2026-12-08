import { describe, expect, it } from "vitest";
import { flightLinks, googleCards, lookupFlights } from "../src/flights.js";
import { nearbyAirports } from "../src/flight-airports.js";
import { rankFlightOffers } from "../src/flight-offers.js";

const shared =
  "https://www.google.com/travel/flights/search?tfs=CBwQAhojEgoyMDI3LTAxLTMwagwIAxIIL20vMDNocnpyBwgBEgNDRkVAAUgBcAGCAQsI____________AZgBAg&tfu=EgoIABAAGAAgAigB&hl=fr&gl=DE";
const opts = { query: "HAM CFE 2027-01-30 2027-02-02", browser: "off" as const, flex: true };
const stamp = "2026-12-08T12:00:00Z";
const displayed = { url: "https://example.org/trip", observedAt: stamp, amountEUR: 80, priceBasis: "per-person", requiredExtrasEUR: 20 };
const row = { seller: "Airline", itinerary: "AF111/AF222 30 Jan 18:45", conditions: "Economy with bag", passengers: 2, variant: false, displayed };

describe("live flight comparison", () => {
  it("preserves shared city and filter data when switching language and moving dates", () => {
    const [exact, early] = flightLinks({ ...opts, query: shared, lang: "de" });
    const url = new URL(exact!.google);
    expect(url.searchParams.get("gl")).toBe("DE");
    expect(url.searchParams.get("hl")).toBe("de");
    expect(url.searchParams.get("curr")).toBe("EUR");
    expect(url.searchParams.get("tfs")).toBe(new URL(shared).searchParams.get("tfs"));
    const bytes = (link: string) => Buffer.from(new URL(link).searchParams.get("tfs")!, "base64url").toString("latin1");
    expect(bytes(early!.google)).toBe(bytes(exact!.google).replace("2027-01-30", "2027-01-27"));
  });
  it("shifts both legs and prepopulates the same party and cabin", () => {
    const dates = flightLinks({ ...opts, adults: 2, cabin: "business" });
    expect(dates).toHaveLength(7);
    expect(dates.at(-1)).toMatchObject({ date: "2027-02-02", returnDate: "2027-02-05" });
    expect(dates[0]!.skyscanner).toContain("ham/cfe/270130/270202/");
    expect(dates[0]!.skyscanner).toContain("adultsv2=2&cabinclass=business");
    const payload = Buffer.from(new URL(dates[0]!.google).searchParams.get("tfs")!, "base64url");
    // Root protobuf field 8 repeats once per passenger. Field 9 is cabin.
    expect([...payload.subarray(-9)]).toEqual([64, 1, 64, 1, 72, 3, 152, 1, 1]);
    expect(() => flightLinks({ ...opts, query: "HAM CFE 2027-02-30" })).toThrow();
  });
  it("reads prices only from identifiable EUR flight cards and sorts independent of display order", () => {
    const card = (x: string) => `<li><div role="link" aria-label="Flight via CDG"></div><span data-gs="token">${x}</span></li>`;
    expect(googleCards(card("\u200f205 €") + card("\u061c١٬٢٣٤ €") + card("۱۲۳ €")).map((r) => r.displayedEUR)).toEqual([123, 205, 1234]);
    expect(googleCards("from 10 €" + card("300 €") + card("1.234 €") + card("90 €") + card("90 USD")).map((r) => r.displayedEUR)).toEqual([90, 300, 1234]);
  });
  it("preserves both source outcomes when one comparator fails", async () => {
    const result = await lookupFlights({ ...opts, flex: false }, async (url, source) => {
      if (source === "Skyscanner") throw new Error("blocked");
      return { url, source, observedAt: stamp, cards: [] };
    });
    expect(result.pages[0]!.observations).toMatchObject([{ source: "Google Flights" }, { source: "Skyscanner", unavailable: "Error: blocked" }]);
  });
  it("rechecks matching flight numbers in reverse order when locale prices differ", async () => {
    const order: string[] = [];
    const key = Buffer.concat([Buffer.from([18, 5]), Buffer.from("AF123")]).toString("base64");
    await lookupFlights({ ...opts, query: shared, flex: false, compareLang: "de" }, async (url, source) => {
      const lang = new URL(url).searchParams.get("hl")!;
      order.push(lang);
      const cards = googleCards(`<li><div role="link" aria-label="flight"></div><span data-gs="${key}">${lang === "de" ? 99 : 150} €</span></li>`);
      return { url, source, observedAt: stamp, cards };
    });
    expect(order).toEqual(["fr", "de", "de", "fr"]);
  });
  it("finds nearby airports and same-city alternatives while excluding stations", () => {
    const csv = [
      '1,"Central","Paris","France","AAA","",48,2,0,0,"","","airport",""',
      '2,"Town, West","Other","France","BBB","",48.2,2,0,0,"","","airport",""',
      '3,"Distant","Paris","France","CCC","",50,2,0,0,"","","airport",""',
      '4,"Station","Paris","France","DDD","",48,2,0,0,"","","station",""',
      '5,"Distant","Elsewhere","France","EEE","",50,2,0,0,"","","airport",""',
    ].join("\n");
    expect(nearbyAirports(csv, ["AAA"])[0]?.nearby?.map((a) => a.code)).toEqual(["BBB", "CCC"]);
  });
  it("uses the seller's revised total and keeps unknown bag charges out of the ranking", () => {
    const verified = { ...displayed, amountEUR: 210, priceBasis: "party", requiredExtrasEUR: 0 };
    const second = { ...row, seller: "Agency" };
    const r = rankFlightOffers([
      row,
      second,
      { ...row, verified },
      { ...row, seller: "Unknown fee", displayed: { ...displayed, amountEUR: 10, requiredExtrasEUR: null } },
      { ...row, variant: true, extraTransferEUR: null, displayed: { ...displayed, amountEUR: 70 } },
    ]);
    expect(r.exact.map((x) => [x.seller, x.totalEUR])).toEqual([
      ["Agency", 180],
      ["Airline", 210],
    ]);
    expect(r.variants[0]).toMatchObject({ savingEUR: 20, airfareOnly: true });
    expect(r.incomplete).toHaveLength(1);
    expect(rankFlightOffers([]).exact).toEqual([]);
  });
});
