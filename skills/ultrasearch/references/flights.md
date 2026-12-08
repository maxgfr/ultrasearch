# Live flight price comparison

Answer in the traveller's language. With a shared Google Flights search link, start by reading the original search. Preserve city groups, filters, cabin and passenger ages. For prose, resolve city and airport names to IATA codes and parse the dates. Ask only for essential missing details. Use EUR, one adult and economy unless the traveller specifies otherwise. When children, fare restrictions or bag filters require the interactive form, reproduce them there before recording any comparable price.

## Where can I fly cheaply?

When the destination or dates are open, resolve the departure city to its actual airports. For Paris, include CDG, ORY and BVA and identify Beauvais distinctly. If no dates or duration are given, try the next calendar month and stays of two to four nights, and state these assumptions. Run `flights --q 'CDG,ORY,BVA ANY 2027-01' --nights 2-4` (MCP query and nights). The month covers departure dates; the return may fall in the next month. Compare different dates for the same route as well as different destinations. Quote observed savings only for comparable trips and disclose changes in stay length. The calendar samples Ryanair's offers for one adult. Check other carriers using Google Flights Explore, Skyscanner Everywhere or the origin's monthly deals, then re-open exact dates for the shortlist. Report provider coverage and price basis, plus baggage and ground transfer separately.

## Collect current offers

1. Run `node <skill-dir>/scripts/ultrasearch.mjs flights --url '<shared Google search URL>'` for a shared link, or `flights --q 'HAM CFE 2027-01-30' --lang fr --region DE --flex` for a route. Append the return date for a round trip. Set `--adults` and `--cabin` for route input. The MCP equivalent is `ultrasearch_flights` with query, lang, region and flex. Use the traveller's market or the market in their link. These commands return time-stamped page observations, including unavailable sources. Read each source independently. On a shared link, confirm the trip on the page and use the equivalent IATA route to search Skyscanner. If multiple airports qualify, cover those airports and state coverage.
2. Check both the Google Flights Cheapest view and Skyscanner for the exact trip. Open the cheapest relevant itineraries and the booking options for each. For round trips select the return as well. If a reader cannot extract the offers, use the browser to read the public results or follow the prefilled URL. Continue on other comparators or airline websites when a source is blocked. Search snippets, route marketing pages, calendar estimates and “from” prices only identify leads. Keep the specific links for the traveller.
3. On the seller's page check availability, flight numbers, all dates/times and airports, passenger count, cabin, fare family, bag allowance and final price before payment. Check direct with the airline for the same flights. Record mandatory costs and all requested baggage. Note overnight stops, separate tickets and self transfers. When a seller no longer offers the quoted fare, drop the stale offer. When the total changes, keep the old displayed price as evidence and use the new seller quote. Stop before checkout or booking.
4. For a language comparison use the original URL with `--compare-lang de` (MCP compare_lang), or run both original queries close together, keeping dates, airports, market, currency and fare conditions fixed. Match flight segments, seller, conditions and passenger mix before comparing. If the prices differ, repeat both reads in reverse order. Retain all four timestamps and prices. State when the seller or fare conditions are unknown. Ordering changes and different agencies do not establish a language discount.
5. Search ±3 days with flex (both dates move together). For IATA searches the flex output includes candidate airports and straight-line distances from the OpenFlights directory. Also use search and the airports view to identify airports serving the same city or within 100 km of the requested airport. Verify distance or city coverage and actual scheduled service. Re-run the route for eligible alternatives, preserving traveller constraints, and verify the best alternatives with the seller. Include extra transfer time, cost and overnight needs. Respect any exact-date or exact-airport instruction.

## Rank and report

For one trip at a time, pass comparable observations to `flights --offers -` as a JSON array on stdin, or as the MCP tool's offers array. Use the same itinerary identifier across languages (flight numbers, airports, dates and local times), named seller and normalized fare conditions. Supply the actual source URL and read time for each quote. The following illustrates the input shape with a fictional seller.

```json
[{
  "itinerary": "HAM–CDG–CFE 2027-01-30 AF123/AF456 18:45–22:35",
  "seller": "Example airline", "conditions": "Economy Light, one cabin bag requested",
  "variant": false, "passengers": 2,
  "displayed": {"url":"https://example.org/comparison","observedAt":"2026-12-08T11:00:00Z","amountEUR":140,"priceBasis":"per-person","requiredExtrasEUR":30},
  "verified": {"url":"https://example.org/booking","observedAt":"2026-12-08T11:02:00Z","amountEUR":310,"priceBasis":"party","requiredExtrasEUR":0}
}]
```

Use per-person only for a documented uniform fare for every traveller. For a mixed party use the quoted whole-party total. requiredExtrasEUR is the additional whole-party amount needed to satisfy the request (0 if included, null if unknown). Use extraTransferEUR for a variant's extra transfer cost for all passengers, 0 for an unchanged transfer, null if unknown. Only pair observations of the same product. Keep estimates, snippets and unknown sellers outside the ranking. A confirmed unavailable fare stays outside the ranking even when an older page still shows it.

Lead with the lowest exact total found, its verification level, and the booking or search link. Show at most three exact offers and three cheaper alternatives. Include times, journey duration, stops, bag allowance, seller, party total, timestamp and source. Report savings against the exact trip and label airfare-only savings when the transfer cost is unknown. Show a changed seller price beside the displayed price. Report incomplete totals separately. If all sources are unavailable or only indicative prices remain, give the observed leads and prefilled searches. State which sources and variants were checked.

For an evidence dossier use gather with mode flights, fresh web hits and the no-cache option. Keep time-stamped observations with source URLs alongside the report. Cite the page supporting each price. Archive retrieval may document general baggage rules, but never supplies a live quote.
