/**
 * bake-vdem-ci.ts — credible-interval ingestion for V-Dem indices (SOW Phase 2.1).
 *
 * The WB WGI std-error series are no longer served by the v2 API, but V-Dem's
 * Country-Year Core release ships per-indicator credible intervals
 * (<col>_codelow / <col>_codehigh) right next to the point estimate. This
 * standalone bake streams the same zip the V-Dem adapter uses (no touching the
 * shared ingestion code), extracts estimate + CI bounds for the three V-Dem
 * indices Futuros publishes, and emits a compact dataset that powers genuine
 * uncertainty bands on /incertidumbre.
 *
 * Output: public/data/uncertainty/vdem-ci.json
 *   { generated_at, source, metrics:[{id,label_es,label_en,col}],
 *     countries:[iso], data:{ <id>:{ <iso>:[[year,est,lo,hi]] } } }
 *
 * Run: bun run scripts/bake-vdem-ci.ts
 */
import { inflateRawSync } from "node:zlib";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(ROOT, "public", "data", "uncertainty");
const OUT = path.join(OUT_DIR, "vdem-ci.json");

const URL = "https://www.v-dem.net/media/datasets/V-Dem-CY-Core-v16_csv.zip";
const OURS = new Set(["ARG","BLZ","BOL","BRA","CHL","COL","CRI","CUB","DOM","ECU","SLV","GTM","GUY","HTI","HND","JAM","MEX","NIC","PAN","PRY","PER","SUR","TTO","URY","VEN"]);

const METRICS = [
  { id: "vdem_electoral_democracy", col: "v2x_polyarchy", label_es: "Democracia electoral (poliarquía)", label_en: "Electoral democracy (polyarchy)" },
  { id: "vdem_liberal_democracy", col: "v2x_libdem", label_es: "Democracia liberal", label_en: "Liberal democracy" },
  { id: "vdem_rule_of_law", col: "v2x_rule", label_es: "Estado de derecho (V-Dem)", label_en: "Rule of law (V-Dem)" },
];
const MIN_YEAR = 1990;

function unzipFindCsv(buf: Buffer): Buffer | null {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  const cdCount = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < cdCount; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    if (name.toLowerCase().endsWith(".csv")) {
      if (buf.readUInt32LE(localOff) !== 0x04034b50) return null;
      const lhNameLen = buf.readUInt16LE(localOff + 26);
      const lhExtraLen = buf.readUInt16LE(localOff + 28);
      const dataStart = localOff + 30 + lhNameLen + lhExtraLen;
      const comp = buf.subarray(dataStart, dataStart + compSize);
      return method === 0 ? Buffer.from(comp) : method === 8 ? inflateRawSync(comp) : null;
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}
function extractCsvFields(line: string, wanted: Set<number>, maxIdx: number): Record<number, string> {
  const out: Record<number, string> = {};
  let field = "", inQ = false, idx = 0;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQ) {
      if (c === '"') { if (line[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ",") { if (wanted.has(idx)) out[idx] = field; field = ""; idx++; if (idx > maxIdx) return out; }
    else field += c;
  }
  if (wanted.has(idx)) out[idx] = field;
  return out;
}

async function main() {
  console.log("[vdem-ci] downloading V-Dem CY-Core zip…");
  const res = await fetch(URL, { signal: AbortSignal.timeout(180_000) });
  if (!res.ok) throw new Error(`download failed: ${res.status}`);
  const raw = Buffer.from(await res.arrayBuffer());
  console.log(`[vdem-ci] ${(raw.length / 1e6).toFixed(1)}MB zip; inflating…`);
  let csv = unzipFindCsv(raw);
  if (!csv) throw new Error("no CSV in zip");
  const text = csv.toString("utf8");
  csv = null;
  console.log(`[vdem-ci] CSV ${(text.length / 1e6).toFixed(0)}MB; parsing…`);

  const nl = text.indexOf("\n");
  const header = extractCsvFields(text.slice(0, nl), new Set(Array.from({ length: 4000 }, (_, i) => i)), 4000);
  const headerArr: string[] = [];
  for (const k of Object.keys(header)) headerArr[Number(k)] = header[Number(k)];
  const idxIso = headerArr.indexOf("country_text_id");
  const idxYear = headerArr.indexOf("year");
  const cols = METRICS.map((m) => ({
    m, est: headerArr.indexOf(m.col), lo: headerArr.indexOf(`${m.col}_codelow`), hi: headerArr.indexOf(`${m.col}_codehigh`),
  }));
  if (idxIso < 0 || idxYear < 0 || cols.some((c) => c.est < 0 || c.lo < 0 || c.hi < 0)) {
    throw new Error("missing columns: " + JSON.stringify(cols.map((c) => [c.m.col, c.est, c.lo, c.hi])));
  }
  const wanted = new Set<number>([idxIso, idxYear, ...cols.flatMap((c) => [c.est, c.lo, c.hi])]);
  const maxIdx = Math.max(...wanted);

  const data: Record<string, Record<string, [number, number, number, number][]>> = {};
  for (const m of METRICS) data[m.id] = {};
  const countries = new Set<string>();
  let pos = nl + 1;
  while (pos < text.length) {
    let end = text.indexOf("\n", pos); if (end < 0) end = text.length;
    const line = text.slice(pos, end); pos = end + 1;
    if (!line) continue;
    const f = extractCsvFields(line, wanted, maxIdx);
    const iso = (f[idxIso] ?? "").trim().toUpperCase();
    if (!OURS.has(iso)) continue;
    const year = parseInt(f[idxYear] ?? "", 10);
    if (!Number.isFinite(year) || year < MIN_YEAR) continue;
    for (const c of cols) {
      const e = Number(f[c.est]), lo = Number(f[c.lo]), hi = Number(f[c.hi]);
      if (![e, lo, hi].every(Number.isFinite)) continue;
      countries.add(iso);
      (data[c.m.id][iso] ||= []).push([year, Math.round(e * 1000) / 1000, Math.round(lo * 1000) / 1000, Math.round(hi * 1000) / 1000]);
    }
  }
  for (const m of METRICS) for (const iso of Object.keys(data[m.id])) data[m.id][iso].sort((a, b) => a[0] - b[0]);

  const out = {
    generated_at: new Date().toISOString().slice(0, 10),
    source: "V-Dem — Varieties of Democracy (CY-Core v16)",
    source_url: "https://www.v-dem.net/data/the-v-dem-dataset/",
    note: "Point estimate with V-Dem's measurement-model credible interval (codelow–codehigh). Bands reflect genuine measurement uncertainty, not synthetic.",
    metrics: METRICS,
    countries: [...countries].sort(),
    data,
  };
  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(OUT, JSON.stringify(out) + "\n");
  const pts = METRICS.reduce((a, m) => a + Object.values(data[m.id]).reduce((x, s) => x + s.length, 0), 0);
  console.log(`[vdem-ci] ${out.countries.length} countries · ${pts} points → ${path.relative(ROOT, OUT)}`);
}

main().catch((e) => { console.error("[vdem-ci]", e.message); process.exit(1); });
