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

function quote(input: unknown): Quote | undefined {
  if (input === undefined) return;
  const { url, observedAt, amountEUR, priceBasis, requiredExtrasEUR } = object(input);
  if (typeof url !== "string" || !/^https?:$/.test(new URL(url).protocol) || typeof observedAt !== "string" || !Number.isFinite(Date.parse(observedAt)))
    throw new Error("Every quote needs a source URL and observation time.");
  if (
    !money(amountEUR) ||
    amountEUR <= 0 ||
    (priceBasis !== "party" && priceBasis !== "per-person") ||
    !(requiredExtrasEUR === null || money(requiredExtrasEUR))
  )
    throw new Error("Supply amountEUR, priceBasis and whole-party requiredExtrasEUR (null if unknown).");
  return { url, observedAt, amountEUR, priceBasis, requiredExtrasEUR };
}

function offer(input: unknown): Offer {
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
  return { itinerary, seller, conditions, variant, passengers, extraTransferEUR, displayed: quote(displayed), verified: quote(verified) };
}

function latest(a?: Quote, b?: Quote): Quote | undefined {
  if (!a || !b) return a ?? b;
  return Date.parse(b.observedAt) >= Date.parse(a.observedAt) ? b : a;
}

export function rankFlightOffers(input: unknown) {
  if (!Array.isArray(input)) throw new Error("Expected an array of observed offers.");
  const offers = new Map<string, Offer>();
  let party: number | undefined;
  for (const row of input) {
    const item = offer(row);
    if (party !== undefined && party !== item.passengers) throw new Error("Compare the same party on every offer.");
    party = item.passengers;
    const key = JSON.stringify([item.itinerary, item.seller, item.conditions, item.variant]);
    const prior = offers.get(key);
    offers.set(key, { ...item, displayed: latest(prior?.displayed, item.displayed), verified: latest(prior?.verified, item.verified) });
  }
  const rows = [...offers.values()].map((item) => {
    const price = (item.verified ?? item.displayed)!;
    const fareEUR =
      price.requiredExtrasEUR === null
        ? null
        : (Math.round(price.amountEUR * 100) * (price.priceBasis === "party" ? 1 : item.passengers) + Math.round(price.requiredExtrasEUR * 100)) / 100;
    const totalEUR = fareEUR === null ? null : Math.round((fareEUR + (item.extraTransferEUR ?? 0)) * 100) / 100;
    return { ...item, fareEUR, totalEUR, status: item.verified ? "seller" : "comparator", airfareOnly: item.variant && item.extraTransferEUR == null };
  });
  const comparable = rows
    .filter((row) => row.totalEUR !== null)
    .sort((a, b) => a.totalEUR! - b.totalEUR! || Number(Boolean(b.verified)) - Number(Boolean(a.verified)));
  const exact = comparable.filter((row) => !row.variant).slice(0, 3);
  const baseline = exact[0]?.totalEUR;
  const variants = comparable
    .filter((row) => row.variant && (baseline == null || row.totalEUR! < baseline))
    .slice(0, 3)
    .map((row) => ({ ...row, savingEUR: baseline == null ? null : Math.round((baseline - row.totalEUR!) * 100) / 100 }));
  return { exact, variants, incomplete: rows.filter((row) => row.totalEUR === null) };
}
