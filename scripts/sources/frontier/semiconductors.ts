/**
 * Frontier sources — SEMICONDUCTORS lane.
 *
 * Replaces the fabricated `semi_imports_musd` row in
 * `scripts/bake-frontier-indicators.ts` with fetched values. Per
 * `state/FRONTIER_SOURCES_2026-08.md` §4 this is the ONE fabricated indicator
 * whose concept survives; everything below is a real payload or it is absent.
 *
 * ── What is baked (redistribute: true) ──────────────────────────────────────
 *   CEPII_BACI_HS6        Etalab 2.0 — bilateral HS6 trade, 25/25 countries.
 *                         THE bakeable chip-trade table (spec §2.1 #7).
 *   OPENALEX_SEMI         CC0 — semiconductor/microelectronics research slice.
 *   USGS_MCS_SEMI_MINERALS  US Gov public domain — silicon metal + ferrosilicon
 *                         production. Brazil only; see the zero rule below.
 *
 * ── What is NEVER baked (redistribute: false → citation reference only) ─────
 *   OEC_SEMI_TRADE        OEC terms forbid redistribution of accessed content.
 *   UN_COMTRADE_SEMI      "no right to … redistribute … or create derivative
 *                         works therefrom" (spec §5.1).
 * Both are wired here as `semiTradeCrossCheck()` — a verification probe that
 * returns NO IndicatorData. The licence gate in
 * `scripts/sources/registry/schema.ts` is structural; this file keeps it true by
 * never putting a cite-only source behind an `Adapter`.
 *
 * ── Honesty invariants enforced in this file ────────────────────────────────
 *  1. A fetch failure is never a zero. Every failure path returns an empty
 *     series / drops the country. Bodies are asserted, never status codes:
 *       · BACI — the ZIP central directory is parsed and the inflated CSV header
 *         is asserted to be exactly `t,i,j,k,v,q` before any row is trusted.
 *       · OpenAlex — every topic id's `display_name` is re-asserted each run
 *         (spec §7.1: a guessed T10362 resolves to *Biblical Studies* and
 *         returns a plausible, wrong payload).
 *       · USGS — the parsed PDF must yield the "World Production" table and a
 *         Brazil row; a short/absent table yields nothing.
 *  2. A zero the source actually reports IS a value. OpenAlex `group_by` over a
 *     successful query enumerates every country with ≥1 work, so a LATAM country
 *     absent from a <200-group response is a real 0 and is published as one.
 *     Guarded: at 200 groups the response is capped and absence proves nothing.
 *  3. USGS names only large producers. Absence from the MCS world-production
 *     table does NOT mean zero output — it means below the naming threshold. So
 *     this adapter emits Brazil and NOBODY else, and never a USGS zero.
 *  4. Scaling. BACI `v` is FOB in THOUSANDS of USD (Readme.txt: "Values in
 *     thousand USD and quantities in metric tons"). The 1000× error is the
 *     obvious failure mode, so `BACI_KUSD_TO_MUSD` is applied once, in one
 *     place, and `semiTradeCrossCheck()` verifies it against OEC — which serves
 *     the same reconciled BACI cube in whole USD. Verified 2026-08-23: the
 *     ratio is exactly 1.0000 for all 25 countries, HS4 8542, 2024.
 *
 * ── HS nomenclature warning ─────────────────────────────────────────────────
 * The CEPII file wired here is the **HS92** revision (1995–2024, the longest
 * series). In HS92 the 8542 subheadings are 854211 / 854219 / 854290 — the
 * processor/memory split the spec mentions (854231/854232/854233/854239) only
 * exists from HS2007 onward and CANNOT be produced from this file. Likewise
 * HS 8486 (semiconductor manufacturing machinery) does not exist in HS92; the
 * "can this country build chips?" proxy has to come from Comtrade, cite-only.
 * HS 854140 is photosensitive/PV cells — solar, not logic — so it is split into
 * its own indicator instead of being folded into "semiconductor devices".
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { inflateRawSync, inflateSync } from "node:zlib";

import {
  BROWSER_UA,
  ISO3_COUNTRIES,
  ISO3_TO_ISO2,
  fetchJson,
  mapLimit,
  sleep,
  toSeries,
  type Adapter,
  type IndicatorData,
  type IndicatorSpec,
  type SeriesPoint,
} from "../lib";

const OURS = new Set<string>(ISO3_COUNTRIES as readonly string[]);

/** Portuguese labels. `IndicatorSpec` has no `label_pt` field (ES + EN only). */
export const SEMICONDUCTORS_LABELS_PT: Record<string, string> = {
  baci_ic_imports_musd: "Importações de circuitos integrados (SH 8542)",
  baci_ic_exports_musd: "Exportações de circuitos integrados (SH 8542)",
  baci_ic_trade_balance_musd: "Saldo comercial de circuitos integrados (SH 8542)",
  baci_semi_devices_imports_musd: "Importações de dispositivos semicondutores discretos (SH 8541, exc. fotovoltaicos)",
  baci_semi_devices_exports_musd: "Exportações de dispositivos semicondutores discretos (SH 8541, exc. fotovoltaicos)",
  baci_pv_cells_imports_musd: "Importações de células fotovoltaicas (SH 854140)",
  baci_computers_imports_musd: "Importações de computadores e servidores (SH 8471)",
  baci_computers_exports_musd: "Exportações de computadores e servidores (SH 8471)",
  openalex_semi_works: "Publicações sobre semicondutores e microeletrônica",
  usgs_silicon_metal_production_kt: "Produção de silício metálico",
  usgs_ferrosilicon_production_kt: "Produção de ferrossilício",
};

// ════════════════════════════════════════════════════════════════════════════
//  1. CEPII BACI HS6 — the bakeable chip-trade table
// ════════════════════════════════════════════════════════════════════════════

/**
 * CEPII serves one 2.42 GB ZIP per HS revision, holding one CSV per year plus
 * the country/product code tables. We never download the archive: the central
 * directory is read with an HTTP Range request on the tail, then exactly the
 * members we need are Range-fetched and inflated. One year ≈ 94 MB compressed /
 * 344 MB inflated / 10.6 M rows, of which ~72 k are in the chip family.
 *
 * cadence_days is 365 (a new V-vintage each January), so members are cached on
 * disk; a normal re-run costs zero bytes.
 */
const BACI_ZIP_URL =
  process.env.FUTUROS_BACI_ZIP ??
  "https://www.cepii.fr/DATA_DOWNLOAD/baci/data/BACI_HS92_V202601.zip";

/** §5: the CEPII deep link MUST be https — http:// serves an "Erreur 500" body under a 200 status. */
const BACI_DEEP_LINK = "https://www.cepii.fr/CEPII/en/bdd_modele/bdd_modele_item.asp?id=37";

/** Readme.txt: "Values in thousand USD and quantities in metric tons." */
const BACI_KUSD_TO_MUSD = 1 / 1000;

