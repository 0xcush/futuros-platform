/**
 * DesInventar (UNDRR/Sendai) — national disaster-event inventories, LAC.
 *
 * Verified live 2026-08-24 against www.desinventar.net (keyless bulk export):
 *   GET /DesInventar/download/DI_export_{iso3_lowercase}.zip
 *   → 200 for 22 of the 25 Futuros geos: mex col chl per arg ecu ury bol pry
 *     pan cri gtm hnd slv nic dom hti jam tto guy blz ven.
 *   → 404 for bra, cub, sur — those three national committees have no
 *     DesInventar profile published. Omitted honestly, never imputed.
 *
 * Each ZIP bundles one large per-country XML (uncompressed size ranges from a
 * few MB to ~300+MB — MEX's export alone is 312MB) alongside unrelated
 * shapefile members (region boundaries). The XML's <fichas><TR>...</TR>
 * </fichas> block holds one record per reported disaster event, each tagged
 * <fechano>YYYY</fechano>. Rather than fully inflating the XML into memory
 * (risking OOM on the largest countries, e.g. PAN/HND ZIPs alone are
 * 50+MB), this adapter walks the ZIP's central directory to find the raw
 * compressed bytes of the XML member, then pipes them through a raw-deflate
 * zlib stream and scans each decoded chunk for `<fechano>` tags with a small
 * bounded carry-over buffer — so peak memory is roughly the ZIP's compressed
 * size, never the decompressed XML size.
 *
 * Aggregation: the count of `<fechano>` occurrences per calendar year is the
 * country's annual reported-disaster-event count (a standard Sendai-
 * monitoring proxy — DesInventar is UNDRR's reference LAC disaster database).
 * Years are bounded to [1900, current year]; every national inventory has a
 * handful of malformed entries (a transposed digit like "201" for 2010, or
 * "2104" for 2014) — these are excluded, never repaired or imputed, per the
 * ingestion honesty contract.
 *
 * Every national inventory here stops years before "today" — DesInventar is
 * a historical disaster-loss database, not a live feed; the most recent
 * <fechano> across the 22 covered countries is in the low-to-mid 2010s. This
 * is the actual state of the source, not a parsing gap.
 *
 * Licence: DesInventar/Sendai is UNDRR open data. Redistribute: true.
 */
import { createInflateRaw } from "node:zlib";
import {
  ISO3_COUNTRIES,
  type Adapter,
  type IndicatorData,
  type SeriesPoint,
  fetchBuffer,
  toSeries,
} from "../../lib";

const DI_BASE = "https://www.desinventar.net/DesInventar/download";

/** 404 for bra/cub/sur as of the 2026-08-24 probe — omitted, not imputed. */
const COVERED = new Set<string>([
  "MEX", "COL", "CHL", "PER", "ARG", "ECU", "URY", "BOL", "PRY", "PAN",
  "CRI", "GTM", "HND", "SLV", "NIC", "DOM", "HTI", "JAM", "TTO", "GUY",
  "BLZ", "VEN",
]);

const YEAR_MIN = 1900;
const THIS_YEAR = new Date().getUTCFullYear();

function slug(iso3: string): string {
  return iso3.toLowerCase();
}

/**
 * Citation URL. Covered countries keep the ZIP export (the file the series
 * is counted from). Brazil has a live country profile but no published
 * export: DI_export_bra.zip is 404 (2026-08-24 and again 2026-10-16) while
 * profiletab.jsp?countrycode=bra is 200. The LATAM aggregate is baked with
 * source_url("BRA"), so that stand-in must be the profile, not the missing zip.
 */
function deepLink(iso3: string): string {
  const s = slug(iso3);
  if (!COVERED.has(iso3)) {
    return `https://www.desinventar.net/DesInventar/profiletab.jsp?countrycode=${s}`;
  }
  return `${DI_BASE}/DI_export_${s}.zip`;
}

/**
 * Locate one ZIP member's raw compressed bytes via the central directory —
 * no external dependency, mirrors `unzipFindCsv` in ../../lib but returns the
 * still-compressed bytes (and method) instead of eagerly inflating, so the
 * caller can stream-decompress instead of materializing the full output.
 */
