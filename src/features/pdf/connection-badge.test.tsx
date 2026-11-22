import { beforeAll, describe, expect, it } from "vitest";
import { resolve } from "node:path";
import { renderToBuffer } from "@react-pdf/renderer";
import { getDocumentProxy } from "unpdf";
import { createEmptyTicket } from "@/features/ticket/factory";
import { buildCustomerTicket } from "@/features/ticket/ticket-view";
import { registerPdfFonts } from "./brand-frame";
import { MOBILE_PADDING_X } from "./layout";
import { TicketDocument } from "./ticket-document";

beforeAll(() => registerPdfFonts(resolve("public/fonts/Vazirmatn-Bold.ttf")));

/** The connection label's font size: no other text on the ticket uses it. */
const LABEL_SIZE = 5.5;
/** The nearest a badge's text may come to the page's content edge: shortest dotted line, badge margin and padding. */
const BADGE_INSET = 12 + 6 + 8;

const leg = (origin: [string | null, string], destination: [string | null, string], departure: string, arrival: string) => ({
  originCode: origin[0], originName: origin[1], destinationCode: destination[0], destinationName: destination[1],
  departureDate: departure.slice(0, 10), departureTime: departure.slice(11), arrivalDate: arrival.slice(0, 10), arrivalTime: arrival.slice(11),
  airlineName: "Pegasus Airline", airlineCode: "PC", flightNumber: "PC 1011", cabin: "Economy",
});

describe("connection badges", () => {
  for (const layout of ["mobile", "desktop"] as const) {
    it(`${layout}: long connection labels wrap inside their badge`, async () => {
      const ticket = createEmptyTicket();
      ticket.bookingReference = "PNR001";
      ticket.segments = [
        leg(["KBL", "Kabul International Apt"], ["SAW", "Istanbul Sabiha Gokcen Apt"], "2026-12-05T21:30", "2026-12-06T02:30"),
        leg(["SAW", "Istanbul Sabiha Gokcen Apt"], ["IKA", "Tehran Imam Khomeini International Airport Terminal Domestic Arrivals"], "2026-12-06T08:10", "2026-12-06T12:00"),
        leg(["IKA", "Tehran Imam Khomeini International Airport Terminal Domestic Arrivals"], [null, "Dubai International Airport"], "2026-12-06T15:00", "2026-12-06T17:00"),
        leg([null, "Dubai International Airport"], [null, "Kansai International Airport"], "2026-12-07T03:05", "2026-12-07T17:05"),
      ].map((s, i) => ({ ...ticket.segments[0], ...s, id: `flight-${i}` }));

      const buffer = await renderToBuffer(<TicketDocument ticket={buildCustomerTicket(ticket)} logoSrc={resolve("public/brand/ark-logo-white.png")} layout={layout} />);
      const pdf = await getDocumentProxy(new Uint8Array(buffer));
      let labels = 0;
      for (let p = 1; p <= pdf.numPages; p++) {
        const page = await pdf.getPage(p);
        const { width } = page.getViewport({ scale: 1 });
        const padding = layout === "mobile" ? MOBILE_PADDING_X : 40;
        const items = (await page.getTextContent()).items.filter((item) => "str" in item && item.str.trim() && Math.abs(item.transform[0] - LABEL_SIZE) < 0.05);
        for (const item of items) {
          if (!("str" in item)) continue;
          labels++;
          expect(item.transform[4] + item.width, item.str).toBeLessThanOrEqual(width - padding - BADGE_INSET + 0.5);
          expect(item.transform[4], item.str).toBeGreaterThanOrEqual(padding + BADGE_INSET - 0.5);
        }
      }
      expect(labels).toBeGreaterThan(0);
    });
  }
});
