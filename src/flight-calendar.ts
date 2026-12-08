import { httpJson, mapLimit } from "./engine.js";

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

interface Window {
  origin: string;
  from: string;
  to: string;
  minNights: number;
  maxNights: number;
}

export function calendarWindows(query: string, nights = "2-4", today = iso(Date.now())) {
  const match = /^([a-z]{3}(?:,[a-z]{3})*)\s+ANY\s+(\d{4}-(?:0[1-9]|1[0-2]))$/i.exec(query.trim());
  if (!match) throw new Error("Use ORIGIN[,ORIGIN] ANY YYYY-MM, e.g. CDG,ORY,BVA ANY 2027-01.");
  const stay = /^(\d{1,2})(?:-(\d{1,2}))?$/.exec(nights);
  const minNights = Number(stay?.[1]);
  const maxNights = Number(stay?.[2] ?? minNights);
  if (!stay || minNights < 1 || maxNights < minNights || maxNights > 28) throw new Error("Stay must be 1 to 28 nights, e.g. 3 or 2-4.");
  const origins = [...new Set(match[1]!.toUpperCase().split(","))];
  const month = match[2]!;
  const end = new Date(month + "-01T00:00:00Z");
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  if (iso(end.getTime()) < today) throw new Error("Choose a current or future departure month.");
  const first = Date.parse([month + "-01", today].sort()[1]!);
  const windows: Window[] = [];
  for (let d = first; d <= end.getTime(); d += 7 * DAY) {
    for (const origin of origins) windows.push({ origin, from: iso(d), to: iso(Math.min(d + 6 * DAY, end.getTime())), minNights, maxNights });
  }
  return windows;
}

interface FareLeg {
  departureAirport?: { iataCode?: string };
  arrivalAirport?: { iataCode?: string; name?: string };
  departureDate?: string;
  flightNumber?: string;
}

interface CalendarFare {
  outbound?: FareLeg;
  inbound?: FareLeg;
  summary?: { price?: { value?: number; currencyCode?: string } };
}

export function calendarOffer(fare: CalendarFare | null, w: Window) {
  const out = fare?.outbound;
  const back = fare?.inbound;
  const dest = out?.arrivalAirport?.iataCode;
  const depart = out?.departureDate?.slice(0, 10);
  const end = back?.departureDate?.slice(0, 10);
  const price = fare?.summary?.price;
  if (
    !dest ||
    !/^[A-Z]{3}$/.test(dest) ||
    out?.departureAirport?.iataCode !== w.origin ||
    back?.departureAirport?.iataCode !== dest ||
    back.arrivalAirport?.iataCode !== w.origin ||
    !depart ||
    !end ||
    depart < w.from ||
    depart > w.to ||
    price?.currencyCode !== "EUR" ||
    typeof price.value !== "number" ||
    !Number.isFinite(price.value) ||
    price.value <= 0
  )
    return;
  const nights = (Date.parse(end) - Date.parse(depart)) / DAY;
  if (!Number.isInteger(nights) || nights < w.minNights || nights > w.maxNights) return;
  const url = new URL("https://www.ryanair.com/fr/fr/trip/flights/select");
  url.search = new URLSearchParams({ adults: "1", originIata: w.origin, destinationIata: dest, dateOut: depart, dateIn: end, isReturn: "true" }).toString();
  return {
    origin: w.origin,
    destination: dest,
    airport: out.arrivalAirport?.name,
    depart,
    returnDate: end,
    nights,
    fareEUR: price.value,
    outboundFlight: out.flightNumber,
    inboundFlight: back.flightNumber,
    bookingUrl: url.href,
  };
}

export async function searchFlightCalendar(query: string, nights?: string) {
  const windows = calendarWindows(query, nights);
  const reads = await mapLimit(windows, 2, async (w) => {
    const url = new URL("https://www.ryanair.com/api/farfnd/v4/roundTripFares");
    url.search = new URLSearchParams({
      departureAirportIataCode: w.origin,
      market: "fr-fr",
      adultPaxCount: "1",
      currency: "EUR",
      limit: "10",
      outboundDepartureDateFrom: w.from,
      outboundDepartureDateTo: w.to,
      inboundDepartureDateFrom: iso(Date.parse(w.from) + w.minNights * DAY),
      inboundDepartureDateTo: iso(Date.parse(w.to) + w.maxNights * DAY),
      durationFrom: String(w.minNights),
      durationTo: String(w.maxNights),
    }).toString();
    const res = await httpJson("GET", url.href, undefined, { timeoutMs: 10000, retries: 0 });
    const rows: CalendarFare[] | undefined = res.ok && Array.isArray(res.data?.fares) ? res.data.fares : undefined;
    const offers = (rows ?? []).map((f) => calendarOffer(f, w)).filter((f) => f !== undefined);
    return {
      offers,
      coverage: {
        ...w,
        count: offers.length,
        sourceUrl: url.href,
        observedAt: new Date().toISOString(),
        ...(rows ? {} : { unavailable: res.error || "HTTP " + res.status }),
      },
    };
  });
  const offers = reads
    .flatMap((r) => r.offers)
    .sort((a, b) => a.fareEUR - b.fareEUR || a.depart.localeCompare(b.depart) || a.destination.localeCompare(b.destination));
  return {
    provider: "Ryanair Fare Finder",
    basis: "EUR round trip, one adult, optional extras excluded. Up to ten destination offers per weekly departure window and origin.",
    offers,
    coverage: reads.map((r) => r.coverage),
  };
}