/** Default window. Widen with FUTUROS_BACI_YEARS="2010:2024" (≈60 s/year, cached after). */
const BACI_YEARS: number[] = (() => {
  const env = process.env.FUTUROS_BACI_YEARS;
  let from = 2019;
  let to = 2024;
  if (env && /^\d{4}:\d{4}$/.test(env)) {
    const [a, b] = env.split(":").map(Number);
    from = a;
    to = b;
  }
  const out: number[] = [];
  for (let y = from; y <= to; y++) out.push(y);
  return out;
})();

const BACI_CACHE_DIR =
  process.env.FUTUROS_BACI_CACHE ?? path.join(os.tmpdir(), "futuros-baci");

interface ZipEntry {
  name: string;
  method: number;
  compSize: number;
  uncSize: number;
  localOffset: number;
}

/** Read a remote ZIP's central directory over HTTP Range. Null on any doubt. */
async function readZipCentralDirectory(url: string): Promise<ZipEntry[] | null> {
  const head = await fetch(url, { method: "HEAD", headers: { "User-Agent": BROWSER_UA } })
    .catch(() => null);
  if (!head || !head.ok) {
    console.warn(`  [baci] HEAD failed for ${url}`);
    return null;
  }
  const total = Number(head.headers.get("content-length") ?? 0);
  if (!Number.isFinite(total) || total < 1024) {
    console.warn(`  [baci] implausible content-length ${total}`);
    return null;
  }
  const tailLen = Math.min(total, 262_144);
  const tail = await rangeFetch(url, total - tailLen, total - 1);
  if (!tail) return null;

  const eocd = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) {
    console.warn("  [baci] no EOCD in tail — not a zip or tail too short");
    return null;
  }
  const count = tail.readUInt16LE(eocd + 10);
  const cdOffset = tail.readUInt32LE(eocd + 16);
  const base = total - tailLen;
  if (cdOffset < base) {
    console.warn("  [baci] central directory not inside the fetched tail");
    return null;
  }
  const entries: ZipEntry[] = [];
  let p = cdOffset - base;
  for (let n = 0; n < count; n++) {
    if (tail.readUInt32LE(p) !== 0x02014b50) break;
    const method = tail.readUInt16LE(p + 10);
    const compSize = tail.readUInt32LE(p + 20);
    const uncSize = tail.readUInt32LE(p + 24);
    const nameLen = tail.readUInt16LE(p + 28);
    const extraLen = tail.readUInt16LE(p + 30);
    const commentLen = tail.readUInt16LE(p + 32);
    const localOffset = tail.readUInt32LE(p + 42);
    const name = tail.toString("utf8", p + 46, p + 46 + nameLen);
    entries.push({ name, method, compSize, uncSize, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries.length ? entries : null;
}

async function rangeFetch(url: string, start: number, end: number): Promise<Buffer | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 900_000);
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": BROWSER_UA, Range: `bytes=${start}-${end}` },
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      // 206 only: a 200 here means the server ignored Range and is streaming 2.4 GB.
      if (res.status !== 206) {
        console.warn(`  [baci] range ${start}-${end} → HTTP ${res.status} (expected 206)`);
        if (attempt === 2) return null;
        await sleep(2000 * (attempt + 1));
        continue;
      }
      return Buffer.from(await res.arrayBuffer());
    } catch (e) {
      clearTimeout(timer);
      if (attempt === 2) {
        console.warn(`  [baci] range fetch failed: ${(e as Error).message}`);
        return null;
      }
      await sleep(2000 * (attempt + 1));
    }
  }
  return null;
}

/** Range-fetch one ZIP member's deflate payload, disk-cached, and inflate it. */
async function readZipMember(url: string, e: ZipEntry): Promise<Buffer | null> {
  if (e.method !== 8 && e.method !== 0) {
    console.warn(`  [baci] ${e.name}: unsupported compression method ${e.method}`);
    return null;
  }
  fs.mkdirSync(BACI_CACHE_DIR, { recursive: true });
  const cache = path.join(BACI_CACHE_DIR, `${e.name}.deflate`);

  let raw: Buffer | null = null;
  if (fs.existsSync(cache) && fs.statSync(cache).size > 0) {
    raw = fs.readFileSync(cache);
  } else {
    // Local file header is 30 bytes + name + extra; extra can differ from the
    // central-directory copy, so over-fetch by 4 KiB and read the real lengths.
    const buf = await rangeFetch(url, e.localOffset, e.localOffset + e.compSize + 4096);
    if (!buf) return null;
    if (buf.readUInt32LE(0) !== 0x04034b50) {
      console.warn(`  [baci] ${e.name}: bad local header signature`);
      return null;
    }
    const nameLen = buf.readUInt16LE(26);
    const extraLen = buf.readUInt16LE(28);
    const start = 30 + nameLen + extraLen;
    raw = buf.subarray(start, start + e.compSize);
    if (raw.length !== e.compSize) {
      console.warn(`  [baci] ${e.name}: short read ${raw.length}/${e.compSize}`);
      return null;
    }
    fs.writeFileSync(cache, raw);
  }

  try {
    return e.method === 0 ? raw : inflateRawSync(raw, { maxOutputLength: 1_600_000_000 });
  } catch (err) {
    console.warn(`  [baci] ${e.name}: inflate failed (${(err as Error).message})`);
    try { fs.unlinkSync(cache); } catch { /* cache may already be gone */ }
    return null;
  }
}

/** BACI product families. Keys are HS6 prefixes; see the HS92 warning at the top. */
type ChipFamily = "ic" | "semidev" | "pv" | "adp";

function familyOf(hs6: string): ChipFamily | null {
  if (hs6.startsWith("8542")) return "ic";
  if (hs6 === "854140") return "pv";
  if (hs6.startsWith("8541")) return "semidev";
  if (hs6.startsWith("8471")) return "adp";
  return null;
}

interface BaciYearTotals {
  /** family → iso3 → thousand USD */
  imports: Record<ChipFamily, Map<string, number>>;
  exports: Record<ChipFamily, Map<string, number>>;
  rows: number;
}

const emptyTotals = (): BaciYearTotals => ({
  imports: { ic: new Map(), semidev: new Map(), pv: new Map(), adp: new Map() },
  exports: { ic: new Map(), semidev: new Map(), pv: new Map(), adp: new Map() },
  rows: 0,
});

const COMMA = 0x2c;
const NEWLINE = 0x0a;

/**
 * Scan a 344 MB BACI CSV without materialising 10.6 M JS strings: walk the
 * buffer byte-wise, take the six comma-delimited fields per line, and only
 * decode the ones on a line whose HS6 is in the chip family.
 *
 * Header assertion is the silent-failure guard — a truncated or re-schemaed
 * member returns nothing rather than a plausible-looking zero.
 */
