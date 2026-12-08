import { httpGet } from "./engine.js";

const DIRECTORY = "https://raw.githubusercontent.com/jpatokal/openflights/master/data/airports.dat";

export function nearbyAirports(csv: string, codes: string[]) {
  // OpenFlights airports.dat is one quoted CSV record per line. Only the
  // name, city, country, IATA code and coordinates are needed here.
  const airports: { code: string; name?: string; city?: string; country?: string; lat: number; lon: number }[] = [];
  for (const line of csv.split("\n")) {
    const cells = [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => (m[1] ?? m[2] ?? "").replaceAll('""', '"'));
    const [, name, city, country, code, , latitude, longitude] = cells;
    if (!code || !/^[A-Z]{3}$/.test(code) || !latitude || !longitude || cells[12] !== "airport") continue;
    const lat = Number(latitude);
    const lon = Number(longitude);
    if (Number.isFinite(lat) && Number.isFinite(lon)) airports.push({ code, name, city, country, lat, lon });
  }
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  return codes.map((code) => {
    const origin = airports.find((a) => a.code === code);
    if (!origin) return { code, unavailable: "Airport missing from directory" };
    const nearby = [];
    for (const a of airports) {
      if (a.code === code) continue;
      const h =
        Math.sin(radians(a.lat - origin.lat) / 2) ** 2 +
        Math.cos(radians(origin.lat)) * Math.cos(radians(a.lat)) * Math.sin(radians(a.lon - origin.lon) / 2) ** 2;
      const km = 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
      const sameCity = Boolean(a.city && a.city === origin.city && a.country === origin.country);
      if (km <= 100 || sameCity) nearby.push({ code: a.code, name: a.name, city: a.city, sameCity, distanceKm: Math.round(km) });
    }
    return { code, nearby: nearby.sort((a, b) => a.distanceKm - b.distanceKm) };
  });
}

export async function lookupNearbyAirports(codes: string[]) {
  const result = await httpGet(DIRECTORY, { timeoutMs: 8000, maxBytes: 2_000_000, retries: 0 });
  const source = "https://openflights.org/data.php";
  if (!result.ok || result.truncated) return { source, unavailable: "Airport directory unavailable" };
  return { source, airports: nearbyAirports(result.body, codes) };
}