function findZipMemberRaw(
  buf: Buffer,
  match: (name: string) => boolean,
): { method: number; comp: Buffer } | null {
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
    if (match(name)) {
      if (buf.readUInt32LE(localOff) !== 0x04034b50) return null;
      const lhNameLen = buf.readUInt16LE(localOff + 26);
      const lhExtraLen = buf.readUInt16LE(localOff + 28);
      const dataStart = localOff + 30 + lhNameLen + lhExtraLen;
      return { method, comp: buf.subarray(dataStart, dataStart + compSize) };
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

// Case-insensitive: most exports use lowercase tags but at least one (HTI)
// uses uppercase `<FECHANO>` — same DesInventar schema, different casing.
const FECHANO_RE = /<fechano>(\d{0,4})<\/fechano>/gi;

/**
 * Stream-count `<fechano>YYYY</fechano>` occurrences by year without ever
 * materializing the fully-inflated XML in one buffer/string. Decoding each
 * chunk as latin1 (a straight byte↔char mapping) means a multi-byte UTF-8
 * character split across a chunk boundary can never corrupt the ASCII tags
 * we're matching. `carry` keeps the tail of the previous chunk (these tags
 * are ≤30 chars; 64 is generous headroom) so a tag split across a chunk
 * boundary is scanned exactly once, never missed or double-counted.
 */
async function countFechanoYears(
  comp: Buffer,
  method: number,
): Promise<Map<number, number>> {
  const yearCounts = new Map<number, number>();
  let carry = "";

  function scan(chunkStr: string): void {
    const text = carry + chunkStr;
    let lastIndex = 0;
    let m: RegExpExecArray | null;
    FECHANO_RE.lastIndex = 0;
    while ((m = FECHANO_RE.exec(text))) {
      lastIndex = m.index + m[0].length;
      if (m[1]) {
        const y = parseInt(m[1], 10);
        if (Number.isFinite(y) && y >= YEAR_MIN && y <= THIS_YEAR) {
          yearCounts.set(y, (yearCounts.get(y) ?? 0) + 1);
        }
      }
    }
    carry = text.slice(Math.max(lastIndex, text.length - 64));
  }

  if (method === 0) {
    scan(comp.toString("latin1"));
    return yearCounts;
  }
  if (method !== 8) return yearCounts; // unsupported compression — honest no-op

  await new Promise<void>((resolve, reject) => {
    const inflater = createInflateRaw();
    inflater.on("data", (chunk: Buffer) => scan(chunk.toString("latin1")));
    inflater.on("end", resolve);
    inflater.on("error", reject);
    inflater.end(comp);
  });
  return yearCounts;
}

export const adapterDesInventarSendai: Adapter = {
  name: "DesInventar Sendai national disaster inventories",
  run: async () => {
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const iso3 of ISO3_COUNTRIES as readonly string[]) {
      if (!COVERED.has(iso3)) continue;
      const url = deepLink(iso3);
      const ab = await fetchBuffer(url, { timeoutMs: 180_000 });
      if (!ab) {
        console.warn(`  [DesInventar] ${iso3}: fetch failed — skipped`);
        continue;
      }
      const buf = Buffer.from(ab);
      const member = findZipMemberRaw(buf, (n) => n.toLowerCase().endsWith(".xml"));
      if (!member) {
        console.warn(`  [DesInventar] ${iso3}: no XML member found — skipped`);
        continue;
      }
      let yearCounts: Map<number, number>;
      try {
        yearCounts = await countFechanoYears(member.comp, member.method);
      } catch (e) {
        console.warn(`  [DesInventar] ${iso3}: inflate failed — ${(e as Error).message}`);
        continue;
      }
      const series = toSeries(
        [...yearCounts.entries()].map(([year, value]) => ({ year, value })),
      );
      if (series.length >= 2) byCountry.set(iso3, series);
      else console.warn(`  [DesInventar] ${iso3}: fewer than 2 years of counts — skipped`);
    }
    if (byCountry.size < 8) {
      console.warn(`  [DesInventar] only ${byCountry.size} countries — skipped`);
      return [];
    }
    const out: IndicatorData[] = [
      {
        spec: {
          id: "desinventar_disaster_events",
          label_es: "Eventos de desastre reportados (inventario nacional)",
          label_en: "Reported disaster events (national inventory)",
          unit: "eventos/año",
          good_direction: "down",
          pillars: ["medio-ambiente-clima", "seguridad"],
          source_key: "DESINVENTAR",
          source_name: "DesInventar · inventario nacional de desastres (UNDRR/Sendai)",
          citation_prefix: "desinventar-events",
          source_url: deepLink,
        },
        byCountry,
      },
    ];
    return out;
  },
};