function parseBaciMember(buf: Buffer, m49ToIso3: Map<string, string>): BaciYearTotals | null {
  let nl = buf.indexOf(NEWLINE);
  if (nl < 0) return null;
  const header = buf.toString("latin1", 0, nl).trim().replace(/\r$/, "");
  if (header !== "t,i,j,k,v,q") {
    console.warn(`  [baci] unexpected CSV header "${header}" — refusing to parse`);
    return null;
  }

  const totals = emptyTotals();
  let pos = nl + 1;
  const len = buf.length;
  const fieldStart = new Array<number>(6);
  const fieldEnd = new Array<number>(6);

  while (pos < len) {
    let end = buf.indexOf(NEWLINE, pos);
    if (end < 0) end = len;
    // Split the line into at most 6 fields.
    let f = 0;
    let s = pos;
    for (let i = pos; i < end && f < 6; i++) {
      if (buf[i] === COMMA) {
        fieldStart[f] = s;
        fieldEnd[f] = i;
        f++;
        s = i + 1;
      }
    }
    if (f === 5) {
      fieldStart[5] = s;
      fieldEnd[5] = end;
      f = 6;
    }
    if (f === 6) {
      // Field 3 = k (HS6). Cheap prefix test on raw bytes before decoding.
      const k0 = fieldStart[3];
      // "854…" (8541/8542) or "847…" (8471) — three bytes, before any decoding.
      if (
        buf[k0] === 0x38 &&
        ((buf[k0 + 1] === 0x35 && buf[k0 + 2] === 0x34) ||
          (buf[k0 + 1] === 0x34 && buf[k0 + 2] === 0x37))
      ) {
        const hs6 = buf.toString("latin1", k0, fieldEnd[3]).trim();
        const fam = familyOf(hs6);
        if (fam) {
          const exp = m49ToIso3.get(buf.toString("latin1", fieldStart[1], fieldEnd[1]).trim());
          const imp = m49ToIso3.get(buf.toString("latin1", fieldStart[2], fieldEnd[2]).trim());
          if (exp || imp) {
            const v = Number(buf.toString("latin1", fieldStart[4], fieldEnd[4]));
            if (Number.isFinite(v)) {
              totals.rows++;
              if (exp) totals.exports[fam].set(exp, (totals.exports[fam].get(exp) ?? 0) + v);
              if (imp) totals.imports[fam].set(imp, (totals.imports[fam].get(imp) ?? 0) + v);
            }
          }
        }
      }
    }
    pos = end + 1;
  }
  return totals;
}

interface BaciIndicatorDef {
  spec: Omit<IndicatorSpec, "source_url">;
  pick: (t: BaciYearTotals) => Map<string, number>;
}

const BACI_TRADE_PILLARS = ["trabajo-economia", "infraestructura"];

const BACI_INDICATORS: BaciIndicatorDef[] = [
  {
    spec: {
      id: "baci_ic_imports_musd",
      label_es: "Importaciones de circuitos integrados (SA 8542)",
      label_en: "Integrated-circuit imports (HS 8542)",
      unit: "M USD",
      good_direction: "neutral",
      pillars: BACI_TRADE_PILLARS,
      source_key: "CEPII_BACI_HS6",
      source_name: "CEPII BACI (HS6, comercio bilateral reconciliado)",
      citation_prefix: "baci-ic-imports",
    },
    pick: (t) => t.imports.ic,
  },
  {
    spec: {
      id: "baci_ic_exports_musd",
      label_es: "Exportaciones de circuitos integrados (SA 8542)",
      label_en: "Integrated-circuit exports (HS 8542)",
      unit: "M USD",
      good_direction: "up",
      pillars: [...BACI_TRADE_PILLARS, "innovacion-soberania-tecnologica"],
      source_key: "CEPII_BACI_HS6",
      source_name: "CEPII BACI (HS6, comercio bilateral reconciliado)",
      citation_prefix: "baci-ic-exports",
    },
    pick: (t) => t.exports.ic,
  },
  {
    spec: {
      id: "baci_semi_devices_imports_musd",
      label_es: "Importaciones de dispositivos semiconductores discretos (SA 8541, excl. fotovoltaicos)",
      label_en: "Discrete semiconductor-device imports (HS 8541, excl. photovoltaic)",
      unit: "M USD",
      good_direction: "neutral",
      pillars: BACI_TRADE_PILLARS,
      source_key: "CEPII_BACI_HS6",
      source_name: "CEPII BACI (HS6, comercio bilateral reconciliado)",
      citation_prefix: "baci-semidev-imports",
    },
    pick: (t) => t.imports.semidev,
  },
  {
    spec: {
      id: "baci_semi_devices_exports_musd",
      label_es: "Exportaciones de dispositivos semiconductores discretos (SA 8541, excl. fotovoltaicos)",
      label_en: "Discrete semiconductor-device exports (HS 8541, excl. photovoltaic)",
      unit: "M USD",
      good_direction: "up",
      pillars: [...BACI_TRADE_PILLARS, "innovacion-soberania-tecnologica"],
      source_key: "CEPII_BACI_HS6",
      source_name: "CEPII BACI (HS6, comercio bilateral reconciliado)",
      citation_prefix: "baci-semidev-exports",
    },
    pick: (t) => t.exports.semidev,
  },
  {
    spec: {
      id: "baci_pv_cells_imports_musd",
      label_es: "Importaciones de células fotovoltaicas (SA 854140)",
      label_en: "Photovoltaic-cell imports (HS 854140)",
      unit: "M USD",
      good_direction: "neutral",
      pillars: ["medio-ambiente-clima", "infraestructura"],
      source_key: "CEPII_BACI_HS6",
      source_name: "CEPII BACI (HS6, comercio bilateral reconciliado)",
      citation_prefix: "baci-pv-imports",
    },
    pick: (t) => t.imports.pv,
  },
  {
    spec: {
      id: "baci_computers_imports_musd",
      label_es: "Importaciones de computadoras y servidores (SA 8471)",
      label_en: "Computer and server imports (HS 8471)",
      unit: "M USD",
      good_direction: "neutral",
      pillars: BACI_TRADE_PILLARS,
      source_key: "CEPII_BACI_HS6",
      source_name: "CEPII BACI (HS6, comercio bilateral reconciliado)",
      citation_prefix: "baci-adp-imports",
    },
    pick: (t) => t.imports.adp,
  },
  {
    spec: {
      id: "baci_computers_exports_musd",
      label_es: "Exportaciones de computadoras y servidores (SA 8471)",
      label_en: "Computer and server exports (HS 8471)",
      unit: "M USD",
      good_direction: "up",
      pillars: [...BACI_TRADE_PILLARS, "innovacion-soberania-tecnologica"],
      source_key: "CEPII_BACI_HS6",
      source_name: "CEPII BACI (HS6, comercio bilateral reconciliado)",
      citation_prefix: "baci-adp-exports",
    },
    pick: (t) => t.exports.adp,
  },
];

