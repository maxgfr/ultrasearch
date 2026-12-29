// Public search result pages only. Keep the original search parameters on shared
// links: an opaque tfs can carry city groups, children and cabin restrictions.
import { browserUa, decodeEntities, htmlToText, httpGet, mapLimit, readRenderedPage } from "./engine.js";
import { searchFlightCalendar } from "./flight-calendar.js";
import { lookupNearbyAirports } from "./flight-airports.js";
import type { BrowserMode } from "./types.js";

const GOOGLE = "https://www.google.com/travel/flights/search";
const DAY = 86_400_000;

function shiftDate(date: string, days: number): string {
  const ms = Date.parse(date + "T00:00:00Z");
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== date) throw new Error("Invalid flight date: " + date);
  return new Date(ms + days * DAY).toISOString().slice(0, 10);
}

// Length-delimited protobuf fields in the public Flights search URL. The
// supported input fields here (date, IATA code and one leg) fit in one byte.
function field(tag: number, value: Buffer | string): Buffer {
  const bytes = Buffer.from(value);
  return Buffer.concat([Buffer.from([tag, bytes.length]), bytes]);
}

function leg(from: string, to: string, date: string): Buffer {
  const airport = (iata: string) => Buffer.concat([Buffer.from([8, 1]), field(18, iata)]);
  return field(26, Buffer.concat([field(18, date), field(106, airport(from)), field(114, airport(to))]));
}

export interface FlightLookup {
  query: string;
  lang?: string;
  region?: string;
  compareLang?: string;
  flex?: boolean;
  adults?: number;
  cabin?: string;
  browser: BrowserMode;
}

