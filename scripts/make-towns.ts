import fs from "node:fs";
import path from "node:path";

// Rebuilds the list of towns that Places uses to name a spot, from GeoNames' cities15000.txt.
// Run: npx tsx scripts/make-towns.ts <path to cities15000.txt>

const source = process.argv[2];
if (!source) {
  console.error("Give the path to cities15000.txt, unpacked from https://download.geonames.org/export/dump/cities15000.zip");
  process.exit(1);
}

const GONE = new Set(["PPLH", "PPLQ", "PPLW"]);
const byCountry = new Map<string, { name: string; lat: number; lon: number }[]>();
let kept = 0;
let dropped = 0;

for (const line of fs.readFileSync(source, "utf8").split("\n")) {
  if (!line) continue;
  const cols = line.split("\t");
  const name = (cols[1] ?? "").normalize("NFC").trim();
  const lat = Number(cols[4]);
  const lon = Number(cols[5]);
  const country = cols[8] ?? "";
  const ok =
    cols.length === 19 &&
    name.length > 0 &&
    name.length <= 80 &&
    !/[\u0000-\u001f\u007f]/.test(name) &&
    /^[A-Z]{2}$/.test(country) &&
    cols[6] === "P" &&
    !GONE.has(cols[7]) &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180;
  if (!ok) {
    dropped++;
    continue;
  }
  const list = byCountry.get(country) ?? [];
  list.push({ name, lat: Math.round(lat * 1000), lon: Math.round(lon * 1000) });
  byCountry.set(country, list);
  kept++;
}

const escape = (text: string) => text.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
const rows: string[] = [];
for (const country of [...byCountry.keys()].sort()) {
  rows.push(`=${country}`);
  const towns = byCountry.get(country)!.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.lat - b.lat || a.lon - b.lon));
  for (const t of towns) rows.push(`${escape(t.name)}\t${t.lat}\t${t.lon}`);
}

const made = new Date().toISOString().slice(0, 10);
const out = [
  `// Towns over 15,000 people from GeoNames (geonames.org), CC BY 4.0. Made on ${made} by scripts/make-towns.ts; do not edit by hand.`,
  "// One line per town under its country: name, latitude and longitude in thousandths of a degree.",
  `export const TOWNS = \`${rows.join("\n")}\`;`,
  "",
].join("\n");

const target = path.join(import.meta.dirname, "..", "src", "lib", "towns-data.ts");
fs.writeFileSync(target, out);
console.log(`Kept ${kept} towns in ${byCountry.size} countries, left out ${dropped}. Wrote ${(Buffer.byteLength(out) / 1024).toFixed(0)} KB.`);