/** Exports − imports of HS 8542. Pure arithmetic on two redistributable series. */
const BACI_IC_BALANCE_SPEC: Omit<IndicatorSpec, "source_url"> = {
  id: "baci_ic_trade_balance_musd",
  label_es: "Saldo comercial de circuitos integrados (SA 8542)",
  label_en: "Integrated-circuit trade balance (HS 8542)",
  unit: "M USD",
  good_direction: "up",
  pillars: [...BACI_TRADE_PILLARS, "innovacion-soberania-tecnologica"],
  source_key: "CEPII_BACI_HS6",
  source_name: "CEPII BACI (HS6, comercio bilateral reconciliado)",
  citation_prefix: "baci-ic-balance",
};

const adapterBaciSemiTrade: Adapter = {
  name: "CEPII BACI HS6 — semiconductor & compute trade",
  run: async () => {
    const entries = await readZipCentralDirectory(BACI_ZIP_URL);
    if (!entries) return [];

    const ccEntry = entries.find((e) => /^country_codes/i.test(e.name));
    if (!ccEntry) {
      console.warn("  [baci] no country_codes member in the archive");
      return [];
    }
    const ccBuf = await readZipMember(BACI_ZIP_URL, ccEntry);
    if (!ccBuf) return [];
    const ccLines = ccBuf.toString("utf8").split("\n");
    if (!/country_code.*country_iso3/i.test(ccLines[0] ?? "")) {
      console.warn(`  [baci] unexpected country_codes header "${ccLines[0]}"`);
      return [];
    }
    // BACI joins on UN M49 numeric codes via this shipped table (spec §7.4).
    const m49ToIso3 = new Map<string, string>();
    for (const line of ccLines.slice(1)) {
      const p = line.trim().split(",");
      if (p.length < 4) continue;
      const iso3 = p[3].trim().replace(/^"|"$/g, "");
      if (OURS.has(iso3)) m49ToIso3.set(p[0].trim(), iso3);
    }
    if (m49ToIso3.size !== OURS.size) {
      console.warn(`  [baci] country_codes matched ${m49ToIso3.size}/${OURS.size} of our ISO3s`);
    }

    // family → direction → iso3 → SeriesPoint[]
    const acc = new Map<string, Map<string, SeriesPoint[]>>();
    const push = (key: string, iso3: string, year: number, value: number) => {
      let byC = acc.get(key);
      if (!byC) acc.set(key, (byC = new Map()));
      const arr = byC.get(iso3) ?? [];
      arr.push({ year, value });
      byC.set(iso3, arr);
    };

    for (const year of BACI_YEARS) {
      const entry = entries.find((e) => new RegExp(`_Y${year}_`).test(e.name) && e.name.endsWith(".csv"));
      if (!entry) {
        console.warn(`  [baci] no member for year ${year} — skipped (not a zero)`);
        continue;
      }
      const buf = await readZipMember(BACI_ZIP_URL, entry);
      if (!buf) continue;
      const totals = parseBaciMember(buf, m49ToIso3);
      if (!totals || totals.rows === 0) {
        console.warn(`  [baci] ${entry.name}: no chip-family rows parsed — skipped (not a zero)`);
        continue;
      }
      for (const def of BACI_INDICATORS) {
        for (const [iso3, kusd] of def.pick(totals)) {
          push(def.spec.id, iso3, year, kusd * BACI_KUSD_TO_MUSD);
        }
      }
      // Trade balance: only where BOTH sides of the year were observed.
      for (const iso3 of totals.imports.ic.keys()) {
        const imp = totals.imports.ic.get(iso3);
        const exp = totals.exports.ic.get(iso3);
        if (imp == null || exp == null) continue;
        push(BACI_IC_BALANCE_SPEC.id, iso3, year, (exp - imp) * BACI_KUSD_TO_MUSD);
      }
      console.log(
        `  [baci] ${entry.name}: ${totals.rows.toLocaleString()} LATAM chip-family rows`,
      );
    }

    const out: IndicatorData[] = [];
    const emit = (spec: Omit<IndicatorSpec, "source_url">) => {
      const raw = acc.get(spec.id);
      if (!raw) return;
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso3, pts] of raw) {
        const s = toSeries(pts);
        if (s.length) byCountry.set(iso3, s);
      }
      if (!byCountry.size) return;
      out.push({ spec: { ...spec, source_url: () => BACI_DEEP_LINK }, byCountry });
    };
    for (const def of BACI_INDICATORS) emit(def.spec);
    emit(BACI_IC_BALANCE_SPEC);
    return out;
  },
};

// ════════════════════════════════════════════════════════════════════════════
//  2. OpenAlex — semiconductor & microelectronics research slice (CC0)
// ════════════════════════════════════════════════════════════════════════════

/**
 * A SLICE of the already-wired OPENALEX transport: same API, different filter.
 * Topic ids must be looked up, never guessed — §7.1 records a guessed T10362
 * resolving to *Biblical Studies and Interpretation* and returning a plausible
 * 13,738-work payload. `assertOpenAlexTopics()` re-checks every `display_name`
 * on every run and refuses to emit if any drifts.
 */
const OPENALEX_SEMI_TOPICS: Array<{ id: string; display_name: string }> = [
  { id: "T10472", display_name: "Semiconductor materials and devices" },
  { id: "T10022", display_name: "Semiconductor Quantum Structures and Devices" },
  { id: "T10099", display_name: "GaN-based semiconductor devices and materials" },
  { id: "T10361", display_name: "Silicon Carbide Semiconductor Technologies" },
  { id: "T10558", display_name: "Advancements in Semiconductor Devices and Circuit Design" },
  { id: "T14117", display_name: "Integrated Circuits and Semiconductor Failure Analysis" },
];

const OPENALEX_MAILTO = process.env.FUTUROS_OPENALEX_MAILTO ?? "hola@futuros.xyz";
const OPENALEX_SEMI_FILTER = OPENALEX_SEMI_TOPICS.map((t) => t.id).join("|");

/** OpenAlex `group_by` caps at 200 groups; above that, absence proves nothing. */
const OPENALEX_GROUP_CAP = 200;
const OPENALEX_SEMI_FROM = Number(process.env.FUTUROS_OPENALEX_FROM ?? 2000);

async function assertOpenAlexTopics(): Promise<boolean> {
  const results = await mapLimit(OPENALEX_SEMI_TOPICS, 2, async (t) => {
    const j = await fetchJson<{ display_name?: string }>(
      `https://api.openalex.org/topics/${t.id}?mailto=${encodeURIComponent(OPENALEX_MAILTO)}`,
      { timeoutMs: 30_000 },
    );
    if (!j?.display_name) {
      console.warn(`  [openalex-semi] topic ${t.id}: no display_name in body`);
      return false;
    }
    if (j.display_name !== t.display_name) {
      console.warn(
        `  [openalex-semi] topic ${t.id} DRIFTED: "${j.display_name}" != "${t.display_name}"`,
      );
      return false;
    }
    return true;
  });
  return results.every(Boolean);
}