export function flightLinks(opts: FlightLookup): Array<{ offset: number; google: string; skyscanner?: string; date?: string; returnDate?: string }> {
  const query = opts.query.trim();
  const offsets = opts.flex ? [0, -3, -2, -1, 1, 2, 3] : [0];
  if (/^https?:/i.test(query)) {
    const url = new URL(query);
    if (url.origin !== new URL(GOOGLE).origin || url.pathname !== new URL(GOOGLE).pathname || url.username || url.password)
      throw new Error("Use a Google Flights search link or FROM TO YYYY-MM-DD [YYYY-MM-DD].");
    url.searchParams.set("curr", "EUR");
    if (opts.lang) url.searchParams.set("hl", opts.lang);
    if (opts.region) url.searchParams.set("gl", opts.region);
    if (opts.adults !== undefined || opts.cabin !== undefined)
      throw new Error("A shared link already sets passengers and cabin; use route input to change them.");
    // A Google city group is not necessarily a single Skyscanner airport.
    const exact = { offset: 0, google: url.href };
    if (!opts.flex) return [exact];
    const payload = Buffer.from(url.searchParams.get("tfs") ?? "", "base64url").toString("latin1");
    // Only shift length-delimited ISO date values; their encoded byte lengths
    // are constant. All route, cabin, passenger and market fields stay intact.
    // biome-ignore lint/suspicious/noControlCharactersInRegex: these two bytes identify a length-delimited protobuf field.
    const isoField = /\x12\x0a(\d{4}-\d{2}-\d{2})/g;
    const dates = [...payload.matchAll(isoField)].map((m) => m[1]!);
    if (!dates.length || dates.length > 2) throw new Error("Cannot identify one or two leg dates; use IATA route input for flexible searches.");
    return offsets.map((offset) => {
      const shifted = new URL(url);
      if (offset) {
        const updated = payload.replace(isoField, (_, date: string) => "\x12\x0a" + shiftDate(date, offset));
        shifted.searchParams.set("tfs", Buffer.from(updated, "latin1").toString("base64url"));
      }
      return { offset, google: shifted.href, date: shiftDate(dates[0]!, offset), returnDate: dates[1] && shiftDate(dates[1], offset) };
    });
  }
  const adults = opts.adults ?? 1;
  if (!Number.isInteger(adults) || adults < 1 || adults > 9) throw new Error("Provide 1 to 9 adults.");
  const cabins = ["economy", "premiumeconomy", "business", "first"];
  const cabin = opts.cabin ?? "economy";
  const cabinCode = cabins.indexOf(cabin) + 1;
  if (!cabinCode) throw new Error("Unknown cabin: " + cabin);
  const route = /^([a-z]{3})\s+([a-z]{3})\s+(\d{4}-\d{2}-\d{2})(?:\s+(\d{4}-\d{2}-\d{2}))?$/i.exec(query);
  if (!route && /^[a-z]{3}(?:,[a-z]{3})+\s|^[a-z]{3}\s+[a-z]{3},/i.test(query))
    throw new Error(
      "One code per end of a dated route: use the city code, which covers its airports (PAR for CDG, ORY and BVA), or one search per airport. A list only works with ANY.",
    );
  if (!route) throw new Error("Use FROM TO YYYY-MM-DD [YYYY-MM-DD] or a Google Flights search URL.");
  const from = route[1]!.toUpperCase();
  const to = route[2]!.toUpperCase();
  const depart = route[3]!;
  const back = route[4];
  if (back && back < depart) throw new Error("Return precedes departure.");
  return offsets.map((offset) => {
    const date = shiftDate(depart, offset);
    const end = back && shiftDate(back, offset);
    const legs = [leg(from, to, date)];
    if (end) legs.push(leg(to, from, end));
    const tfs = Buffer.concat([
      Buffer.from([8, 28, 16, 2]),
      ...legs,
      ...Array.from({ length: adults }, () => Buffer.from([64, 1])), // One passenger field per adult.
      Buffer.from([72, cabinCode]),
      Buffer.from([152, 1, end ? 1 : 2]),
    ]);
    const google = new URL(GOOGLE);
    google.searchParams.set("tfs", tfs.toString("base64url"));
    google.searchParams.set("curr", "EUR");
    google.searchParams.set("tfu", "EgoIABAAGAAgAigB"); // Cheapest tab on the public search page.
    google.searchParams.set("hl", opts.lang ?? "fr");
    if (opts.region) google.searchParams.set("gl", opts.region);
    const short = (day: string) => day.slice(2).replaceAll("-", "");
    const path = [from.toLowerCase(), to.toLowerCase(), short(date), ...(end ? [short(end)] : [])].join("/");
    const sky = new URL("https://www.skyscanner.net/transport/flights/" + path + "/");
    sky.searchParams.set("adultsv2", String(adults));
    sky.searchParams.set("cabinclass", cabin);
    sky.searchParams.set("currency", "EUR");
    if (opts.region) sky.searchParams.set("market", opts.region);
    return { offset, date, returnDate: end, google: google.href, skyscanner: sky.href };
  });
}

// The displayed fare token can contain the flight-number sequence as a
// length-delimited ASCII field. Treat unknown encodings as unmatched.
function flightNumbers(token: string): string | undefined {
  const bytes = Buffer.from(token, "base64");
  for (let i = bytes.indexOf(18); i >= 0; i = bytes.indexOf(18, i + 1)) {
    const length = bytes[i + 1];
    if (!length || length > 127 || i + 2 + length > bytes.length) continue;
    const value = bytes.toString("latin1", i + 2, i + 2 + length);
    if (/^[A-Z0-9]{2}\d{1,4}(?:\|[A-Z0-9]{2}\d{1,4})*$/.test(value)) return value;
  }
}

