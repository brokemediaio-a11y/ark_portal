import airportNames from "@/config/airport-names.json";
import airportTimezones from "@/config/airport-timezones.json";

/**
 * Finds an airport's time zone from its printed name when the document prints no IATA code
 * ("Dubai International Airport T2", "Kansai International Airport"). Used only for timing:
 * the printed name stays what the customer sees, and a resolved code is never shown.
 *
 * A name resolves only when every airport it can mean shares one time zone. "Osaka" (KIX, ITM)
 * resolves to Asia/Tokyo; "Paris" (France and Texas) does not resolve at all.
 */

const zones: Record<string, string> = airportTimezones;
const names: Record<string, string[]> = airportNames;

/** Words that say "airport" in many languages and add nothing to identify one. */
const GENERIC = new Set([
  "airport", "airports", "international", "intl", "int", "internacional", "internazionale", "internationale", "internasional",
  "aeroport", "aeroporto", "aeropuerto", "aerodrome", "aerodromo", "flughafen", "lufthavn", "flygplats", "lentoasema",
  "havalimani", "airfield", "the",
]);

/** "Shanghai Pudong International Airport T1" → "shanghai pudong". Empty when nothing identifying is left. */
export function airportNameKey(name: string | null | undefined): string {
  if (!name) return "";
  const tokens = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  const kept: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    // "Terminal 2", "Terminal T3", "T1": the terminal is not part of the airport's name.
    if (token === "terminal") { if (i + 1 < tokens.length && tokens[i + 1].length <= 3) i++; continue; }
    if (/^t\d{1,2}[a-z]?$/.test(token)) continue;
    if (!GENERIC.has(token)) kept.push(token);
  }
  return kept.join(" ");
}

interface Entry { codes: Set<string>; zones: Set<string> }
/** Airport names ("kansai", "osaka kansai") and city names ("osaka"), kept apart so a match says which one it is. */
let index: { airports: Map<string, Entry>; cities: Map<string, Entry> } | null = null;

function buildIndex() {
  const airports = new Map<string, Entry>();
  const cities = new Map<string, Entry>();
  const add = (map: Map<string, Entry>, key: string, code: string, zone: string) => {
    if (key.length < 3) return;
    const entry = map.get(key) ?? { codes: new Set<string>(), zones: new Set<string>() };
    entry.codes.add(code);
    entry.zones.add(zone);
    map.set(key, entry);
  };
  for (const [code, [name, city]] of Object.entries(names)) {
    const zone = zones[code];
    if (!zone || !name) continue;
    const nameKey = airportNameKey(name);
    const cityKey = airportNameKey(city);
    add(airports, nameKey, code, zone);
    // "Osaka Kansai" and "Kansai Osaka" when the name doesn't already contain the city.
    if (nameKey && cityKey && !nameKey.includes(cityKey)) {
      add(airports, `${cityKey} ${nameKey}`, code, zone);
      add(airports, `${nameKey} ${cityKey}`, code, zone);
    }
    add(cities, cityKey, code, zone);
  }
  return { airports, cities };
}

export interface ResolvedAirport {
  /** IANA time zone, e.g. "Asia/Dubai". */
  zone: string;
  /** IATA code when the name identifies exactly one airport; null for a city with several airports. */
  code: string | null;
  /** The city the airport serves, e.g. "Osaka" for Kansai International Airport; null when not known. */
  city: string | null;
}

/** Where the source names a district or suburb rather than the city a traveller would name. */
const CITY_OVERRIDES: Record<string, string> = { IST: "Istanbul", IAD: "Washington", FRA: "Frankfurt", DWC: "Dubai" };

/** The city an airport serves, for wording such as "Stay in Osaka". */
export function cityOfCode(code: string | null | undefined): string | null {
  const key = code?.toUpperCase();
  if (!key) return null;
  return CITY_OVERRIDES[key] ?? names[key]?.[1] ?? null;
}

/** Keys to try, most specific first: the whole name, the part before a comma or bracket, then with trailing terminal letters removed. */
function candidateKeys(name: string): string[] {
  const parts = [name, name.split(/[,(]/)[0]];
  const keys: string[] = [];
  for (const part of parts) {
    const tokens = airportNameKey(part).split(" ").filter(Boolean);
    // A stray terminal mark left on the name ("Kabul International Airport I") is dropped one token at a time.
    while (tokens.length) {
      keys.push(tokens.join(" "));
      const last = tokens[tokens.length - 1];
      if (tokens.length > 1 && (last.length <= 2 || /^\d+$/.test(last))) tokens.pop();
      else break;
    }
  }
  return [...new Set(keys)];
}

/** The airport a printed name refers to, or null when the name is unknown or could mean airports in different time zones. */
export function resolveAirportName(name: string | null | undefined): ResolvedAirport | null {
  if (!name?.trim()) return null;
  index ??= buildIndex();
  for (const key of candidateKeys(name)) {
    const airport = index.airports.get(key);
    const city = index.cities.get(key);
    if (!airport && !city) continue;
    // The most specific key decides, and it must mean one time zone whether read as an airport's name or a city's:
    // "London" is an airport in Ontario and a city in England, so it is never guessed.
    const zonesMeant = new Set([...(airport?.zones ?? []), ...(city?.zones ?? [])]);
    if (zonesMeant.size !== 1) return null;
    const [zone] = zonesMeant;
    // An airport's own name identifies it; a city with several airports gives only the time zone.
    const codes = (airport ?? city)!.codes;
    const code = codes.size === 1 ? [...codes][0] : null;
    // A city key names the city directly; an airport key gives its airport's city.
    const cityName = code ? cityOfCode(code) : city ? cityOfCode([...city.codes][0]) : null;
    return { zone, code, city: cityName };
  }
  return null;
}

/** A printed code wins; the name is the fallback when no code is printed or the code is unknown. */
export function resolveAirport(code: string | null | undefined, name: string | null | undefined): ResolvedAirport | null {
  const printed = code?.trim().toUpperCase();
  if (printed && zones[printed]) return { zone: zones[printed], code: printed, city: cityOfCode(printed) };
  return resolveAirportName(name);
}

export const zoneOfCode = (code: string | null | undefined): string | null => (code ? zones[code.toUpperCase()] ?? null : null);