const adapterOpenAlexSemi: Adapter = {
  name: "OpenAlex — semiconductor research slice",
  run: async () => {
    if (!(await assertOpenAlexTopics())) {
      console.warn("  [openalex-semi] topic assertion failed — emitting nothing");
      return [];
    }

    // Stop at the last COMPLETE year. The running year is a partial count and
    // the orchestrator publishes the latest point as the headline value, so
    // including it would ship "Brazil: 97 papers" (Jan–Aug 2026) against 297 in
    // 2024 — a fabricated collapse produced by the calendar, not by the region.
    const lastCompleteYear = new Date().getUTCFullYear() - 1;
    const years: number[] = [];
    for (let y = OPENALEX_SEMI_FROM; y <= lastCompleteYear; y++) years.push(y);

    const byCountry = new Map<string, SeriesPoint[]>();
    // Serial with a courtesy pause: one group_by call returns every country.
    for (const year of years) {
      const url =
        `https://api.openalex.org/works?filter=topics.id:${encodeURIComponent(OPENALEX_SEMI_FILTER)}` +
        `,publication_year:${year}&group_by=authorships.countries&per-page=200` +
        `&mailto=${encodeURIComponent(OPENALEX_MAILTO)}`;
      const j = await fetchJson<{
        meta?: { count?: number };
        group_by?: Array<{ key: string; count: number }>;
      }>(url, { timeoutMs: 45_000 });
      await sleep(150);

      // Body assertion: a failed/short call must not become 25 zeros.
      if (!j || !Array.isArray(j.group_by) || typeof j.meta?.count !== "number") {
        console.warn(`  [openalex-semi] ${year}: no usable body — year skipped (not zeros)`);
        continue;
      }
      const groups = j.group_by;
      if (groups.length === 0 && j.meta.count > 0) {
        console.warn(`  [openalex-semi] ${year}: count>0 but no groups — skipped`);
        continue;
      }
      // group_by keys are FULL URLs (spec §7.4) — split on "/".
      const counts = new Map<string, number>();
      for (const g of groups) {
        const iso2 = String(g.key).split("/").pop()?.toUpperCase() ?? "";
        counts.set(iso2, g.count);
      }
      const capped = groups.length >= OPENALEX_GROUP_CAP;
      for (const iso3 of ISO3_COUNTRIES) {
        const iso2 = ISO3_TO_ISO2[iso3];
        const n = counts.get(iso2);
        // A country missing from a complete (uncapped) grouping of a successful
        // query is a REAL zero and is published as one. Under the 200-group cap
        // the grouping is truncated, so absence is unknown, not zero.
        if (n == null && capped) continue;
        const arr = byCountry.get(iso3) ?? [];
        arr.push({ year, value: n ?? 0 });
        byCountry.set(iso3, arr);
      }
    }

    if (!byCountry.size) return [];
    const clean = new Map<string, SeriesPoint[]>();
    for (const [iso3, pts] of byCountry) {
      const s = toSeries(pts);
      if (s.length) clean.set(iso3, s);
    }
    return [
      {
        spec: {
          id: "openalex_semi_works",
          label_es: "Publicaciones sobre semiconductores y microelectrónica",
          label_en: "Semiconductor & microelectronics publications",
          unit: "publicaciones/año",
          good_direction: "up",
          pillars: ["innovacion-soberania-tecnologica", "educacion"],
          source_key: "OPENALEX_SEMI",
          source_name: "OpenAlex (recorte de semiconductores)",
          citation_prefix: "oa-semi-works",
          source_url: (iso3, year) =>
            `https://openalex.org/works?filter=topics.id:${OPENALEX_SEMI_FILTER}` +
            `,authorships.countries:${ISO3_TO_ISO2[iso3] ?? "BR"}` +
            (year ? `,publication_year:${year}` : ""),
        },
        byCountry: clean,
      },
    ];
  },
};

// ════════════════════════════════════════════════════════════════════════════
//  3. USGS Mineral Commodity Summaries — silicon metal + ferrosilicon
// ════════════════════════════════════════════════════════════════════════════

/**
 * The one upstream node where LATAM genuinely matters: Brazil is the world's #3
 * silicon-metal producer and supplies 38% of US silicon-metal imports, while
 * capturing almost none of the downstream value.
 *
 * Format is PDF, not xlsx (§ record note), and `www.usgs.gov` 403s an ordinary
 * client — `pubs.usgs.gov` with a browser UA is the working host. Rather than
 * shelling out to `pdftotext`, this module carries a small positional text
 * extractor: the MCS chapters use WinAnsi TrueType fonts and plain
 * BT/Tm/Td/TJ text runs, so tracking the text matrix reproduces the table
 * geometry well enough to read a named row against dated column headers.
 *
 * ZERO RULE: the world-production table names only large producers. Brazil is
 * the only LATAM country named; every other LATAM country is BELOW THE NAMING
 * THRESHOLD, which is not zero. This adapter therefore emits Brazil alone and
 * never writes a USGS zero for anybody.
 */
interface PdfRun {
  x: number;
  y: number;
  size: number;
  text: string;
}

function decodePdfString(src: string): string {
  let out = "";
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c !== "\\") { out += c; continue; }
    const n = src[++i];
    if (n === undefined) break;
    if (n >= "0" && n <= "7") {
      let oct = n;
      while (oct.length < 3 && src[i + 1] >= "0" && src[i + 1] <= "7") oct += src[++i];
      out += String.fromCharCode(parseInt(oct, 8));
    } else if (n === "n") out += "\n";
    else if (n === "r") out += "\r";
    else if (n === "t") out += "\t";
    else if (n === "\n") { /* line continuation */ }
    else out += n;
  }
  return out;
}

