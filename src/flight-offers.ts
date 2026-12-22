// Inputs are observations transcribed from itinerary and seller pages during
// ONE trip search. The caller matches segments, fare rules and bag allowance
// before pairing a display quote with a seller quote.
interface Quote {
  url: string;
  observedAt: string;
  amountEUR: number;
  priceBasis: "party" | "per-person";
  // Additional charges for the whole party. null means a required charge is unknown.
  requiredExtrasEUR: number | null;
}

interface Offer {
  itinerary: string;
  seller: string;
  conditions: string;
  variant: boolean;
  passengers: number;
  displayed?: Quote;
  verified?: Quote;
  extraTransferEUR?: number | null;
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected an offer or quote object.");
  return value as Record<string, unknown>;
}

function money(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

// Fares move within the day: past this a quote is history, not an offer.
const MAX_AGE_MS = 24 * 3_600_000;
// Two clocks, not a forecast.
const CLOCK_SKEW_MS = 5 * 60_000;

function quote(input: unknown, now: number): Quote | undefined {
  if (input === undefined) return;
  const { url, observedAt, amountEUR, priceBasis, requiredExtrasEUR } = object(input);
  if (typeof url !== "string" || !/^https?:$/.test(new URL(url).protocol) || typeof observedAt !== "string" || !Number.isFinite(Date.parse(observedAt)))
    throw new Error("Every quote needs a source URL and observation time.");
  if (Date.parse(observedAt) > now + CLOCK_SKEW_MS)
    throw new Error(`observedAt ${observedAt} is in the future: give the time the price was read, not the flight's.`);
  if (
    !money(amountEUR) ||
    amountEUR <= 0 ||
    (priceBasis !== "party" && priceBasis !== "per-person") ||
    !(requiredExtrasEUR === null || money(requiredExtrasEUR))
  )
    throw new Error("Supply amountEUR, priceBasis and whole-party requiredExtrasEUR (null if unknown).");
  return { url, observedAt, amountEUR, priceBasis, requiredExtrasEUR };
}

function offer(input: unknown, now: number): Offer {
  const { itinerary, seller, conditions, variant, passengers, extraTransferEUR, displayed, verified } = object(input);
  if (
    typeof itinerary !== "string" ||
    !itinerary.trim() ||
    typeof seller !== "string" ||
    !seller.trim() ||
    typeof conditions !== "string" ||
    !conditions.trim()
  )
    throw new Error("Each offer needs its itinerary, named seller and fare conditions.");
  if (typeof variant !== "boolean" || typeof passengers !== "number" || !Number.isSafeInteger(passengers) || passengers < 1)
    throw new Error("Specify variant and the positive party size.");
  if (extraTransferEUR != null && !money(extraTransferEUR)) throw new Error("Invalid extra transfer cost.");
  if (!verified && !displayed) throw new Error("Missing observed quote.");
  return { itinerary, seller, conditions, variant, passengers, extraTransferEUR, displayed: quote(displayed, now), verified: quote(verified, now) };
}

const readAt = (q?: Quote): number => (q ? Date.parse(q.observedAt) : Number.NEGATIVE_INFINITY);
/** What a quote asks the party for, to choose between two read at the same moment. */
const asked = (q: Quote, passengers: number): number =>
  q.requiredExtrasEUR === null ? Number.POSITIVE_INFINITY : q.amountEUR * (q.priceBasis === "party" ? 1 : passengers) + q.requiredExtrasEUR;

/** The later of two quotes; read at the same moment, the dearer one: an order of rows decides nothing. */
function latest(a: Quote | undefined, b: Quote | undefined, passengers: number): Quote | undefined {
  if (!a || !b) return a ?? b;
  return (readAt(b) - readAt(a) || asked(b, passengers) - asked(a, passengers)) > 0 ? b : a;
}

const seenAt = (o: Offer): number => Math.max(readAt(o.displayed), readAt(o.verified));

/**
 * One offer from every row that describes it: the latest quote of each kind, and
 * the transfer as the latest row that knows it. A row that leaves it out takes
 * nothing away from one that states it: the airport is as far as it was.
 */
function merged(rows: Offer[]): Offer {
  const { passengers } = rows[0]!;
  const transfer = rows.filter((o) => o.extraTransferEUR != null).sort((a, b) => seenAt(b) - seenAt(a) || b.extraTransferEUR! - a.extraTransferEUR!)[0];
  return {
    ...rows[0]!,
    displayed: rows.map((o) => o.displayed).reduce((a, b) => latest(a, b, passengers)),
    verified: rows.map((o) => o.verified).reduce((a, b) => latest(a, b, passengers)),
    extraTransferEUR: (transfer ?? rows[0]!).extraTransferEUR,
  };
}

export function rankFlightOffers(input: unknown, now = Date.now()) {
  if (!Array.isArray(input)) throw new Error("Expected an array of observed offers.");
  const offers = new Map<string, Offer[]>();
  let party: number | undefined;
  for (const row of input) {
    const item = offer(row, now);
    if (party !== undefined && party !== item.passengers) throw new Error("Compare the same party on every offer.");
    party = item.passengers;
    const key = JSON.stringify([item.itinerary, item.seller, item.conditions, item.variant]);
    offers.set(key, [...(offers.get(key) ?? []), item]);
  }
  const old = (q: Quote): boolean => now - readAt(q) > MAX_AGE_MS;
  const rows = [...offers.values()].map((observed) => {
    const given = merged(observed);
    // Yesterday's seller page must not hide a price read since: that offer is a comparator's again.
    const { verified, ...rest } = given;
    const item: Offer = verified && given.displayed && old(verified) && !old(given.displayed) ? rest : given;
    const price = (item.verified ?? item.displayed)!;
    const fareEUR =
      price.requiredExtrasEUR === null
        ? null
        : (Math.round(price.amountEUR * 100) * (price.priceBasis === "party" ? 1 : item.passengers) + Math.round(price.requiredExtrasEUR * 100)) / 100;
    const totalEUR = fareEUR === null ? null : Math.round((fareEUR + (item.extraTransferEUR ?? 0)) * 100) / 100;
    return { ...item, fareEUR, totalEUR, status: item.verified ? "seller" : "comparator", airfareOnly: item.variant && item.extraTransferEUR == null };
  });
  const stale = (row: (typeof rows)[number]) => old((row.verified ?? row.displayed)!);
  const comparable = rows
    .filter((row) => row.totalEUR !== null && !stale(row))
    .sort((a, b) => a.totalEUR! - b.totalEUR! || Number(Boolean(b.verified)) - Number(Boolean(a.verified)));
  const exact = comparable.filter((row) => !row.variant).slice(0, 3);
  const baseline = exact[0]?.totalEUR;
  const variants = comparable
    .filter((row) => row.variant && (baseline == null || row.totalEUR! < baseline))
    .slice(0, 3)
    .map((row) => ({ ...row, savingEUR: baseline == null ? null : Math.round((baseline - row.totalEUR!) * 100) / 100 }));
  return { exact, variants, incomplete: rows.filter((row) => row.totalEUR === null && !stale(row)), stale: rows.filter(stale) };
}