// Read the visible EUR amount and accessible itinerary description from the
// SAME list item. Navigation, calendar prices and scripts never supply a fare.
export function googleCards(html: string) {
  const rows = [];
  for (const [card] of html.matchAll(/<li\b[^>]*>[\s\S]*?<\/li>/gi)) {
    const link = card.match(/<[^<>]+\brole="link"[^<>]*>/gi)?.find((tag) => tag.includes('aria-label="'));
    const description = link?.match(/\baria-label="([^"]+)"/i)?.[1];
    const visible = card.match(/<span\b[^>]*\bdata-gs="[^"]+"[^>]*>([^<>]+)<\/span>/i)?.[1];
    const raw =
      visible &&
      decodeEntities(visible)
        .replace(/[\u061c\u200e\u200f]/g, "")
        .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
        .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0))
        .replaceAll("٬", ",")
        .trim()
        .match(/^(?:€\s*([\d.,\s]+)|([\d.,\s]+)\s*€)$/)
        ?.slice(1)
        .find(Boolean);
    if (!raw || !description) continue;
    // The accessible description is localized. Read only whole-euro display
    // amounts, rejecting ambiguous punctuation instead of guessing decimals.
    const normalized = raw.trim().replace(/[\s\u00a0\u202f]/g, "");
    if (!/^\d+$/.test(normalized) && !/^\d{1,3}(?:[.,]\d{3})+$/.test(normalized)) continue;
    const displayedEUR = Number(normalized.replace(/[.,]/g, ""));
    const token = card.match(/\bdata-gs="([A-Za-z0-9+/_=-]+)"/)?.[1];
    const flights = token && flightNumbers(token);
    rows.push({ displayedEUR, flights, itinerary: decodeEntities(description), details: htmlToText(card).slice(0, 1800) });
  }
  return rows.sort((a, b) => a.displayedEUR - b.displayedEUR);
}

// A verification page answers 200 like any other: Google's "Verifying…"
// interstitial, its consent and rate-limit pages, Skyscanner's CAPTCHA. Read as
// "no offers", they told the traveller a route had no flights.
const GATE = /\/(?:sgsync|sorry)(?:[/?]|$)|\/captcha|^https:\/\/consent\./i;
export function gateNote(finalUrl: string | undefined): string | undefined {
  return finalUrl && GATE.test(finalUrl.split("?")[0]!)
    ? "The site answered with a verification or consent page instead of results: whether it has offers is unknown"
    : undefined;
}

// To a data-center address Google also answers with its search form, the date
// kept and the airports emptied, whatever the link. The origin is the first
// field of the form: filled in, a page without offers is a page to look at.
export function emptyFormNote(html: string): string | undefined {
  const origin = html.match(/<input\b[^>]*\brole="combobox"[^>]*>/i)?.[0];
  return origin && /\bvalue=""/i.test(origin)
    ? "Google answered with its empty search form instead of results, as it does to data-center addresses: whether it has offers is unknown"
    : undefined;
}