/** Extract positioned text runs from one decompressed PDF content stream. */
function extractPdfRuns(content: string): PdfRun[] {
  const runs: PdfRun[] = [];
  // Text matrix (a,b,c,d,e,f) and line matrix.
  let a = 1, b = 0, c = 0, d = 1, e = 0, f = 0;
  let la = 1, lb = 0, lc = 0, ld = 1, le = 0, lf = 0;
  let leading = 0;
  const stack: number[] = [];

  const setTm = (m: number[]) => {
    [a, b, c, d, e, f] = m;
    [la, lb, lc, ld, le, lf] = m;
  };
  const td = (tx: number, ty: number) => {
    le = tx * la + ty * lc + le;
    lf = tx * lb + ty * ld + lf;
    a = la; b = lb; c = lc; d = ld; e = le; f = lf;
  };

  // Tokenise: strings, names, numbers, operators.
  const re = /\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f\s]*>|\[|\]|\/[^\s/[\]<>()]+|[-+]?[\d.]+|[A-Za-z'"*]+/g;
  let m: RegExpExecArray | null;
  let pendingStrings: string[] = [];
  while ((m = re.exec(content))) {
    const tok = m[0];
    if (tok[0] === "(") {
      pendingStrings.push(decodePdfString(tok.slice(1, -1)));
      continue;
    }
    if (tok[0] === "<" && tok[1] !== "<") {
      const hex = tok.slice(1, -1).replace(/\s+/g, "");
      let s = "";
      for (let i = 0; i + 1 < hex.length; i += 2) s += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
      pendingStrings.push(s);
      continue;
    }
    if (tok === "[" || tok === "]" || tok[0] === "/") continue;
    if (/^[-+]?[\d.]+$/.test(tok)) { stack.push(Number(tok)); continue; }

    switch (tok) {
      case "BT": setTm([1, 0, 0, 1, 0, 0]); break;
      case "Tm": if (stack.length >= 6) setTm(stack.slice(-6)); break;
      case "Td": if (stack.length >= 2) td(stack[stack.length - 2], stack[stack.length - 1]); break;
      case "TD":
        if (stack.length >= 2) {
          leading = -stack[stack.length - 1];
          td(stack[stack.length - 2], stack[stack.length - 1]);
        }
        break;
      case "TL": if (stack.length >= 1) leading = stack[stack.length - 1]; break;
      case "T*": td(0, -leading); break;
      case "Tj": case "TJ": case "'": case '"': {
        if (tok === "'" || tok === '"') td(0, -leading);
        const text = pendingStrings.join("");
        if (text.trim().length) {
          runs.push({ x: e, y: f, size: Math.abs(d) || Math.abs(a) || 1, text });
        }
        break;
      }
      default: break;
    }
    if (tok !== "[" && tok !== "]") { stack.length = 0; pendingStrings = []; }
  }
  return runs;
}

/** Inflate every FlateDecode stream in a PDF that looks like page content. */
function pdfContentStreams(pdf: Buffer): string[] {
  const out: string[] = [];
  let idx = 0;
  while (true) {
    const s = pdf.indexOf("stream", idx);
    if (s < 0) break;
    // Skip the EOL after `stream`.
    let p = s + 6;
    if (pdf[p] === 0x0d) p++;
    if (pdf[p] === 0x0a) p++;
    const e = pdf.indexOf("endstream", p);
    if (e < 0) break;
    idx = e + 9;
    const dictStart = pdf.lastIndexOf("<<", s);
    const dict = dictStart >= 0 ? pdf.toString("latin1", dictStart, s) : "";
    // Font programs carry /Length1; images carry /Subtype/Image. Skip both.
    if (!/FlateDecode/.test(dict) || /Length1|\/Subtype\s*\/Image|\/Subtype\s*\/XML/.test(dict)) continue;
    try {
      const text = inflateSync(pdf.subarray(p, e)).toString("latin1");
      if (/\bBT\b/.test(text) && /\bTf\b/.test(text)) out.push(text);
    } catch { /* not an inflatable content stream */ }
  }
  return out;
}

interface PdfCell {
  x: number;
  text: string;
}

interface PdfLine {
  y: number;
  cells: PdfCell[];
  text: string;
}

/**
 * Group runs into visual lines, then into table CELLS.
 *
 * The MCS producer emits one run per kerning group, so a single table cell
 * arrives in pieces: Brazil's ferrosilicon "170" is `"17"` at x=330.5 plus
 * `"0"` at x=341.6, and China's "3,500" is four runs. Without re-merging, a
 * column read yields "17" — a 10× error dressed as a value. There are no glyph
 * metrics here, so cell breaks are detected on the gap between one run's
 * ESTIMATED end and the next run's start: within a cell that gap is ≈0, between
 * columns it is 50–70 pt.
 */
function groupPdfLines(runs: PdfRun[]): PdfLine[] {
  const sorted = [...runs].sort((p, q) => q.y - p.y || p.x - q.x);
  const rows: PdfRun[][] = [];
  for (const r of sorted) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(last[0].y - r.y) < 1.5) last.push(r);
    else rows.push([r]);
  }
  return rows.map((row) => {
    row.sort((p, q) => p.x - q.x);
    const cells: PdfCell[] = [];
    let curX = 0;
    let curText = "";
    let curEnd = -Infinity;
    let curSize = 1;
    for (const r of row) {
      // Arial/Times average advance ≈ 0.5 em; only the ORDER of magnitude matters.
      const width = r.text.length * r.size * 0.5;
      if (curText && r.x - curEnd > 0.45 * curSize) {
        cells.push({ x: curX, text: curText });
        curText = "";
      }
      if (!curText) { curX = r.x; curText = r.text; }
      else curText += r.text;
      curEnd = r.x + width;
      curSize = r.size;
    }
    if (curText) cells.push({ x: curX, text: curText });
    return {
      y: row[0].y,
      cells,
      text: cells.map((c) => c.text).join(" ").replace(/\s+/g, " ").trim(),
    };
  });
}

const USGS_COMMODITY_URL = (edition: number, commodity: string) =>
  `https://pubs.usgs.gov/periodicals/mcs${edition}/mcs${edition}-${commodity}.pdf`;

async function fetchPdf(url: string): Promise<Buffer | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 90_000);
    try {
      const res = await fetch(url, { headers: { "User-Agent": BROWSER_UA }, signal: ctrl.signal });
      clearTimeout(timer);
      if (!res.ok) {
        if (attempt === 2) { console.warn(`  [usgs] ${res.status} ${url}`); return null; }
        await sleep(1500 * (attempt + 1));
        continue;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      // Body assertion: a WAF interstitial is HTML with a 200.
      if (buf.subarray(0, 5).toString("latin1") !== "%PDF-") {
        console.warn(`  [usgs] ${url} did not return a PDF body`);
        return null;
      }
      return buf;
    } catch (err) {
      clearTimeout(timer);
      if (attempt === 2) { console.warn(`  [usgs] fetch failed ${url}: ${(err as Error).message}`); return null; }
      await sleep(1500 * (attempt + 1));
    }
  }
  return null;
}

/**
 * Read the "World Production" table of an MCS chapter for one country.
 * Returns `columnHeaderYear → value`, one entry per numeric cell that sits under
 * a dated column header. `W` (withheld) and `—` (zero/negligible) are NOT
 * numbers and are dropped — a withheld figure is not a zero.
 */
export function readMcsWorldProduction(
  pdf: Buffer,
  countryName: string,
): Array<{ group: string; year: number; value: number }> {
  // Each page is its own content stream with its own coordinate space, so the
  // table must be resolved WITHIN one stream — merging pages collides y values.
  for (const content of pdfContentStreams(pdf)) {
    const hit = readWorldProductionFromLines(groupPdfLines(extractPdfRuns(content)), countryName);
    if (hit.length) return hit;
  }
  return [];
}

