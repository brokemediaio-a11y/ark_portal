# Airport time zones

`airport-timezones.json` contains only IATA → IANA time-zone mappings from https://github.com/mwgg/Airports (`airports.json`), downloaded 2026-11-09. MIT license: `airport-timezones.LICENSE`.

Source SHA-256: `a7754cbe722ea21f0f9ab1ef07f4f07ee1e85b9cc99191ebde0b49fabb3c149a`.

Empty codes/time zones and codes assigned to conflicting time zones are omitted. This is a local data snapshot; PDF rendering makes no external requests for timing calculations. The runtime’s IANA time-zone rules determine date-specific offsets and daylight saving time. Refresh the source periodically and retain the license. Unknown airports and ambiguous/nonexistent local timestamps do not produce inferred durations. Printed or flight-provider durations take precedence.

## Airport names

`airport-names.json` maps the same IATA codes to `[airport name, city]` from the same source snapshot (same SHA-256, same MIT license). It lets flight and connection times be calculated when a supplier prints only airport names ("Dubai International Airport T2") and no codes. It is used only for timing (`src/features/quotation/airport-lookup.ts`); printed names are still what the PDF shows, and a code found from a name is never printed.

A name resolves only when every airport it can mean, read as an airport name or a city, shares one time zone ("Osaka" resolves; "London", which is also in Ontario, and "Paris", also in Texas, do not). Terminal marks and words like "International" or "Airport" are ignored.

Regenerate both files from the same download: `node scripts/build-airport-names.mjs /path/to/airports.json`.
