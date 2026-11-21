#!/usr/bin/env node
/**
 * Rebuilds src/config/airport-names.json (IATA code → [airport name, city]) from the mwgg/Airports
 * snapshot that src/config/airport-timezones.json comes from. Only codes that have a time zone there
 * are kept, so both files always describe the same airports.
 *
 *   curl -sSLo /tmp/airports.json https://raw.githubusercontent.com/mwgg/Airports/master/airports.json
 *   node scripts/build-airport-names.mjs /tmp/airports.json
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const source = process.argv[2];
if (!source) {
  console.error("Usage: node scripts/build-airport-names.mjs <path to mwgg airports.json>");
  process.exit(1);
}
const config = (file) => fileURLToPath(new URL(`../src/config/${file}`, import.meta.url));
const airports = JSON.parse(readFileSync(source, "utf8"));
const zones = JSON.parse(readFileSync(config("airport-timezones.json"), "utf8"));

const out = {};
for (const airport of Object.values(airports)) {
  const code = String(airport.iata ?? "").trim().toUpperCase();
  const name = String(airport.name ?? "").trim();
  const city = String(airport.city ?? "").trim();
  if (code.length !== 3 || !zones[code] || !name || out[code]) continue;
  out[code] = city && city.toLowerCase() !== name.toLowerCase() ? [name, city] : [name];
}
const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
const body = JSON.stringify(sorted).replaceAll('],"', '],\n"');
writeFileSync(config("airport-names.json"), `${body}\n`);
console.log(`Wrote ${Object.keys(sorted).length} airports.`);