function readWorldProductionFromLines(
  lines: PdfLine[],
  countryName: string,
): Array<{ group: string; year: number; value: number }> {
  const wpIdx = lines.findIndex((l) => /^World Production\b/i.test(l.text));
  if (wpIdx < 0) return [];
  const below = lines.slice(wpIdx + 1);

  // The country's own row: its first cell is the country name.
  const rowIdx = below.findIndex((l) => l.cells[0]?.text.trim() === countryName);
  if (rowIdx < 0) return [];
  const row = below[rowIdx];

  // Column headers: the nearest line above the row holding ≥2 four-digit years.
  let band: Array<{ x: number; year: number }> = [];
  let headerIdx = -1;
  for (let i = rowIdx - 1; i >= 0; i--) {
    const years = below[i].cells
      .filter((r) => /^(19|20)\d{2}$/.test(r.text.trim()))
      .map((r) => ({ x: r.x, year: Number(r.text.trim()) }));
    if (years.length >= 2) { band = years.sort((p, q) => p.x - q.x); headerIdx = i; break; }
  }
  if (!band.length) return [];

  // Commodity group labels sit on the line(s) above the year band
  // (e.g. "Ferrosilicone", "Silicon metale" — footnote letters glue on).
  let groups: Array<{ x: number; label: string }> = [];
  for (let i = headerIdx - 1; i >= 0 && i >= headerIdx - 2; i--) {
    const labels = below[i].cells
      .filter((r) => /[A-Za-z]{4}/.test(r.text))
      .map((r) => ({ x: r.x, label: r.text.trim() }));
    if (labels.length) { groups = labels.sort((p, q) => p.x - q.x); break; }
  }

  const out: Array<{ group: string; year: number; value: number }> = [];
  for (const cell of row.cells.slice(1)) {
    const t = cell.text.trim();
    // "W" (withheld) and "—" (zero/negligible) are not numbers: a withheld
    // figure is emphatically not a zero, so both are dropped.
    if (!/^[\d,]+(\.\d+)?$/.test(t)) continue;
    let best = band[0];
    for (const h of band) if (Math.abs(h.x - cell.x) < Math.abs(best.x - cell.x)) best = h;
    let group = "";
    for (const g of groups) if (g.x <= best.x + 24) group = g.label;
    const value = Number(t.replace(/,/g, ""));
    if (Number.isFinite(value)) out.push({ group, year: best.year, value });
  }
  return out;
}

/** Editions to read. Each January edition adds one year and revises the prior one. */
const USGS_EDITIONS = (() => {
  const now = new Date();
  // The Jan-YYYY edition appears early in year YYYY; read the four most recent.
  const newest = now.getUTCMonth() >= 1 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  return [newest - 3, newest - 2, newest - 1, newest];
})();

const USGS_MCS_INDICATORS: Array<{
  spec: Omit<IndicatorSpec, "source_url">;
  /** Substring that identifies the commodity's column group in the MCS table. */
  groupMatch: RegExp;
}> = [
  {
    spec: {
      id: "usgs_silicon_metal_production_kt",
      label_es: "Producción de silicio metálico",
      label_en: "Silicon-metal production",
      unit: "kt (contenido de silicio)",
      good_direction: "neutral",
      pillars: ["trabajo-economia", "medio-ambiente-clima", "infraestructura"],
      source_key: "USGS",
      source_name: "USGS · Mineral Commodity Summaries (silicio)",
      citation_prefix: "usgs-silicon",
    },
    groupMatch: /^Silicon metal/i,
  },
  {
    spec: {
      id: "usgs_ferrosilicon_production_kt",
      label_es: "Producción de ferrosilicio",
      label_en: "Ferrosilicon production",
      unit: "kt (contenido de silicio)",
      good_direction: "neutral",
      pillars: ["trabajo-economia", "medio-ambiente-clima", "infraestructura"],
      source_key: "USGS",
      source_name: "USGS · Mineral Commodity Summaries (silicio)",
      citation_prefix: "usgs-ferrosilicon",
    },
    groupMatch: /^Ferrosilicon/i,
  },
];

const adapterUsgsSemiMinerals: Adapter = {
  name: "USGS MCS — silicon metal & ferrosilicon (BRA)",
  run: async () => {
    // iso3 → indicator id → year → value (later editions win: they revise).
    const acc = new Map<string, Map<number, number>>();
    let newestEditionRead = 0;

    for (const edition of USGS_EDITIONS) {
      const pdf = await fetchPdf(USGS_COMMODITY_URL(edition, "silicon"));
      await sleep(600);
      if (!pdf) continue;
      const rows = readMcsWorldProduction(pdf, "Brazil");
      if (!rows.length) {
        console.warn(`  [usgs] mcs${edition}-silicon: no Brazil row parsed — skipped (not a zero)`);
        continue;
      }
      newestEditionRead = Math.max(newestEditionRead, edition);
      for (const ind of USGS_MCS_INDICATORS) {
        const hits = rows.filter((r) => ind.groupMatch.test(r.group));
        if (!hits.length) continue;
        let m = acc.get(ind.spec.id);
        if (!m) acc.set(ind.spec.id, (m = new Map()));
        for (const h of hits) m.set(h.year, h.value);
      }
      console.log(
        `  [usgs] mcs${edition}-silicon: ${rows.length} Brazil cells ` +
        `(${rows.map((r) => `${r.group || "?"}:${r.year}=${r.value}`).join(" ")})`,
      );
    }

    if (!newestEditionRead) return [];
    const out: IndicatorData[] = [];
    for (const ind of USGS_MCS_INDICATORS) {
      const m = acc.get(ind.spec.id);
      if (!m || !m.size) continue;
      const series = toSeries([...m].map(([year, value]) => ({ year, value })));
      if (!series.length) continue;
      // Brazil ONLY. Absence from the MCS table is "below the naming threshold",
      // never zero — see the zero rule in this section's docstring.
      out.push({
        spec: {
          ...ind.spec,
          source_url: () => USGS_COMMODITY_URL(newestEditionRead, "silicon"),
        },
        byCountry: new Map([["BRA", series]]),
      });
    }
    return out;
  },
};

// ════════════════════════════════════════════════════════════════════════════
//  4. Cite-only cross-checks — OEC + UN Comtrade. NEVER baked.
// ════════════════════════════════════════════════════════════════════════════

/**
 * Both records are `redistribute: false`, so they may only ever be a citation
 * reference. They are wired here for two jobs neither of which writes a value:
 *
 *  (a) the scaling unit-test the lane demands — OEC serves the SAME reconciled
 *      BACI cube in whole USD, so `oec_usd / (baci_kusd * 1000)` must be 1.0;
 *  (b) the national-filing view — Comtrade shows which countries actually FILE
 *      (19 of 25) versus which appear only through BACI's mirror reconciliation.
 *
 * SILENT-FAILURE TRAP FOUND 2026-08-23, not in the spec: the Comtrade
 * `/public/v1/preview/` endpoint caps at **500 rows** and reports `count: 500`
 * with no truncation flag. A 25-reporter query returns 500 rows of which only
 * ELEVEN survive the `customsCode==='C00' && motCode===0 && partner2Code===0`
 * de-duplication — the other reporters are silently cut off. Query per reporter.
 */
