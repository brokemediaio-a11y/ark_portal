import type { FlightSegment } from "./schema";
import { airportNameKey, resolveAirport, zoneOfCode } from "./airport-lookup";

const formatters = new Map<string, Intl.DateTimeFormat>();

function localStamp(date: string | null, time: string | null): number | null {
  if (!date || !time || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{1,2}:\d{2}$/.test(time.trim())) return null;
  const clock = time.trim().padStart(5, "0");
  const stamp = Date.parse(`${date}T${clock}:00Z`);
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 16) === `${date}T${clock}` ? stamp : null;
}

/** Resolve a wall-clock time in an IANA zone only when it identifies one UTC instant. */
export function zonedInstant(zone: string | null, date: string | null, time: string | null): number | null {
  const wall = localStamp(date, time);
  if (wall === null || !zone) return null;
  try {
    let formatter = formatters.get(zone);
    if (!formatter) {
      formatter = new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
      formatters.set(zone, formatter);
    }
    const wallAt = (instant: number) => {
      const parts = Object.fromEntries(formatter.formatToParts(instant).map(part => [part.type, part.value]));
      return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
    };
    // Probe both sides of offset changes. Ambiguous DST folds and missing DST hours
    // must not silently choose a duration; staff can enter the printed duration.
    const offsets = new Set([-36, -12, 0, 12, 36].map(hours => { const probe = wall + hours * 3600_000; return wallAt(probe) - probe; }));
    const matches = [...offsets].map(offset => wall - offset).filter(instant => wallAt(instant) === wall);
    return matches.length === 1 ? matches[0] : null;
  } catch { return null; }
}

/** Resolve an airport-local timestamp (by IATA code) only when it identifies one UTC instant. */
export function airportInstant(code: string | null, date: string | null, time: string | null): number | null {
  return zonedInstant(zoneOfCode(code), date, time);
}

/**
 * The instant of a local time at an airport known by its printed code or, when the supplier prints only
 * the airport's name ("Dubai International Airport T2"), by that name.
 */
export function placeInstant(code: string | null, name: string | null, date: string | null, time: string | null): number | null {
  return zonedInstant(resolveAirport(code, name)?.zone ?? null, date, time);
}

export function elapsedLabel(minutes: number): string {
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes % 1440 / 60);
  const remainder = minutes % 60;
  return [days ? `${days}d` : "", hours ? `${hours}h` : "", remainder ? `${remainder}m` : ""].filter(Boolean).join(" ") || "0m";
}

/** A printed/provider duration always wins. Airport-local clocks cannot be subtracted directly. */
export function flightDuration(segment: FlightSegment): string | null {
  if (segment.duration?.trim()) return segment.duration;
  const departure = placeInstant(segment.originCode, segment.originName, segment.departureDate, segment.departureTime);
  const arrival = placeInstant(segment.destinationCode, segment.destinationName, segment.arrivalDate, segment.arrivalTime);
  if (departure === null || arrival === null) return null;
  const minutes = Math.round((arrival - departure) / 60_000);
  return minutes > 0 && minutes <= 48 * 60 ? elapsedLabel(minutes) : null;
}

export interface FlightConnection {
  kind: "layover" | "stay" | "transfer" | "unknown" | "invalid";
  location: string | null;
  duration: string | null;
  /** The city of the connecting airport ("Osaka"), so a stay reads "Stay in Osaka" rather than naming an airport. */
  city?: string | null;
}

/** Code, or the printed name up to its first comma. */
const shortPlace = (code: string | null, name: string | null) => code ?? name?.split(",")[0].trim() ?? null;

/**
 * Whether the flight lands and the next one leaves at the same airport: true, false, or null when it
 * can't be told (names that don't identify one airport). Printed codes decide first, then codes the
 * printed names identify, then the names themselves with terminals and words like "International" ignored.
 */
function sameAirport(previous: FlightSegment, next: FlightSegment): boolean | null {
  if (previous.destinationCode && next.originCode) return previous.destinationCode.toUpperCase() === next.originCode.toUpperCase();
  const arrivedAt = resolveAirport(previous.destinationCode, previous.destinationName)?.code;
  const leavesFrom = resolveAirport(next.originCode, next.originName)?.code;
  if (arrivedAt && leavesFrom) return arrivedAt === leavesFrom;
  const a = airportNameKey(previous.destinationName);
  const b = airportNameKey(next.originName);
  if (a && b && a === b) return true;
  return null;
}

export function connectionBetween(previous: FlightSegment, next: FlightSegment): FlightConnection {
  const code = previous.destinationCode;
  const name = previous.destinationName;
  const location = name && code ? `${name} (${code})` : name || code;
  if (!(code || name) || !(next.originCode || next.originName)) return { kind: "unknown", location: null, duration: null };

  const arrival = placeInstant(code, name, previous.arrivalDate, previous.arrivalTime);
  const departure = placeInstant(next.originCode, next.originName, next.departureDate, next.departureTime);
  const minutes = arrival !== null && departure !== null ? Math.round((departure - arrival) / 60_000) : null;

  if (sameAirport(previous, next) === false) {
    // A change of airport: the time between flights is still worth showing when both clocks are known.
    const transfer = `${shortPlace(code, name)} – ${shortPlace(next.originCode, next.originName)}`;
    return { kind: "transfer", location: transfer, duration: minutes !== null && minutes > 0 ? elapsedLabel(minutes) : null };
  }
  if (minutes === null) return { kind: "unknown", location, duration: null };
  if (minutes <= 0) return { kind: "invalid", location, duration: null };
  if (minutes >= 1440) return { kind: "stay", location, duration: elapsedLabel(minutes), city: resolveAirport(code, name)?.city ?? null };
  return { kind: "layover", location, duration: elapsedLabel(minutes) };
}
