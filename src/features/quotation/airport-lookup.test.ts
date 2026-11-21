import { describe, expect, it } from "vitest";
import { createEmptySegment } from "./factory";
import { airportNameKey, resolveAirport, resolveAirportName } from "./airport-lookup";
import { connectionBetween, flightDuration } from "./journey-timing";
import { createEmptyTicket } from "@/features/ticket/factory";
import { buildCustomerTicket } from "@/features/ticket/ticket-view";

/** A flight printed with airport names only, as some suppliers' itineraries are. */
const named = (origin: string, destination: string, departure: string, arrival: string) => ({
  ...createEmptySegment(), originName: origin, destinationName: destination,
  departureDate: departure.slice(0, 10), departureTime: departure.slice(11),
  arrivalDate: arrival.slice(0, 10), arrivalTime: arrival.slice(11),
});

/** Booking 1688903602783873: Kabul – Dubai – Osaka, then Osaka – Shanghai – Stockholm. No IATA codes are printed. */
const namesOnlyJourney = () => [
  named("Kabul International Airport", "Dubai International Airport", "2026-12-21T09:15", "2026-12-21T12:25"),
  named("Dubai International Airport", "Kansai International Airport", "2026-12-22T03:05", "2026-12-22T17:05"),
  named("Kansai International Airport", "Shanghai Pudong International Airport", "2027-01-01T14:20", "2027-01-01T16:10"),
  named("Shanghai Pudong International Airport", "Stockholm Arlanda Airport", "2027-01-02T13:20", "2027-01-02T18:00"),
];

describe("airport names", () => {
  it("ignores terminals and generic airport words", () => {
    expect(airportNameKey("Dubai International Airport T2")).toBe("dubai");
    expect(airportNameKey("Shanghai Pudong International Airport, Terminal 1")).toBe("shanghai pudong");
    expect(airportNameKey("Stockholm-Arlanda Airport")).toBe("stockholm arlanda");
    expect(airportNameKey("Aéroport de Paris-Charles de Gaulle")).toBe("de paris charles de gaulle");
    expect(airportNameKey("International Airport")).toBe("");
  });

  it("resolves the airports printed on name-only itineraries", () => {
    expect(resolveAirportName("Kabul International Airport")).toEqual({ zone: "Asia/Kabul", code: "KBL", city: "Kabul" });
    expect(resolveAirportName("Kabul International Airport I")).toEqual({ zone: "Asia/Kabul", code: "KBL", city: "Kabul" });
    expect(resolveAirportName("Dubai International Airport T3")).toEqual({ zone: "Asia/Dubai", code: "DXB", city: "Dubai" });
    expect(resolveAirportName("Kansai International Airport")).toEqual({ zone: "Asia/Tokyo", code: "KIX", city: "Osaka" });
    expect(resolveAirportName("Osaka Kansai")).toEqual({ zone: "Asia/Tokyo", code: "KIX", city: "Osaka" });
    expect(resolveAirportName("Shanghai Pudong International Airport")).toEqual({ zone: "Asia/Shanghai", code: "PVG", city: "Shanghai" });
    expect(resolveAirportName("STOCKHOLM ARLANDA, SWEDEN")).toEqual({ zone: "Europe/Stockholm", code: "ARN", city: "Stockholm" });
  });

  it("resolves a city with several airports to its time zone but not to one airport", () => {
    expect(resolveAirportName("Stockholm")).toEqual({ zone: "Europe/Stockholm", code: null, city: "Stockholm" });
  });

  it("names the city a traveller would use, correcting districts in the source data", () => {
    expect(resolveAirport("IST", null)?.city).toBe("Istanbul");
    expect(resolveAirport("IAD", null)?.city).toBe("Washington");
  });

  it("does not guess a name that could mean airports in different time zones, or an unknown one", () => {
    expect(resolveAirportName("Paris")).toBeNull();
    // London, England and London, Ontario.
    expect(resolveAirportName("London")).toBeNull();
    expect(resolveAirportName("Nowhere Field")).toBeNull();
    expect(resolveAirportName("")).toBeNull();
  });

  it("prefers a printed code over the name", () => {
    expect(resolveAirport("DOH", "Dubai International Airport")).toEqual({ zone: "Asia/Qatar", code: "DOH", city: "Doha" });
    expect(resolveAirport("XXX", "Dubai International Airport")).toEqual({ zone: "Asia/Dubai", code: "DXB", city: "Dubai" });
  });
});