export const SEMICONDUCTORS_CITE_ONLY = [
  {
    source_key: "OEC_SEMI_TRADE",
    name: "Observatory of Economic Complexity — BACI-mirrored HS4 cube",
    citation_prefix: "oecsemi-",
    licence: "cite-only (redistribute: false)",
    deep_link: (iso3: string) => `https://oec.world/en/profile/country/${iso3.toLowerCase()}`,
  },
  {
    source_key: "UN_COMTRADE_SEMI",
    name: "UN Comtrade — HS 8541/8542/8471 national filings",
    citation_prefix: "comtradesemi-",
    licence: "cite-only (redistribute: false)",
    deep_link: (iso3: string) =>
      `https://comtradeplus.un.org/TradeFlow?Frequency=A&Flows=M&CommodityCodes=8542&Partners=0&Reporters=${iso3}`,
  },
] as const;

/** OEC uses its own country ids ('namex','sabra') — join on the caption, never on a guessed ISO. */
const OEC_NAME_TO_ISO3: Record<string, string> = {
  Argentina: "ARG", Belize: "BLZ", Bolivia: "BOL", Brazil: "BRA", Chile: "CHL",
  Colombia: "COL", "Costa Rica": "CRI", Cuba: "CUB", "Dominican Republic": "DOM",
  Ecuador: "ECU", Guatemala: "GTM", Guyana: "GUY", Haiti: "HTI", Honduras: "HND",
  Jamaica: "JAM", Mexico: "MEX", Nicaragua: "NIC", Panama: "PAN", Paraguay: "PRY",
  Peru: "PER", "El Salvador": "SLV", Suriname: "SUR", "Trinidad and Tobago": "TTO",
  Uruguay: "URY", Venezuela: "VEN",
};

/** OEC HS4 keys are revision-prefixed: a bare 8542 returns 200 with an EMPTY data array. */
const OEC_HS4_IC = "168542";

export interface SemiScaleCheck {
  year: number;
  compared: number;
  /** iso3 → oec_usd / (baci_kusd × 1000). Must be ~1. */
  ratios: Map<string, number>;
  worstDeviation: number;
}

/**
 * (a) Verify the thousand-USD → USD scaling against OEC for one year.
 * Pass the BACI exports map in THOUSANDS of USD (i.e. the raw `v` sums).
 */
export async function oecScaleCheck(
  year: number,
  baciExportsKusd: Map<string, number>,
): Promise<SemiScaleCheck | null> {
  const url =
    "https://oec.world/api/olap-proxy/data.jsonrecords?cube=trade_i_baci_a_92" +
    `&drilldowns=Exporter+Country,Year&measures=Trade+Value&HS4=${OEC_HS4_IC}&Year=${year}`;
  const j = await fetchJson<{ data?: Array<Record<string, unknown>> }>(url, { timeoutMs: 60_000 });
  if (!j || !Array.isArray(j.data) || j.data.length === 0) {
    console.warn(`  [oec] ${year}: empty data array — no cross-check possible`);
    return null;
  }
  const ratios = new Map<string, number>();
  let worst = 0;
  for (const row of j.data) {
    const iso3 = OEC_NAME_TO_ISO3[String(row["Exporter Country"] ?? "")];
    if (!iso3) continue;
    const oec = Number(row["Trade Value"]);
    const kusd = baciExportsKusd.get(iso3);
    if (!Number.isFinite(oec) || kusd == null || kusd === 0) continue;
    const ratio = oec / (kusd * 1000);
    ratios.set(iso3, ratio);
    worst = Math.max(worst, Math.abs(ratio - 1));
  }
  return { year, compared: ratios.size, ratios, worstDeviation: worst };
}

export interface ComtradeFiling {
  iso3: string;
  /** Primary value in whole USD as filed. */
  usd: number;
  /** UN estimate rather than a national filing (isReported:false + legacyEstimationFlag>0). */
  isUnEstimate: boolean;
}

const ISO3_TO_M49_LOCAL: Record<string, string> = {
  ARG: "32", BLZ: "84", BOL: "68", BRA: "76", CHL: "152", COL: "170", CRI: "188",
  CUB: "192", DOM: "214", ECU: "218", GTM: "320", GUY: "328", HND: "340", HTI: "332",
  JAM: "388", MEX: "484", NIC: "558", PAN: "591", PER: "604", PRY: "600", SLV: "222",
  SUR: "740", TTO: "780", URY: "858", VEN: "862",
};

/**
 * (b) Which countries actually FILE chip trade to the UN, per reporter.
 * One call per reporter (the 500-row preview cap makes a batched call lie), and
 * §7.3 throttling: Comtrade 429s after ~7 rapid calls.
 */
export async function comtradeFilingView(
  year: number,
  hs = "8542",
  flow: "M" | "X" = "M",
): Promise<ComtradeFiling[]> {
  const out: ComtradeFiling[] = [];
  for (const iso3 of ISO3_COUNTRIES) {
    const m49 = ISO3_TO_M49_LOCAL[iso3];
    const url =
      "https://comtradeapi.un.org/public/v1/preview/C/A/HS" +
      `?reporterCode=${m49}&period=${year}&partnerCode=0&cmdCode=${hs}&flowCode=${flow}`;
    const j = await fetchJson<{ count?: number; data?: Array<Record<string, any>> }>(url, {
      timeoutMs: 60_000,
      retries: 1,
    });
    await sleep(3500); // §7.3: 429 after ~7 rapid calls.
    if (!j || !Array.isArray(j.data)) continue;
    if (j.data.length >= 500) {
      console.warn(`  [comtrade] ${iso3} ${year}: hit the 500-row preview cap — result untrusted`);
      continue;
    }
    // Rows duplicate across customs / mode-of-transport / second-partner breakdowns.
    const rows = j.data.filter(
      (r) => r.customsCode === "C00" && r.motCode === 0 && r.partner2Code === 0,
    );
    if (!rows.length) continue; // absent ≠ zero
    const r = rows[0];
    const usd = Number(r.primaryValue);
    if (!Number.isFinite(usd)) continue;
    out.push({
      iso3,
      usd,
      isUnEstimate: r.isReported === false && Number(r.legacyEstimationFlag ?? 0) > 0,
    });
  }
  return out;
}

// ════════════════════════════════════════════════════════════════════════════

/** Value-producing adapters only. Cite-only sources are exported separately. */
export const SEMICONDUCTORS_ADAPTERS: Adapter[] = [
  adapterBaciSemiTrade,
  adapterOpenAlexSemi,
  adapterUsgsSemiMinerals,
];

export { adapterBaciSemiTrade, adapterOpenAlexSemi, adapterUsgsSemiMinerals };