async function observe(url: string, source: "Google Flights" | "Skyscanner", browser: BrowserMode) {
  const base = { source, url };
  let reason = "No readable flight offers on this page";
  const extract = (html: string) => {
    const observedAt = new Date().toISOString();
    if (source === "Google Flights") {
      const cards = googleCards(html);
      if (cards.length) return { ...base, observedAt, cards };
    } else {
      // Public pages also serve calendars and editorial "from" prices. Only
      // return text attached to actual itinerary cards for seller follow-up.
      const items = [...html.matchAll(/<a\b[^>]*data-testid="itinerary-[^"]*"[^>]*>[\s\S]*?<\/a>/gi)]
        .map(([item]) => htmlToText(item))
        .filter((item) => /€|EUR/.test(item));
      if (items.length) return { ...base, observedAt, itineraries: items };
    }
    return undefined;
  };
  if (browser !== "always") {
    const response = await httpGet(url, { userAgent: browserUa(), retries: 0, timeoutMs: 12000, maxBytes: 6_000_000 });
    if (response.ok) {
      const result = extract(response.body);
      if (result) return result;
      reason = gateNote(response.url) ?? (source === "Google Flights" ? emptyFormNote(response.body) : undefined) ?? reason;
    } else reason = response.error || "HTTP " + response.status;
  }
  if (browser !== "off") {
    try {
      const rendered = await readRenderedPage(url, { keepHtml: true, timeoutMs: 18000 });
      const result = rendered.status < 400 && extract(rendered.html ?? "");
      if (result) return result;
      reason =
        gateNote(rendered.finalUrl) ??
        (source === "Google Flights" ? emptyFormNote(rendered.html ?? "") : undefined) ??
        (rendered.note || "No readable itinerary cards in the rendered page");
    } catch (error) {
      reason = String(error);
    }
  }
  return { ...base, observedAt: new Date().toISOString(), unavailable: reason };
}

type Observation = Awaited<ReturnType<typeof observe>>;

function pricesByFlight(cards: ReturnType<typeof googleCards>) {
  const result = new Map<string, Set<number>>();
  for (const card of cards) {
    if (!card.flights) continue;
    const prices = result.get(card.flights) ?? new Set<number>();
    prices.add(card.displayedEUR);
    result.set(card.flights, prices);
  }
  return result;
}

function matchedPricesDiffer(first: Observation, second: Observation) {
  if (!("cards" in first) || !("cards" in second)) return false;
  const after = pricesByFlight(second.cards);
  for (const [flight, prices] of pricesByFlight(first.cards)) {
    const other = after.get(flight);
    if (other && (other.size !== prices.size || [...prices].some((price) => !other.has(price)))) return true;
  }
  return false;
}

/** Yesterday in UTC: still today somewhere, so the earliest departure date worth asking for. */
const earliestDeparture = (now: number): string => new Date(now - DAY).toISOString().slice(0, 10);

export function searchFlights(opts: FlightLookup & { nights?: string }, now = Date.now()) {
  if (/\sANY\s/i.test(opts.query)) {
    if ((opts.adults ?? 1) !== 1 || (opts.cabin ?? "economy") !== "economy" || opts.flex || opts.compareLang)
      throw new Error("ANY calendar searches support one adult in economy. Set nights to vary stay length.");
    return searchFlightCalendar(opts.query, opts.nights);
  }
  if (opts.nights !== undefined) throw new Error("Use nights with an ANY calendar query.");
  const date = flightLinks({ ...opts, flex: false })[0]!.date;
  if (date && date < earliestDeparture(now)) throw new Error(`Departure ${date} is in the past.`);
  return lookupFlights(opts, observe, now);
}

export async function lookupFlights(opts: FlightLookup, read = observe, now = 0) {
  // Flexible dates around a near departure reach back before today.
  const searches = flightLinks(opts).filter((s) => !s.offset || !s.date || s.date >= earliestDeparture(now));
  const nearby = opts.flex && searches[0]?.skyscanner ? lookupNearbyAirports(opts.query.trim().toUpperCase().split(/\s+/).slice(0, 2)) : undefined;
  async function readSource(url: string, source: "Google Flights" | "Skyscanner"): Promise<Observation> {
    try {
      return await read(url, source, opts.browser);
    } catch (error) {
      return { url, source, observedAt: new Date().toISOString(), unavailable: String(error) };
    }
  }
  const pages = await mapLimit(searches, 2, async (search) => {
    const jobs = [readSource(search.google, "Google Flights")];
    if (search.skyscanner) jobs.push(readSource(search.skyscanner, "Skyscanner"));
    const observations = await Promise.all(jobs);
    const localeReads = [];
    if (!search.offset && opts.compareLang) {
      const other = new URL(search.google);
      other.searchParams.set("hl", opts.compareLang);
      if (other.href !== search.google) {
        const second = await readSource(other.href, "Google Flights");
        localeReads.push(second);
        if (matchedPricesDiffer(observations[0]!, second)) {
          localeReads.push(await readSource(other.href, "Google Flights"));
          localeReads.push(await readSource(search.google, "Google Flights"));
        }
      }
    }
    return { ...search, observations, ...(localeReads.length ? { localeReads } : {}) };
  });
  return {
    pages,
    nearbyAirports: await nearby,
    priceBasis:
      "Google Flights shows displayedEUR for the whole party searched, not per person, and for a return trip as the lowest total before the return flight is chosen. Bags are not included unless the card says so.",
    next: "Displayed fares are leads. Verify the exact flights, seller, baggage and party total before ranking. For a shared link, confirm the trip on screen and run the matching Skyscanner and flexible searches.",
  };
}