describe("timing on itineraries that print only airport names", () => {
  it("calculates every flight's duration from the airports' time zones", () => {
    // Kabul is UTC+4:30, Dubai +4, Osaka +9, Shanghai +8, Stockholm +1 in winter.
    expect(namesOnlyJourney().map(flightDuration)).toEqual(["3h 40m", "9h", "2h 50m", "11h 40m"]);
  });

  it("calculates connection times, matching what the supplier printed", () => {
    const legs = namesOnlyJourney();
    // Printed: "Transfer: Dubai | Dubai International Airport T3 | 14hr 40mins".
    expect(connectionBetween(legs[0], legs[1])).toMatchObject({ kind: "layover", location: "Dubai International Airport", duration: "14h 40m" });
    // His time in Osaka between the outbound and return journeys: worded by city, not airport.
    expect(connectionBetween(legs[1], legs[2])).toMatchObject({ kind: "stay", duration: "9d 21h 15m", city: "Osaka" });
    // Printed: "Transfer: Shanghai | Shanghai Pudong International Airport T1 | 21hr 10mins".
    expect(connectionBetween(legs[2], legs[3])).toMatchObject({ kind: "layover", location: "Shanghai Pudong International Airport", duration: "21h 10m" });
  });

  it("treats the same airport printed with different terminals or wording as one airport", () => {
    const legs = namesOnlyJourney();
    const next = { ...legs[1], originName: "Dubai International Airport T3" };
    expect(connectionBetween({ ...legs[0], destinationName: "Dubai International Airport T2" }, next)).toMatchObject({ kind: "layover", duration: "14h 40m" });
  });

  it("matches a printed code on one side with a printed name on the other", () => {
    const legs = namesOnlyJourney();
    expect(connectionBetween({ ...legs[0], destinationCode: "DXB" }, legs[1])).toMatchObject({ kind: "layover", duration: "14h 40m" });
  });

  it("shows a change of airport with the time between the flights", () => {
    const arrive = named("Kabul International Airport", "Shanghai Pudong International Airport", "2027-01-01T08:00", "2027-01-01T16:10");
    const leave = named("Shanghai Hongqiao International Airport", "Kansai International Airport", "2027-01-01T20:10", "2027-01-01T23:30");
    expect(connectionBetween(arrive, leave)).toMatchObject({ kind: "transfer", location: "Shanghai Pudong International Airport – Shanghai Hongqiao International Airport", duration: "4h" });
  });

  it("still leaves timing empty when an airport can't be identified", () => {
    const legs = namesOnlyJourney();
    expect(flightDuration({ ...legs[0], originName: "Nowhere Field" })).toBeNull();
    expect(connectionBetween({ ...legs[0], destinationName: "Nowhere Field" }, { ...legs[1], originName: "Nowhere Field" })).toMatchObject({ kind: "unknown", duration: null });
  });

  it("puts the calculated values on the customer e-ticket", () => {
    const ticket = createEmptyTicket();
    ticket.segments = namesOnlyJourney().map(leg => ({ ...ticket.segments[0], ...leg }));
    const view = buildCustomerTicket(ticket);
    expect(view.segments.map(leg => leg.duration)).toEqual(["3h 40m", "9h", "2h 50m", "11h 40m"]);
    expect(view.segments.map(leg => leg.connectionBefore?.duration ?? null)).toEqual([null, "14h 40m", "9d 21h 15m", "21h 10m"]);
  });
});
