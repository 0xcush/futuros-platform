/**
 * Health financing — WHO Global Health Expenditure Database (GHED).
 *
 * Futuros already knows how much a country spends on health as a share of GDP
 * (the World Bank's SH.XPD.CHEX.GD.ZS *is* this database, and OWID republishes
 * it a third time) and what PAHO derives from it. What no wired source carries
 * is the *structure* of that spending: how much of the government's own budget
 * goes to health, what share of current health expenditure is public, the real
 * per-capita levels in USD and in PPP international dollars, how much of the
 * bill is paid by donors, and the scheme mix (social insurance, voluntary
 * insurance, compulsory arrangements). That is what this adapter ingests — the
 * financing inputs behind the outcomes (catastrophic spending, UHC index) that
 * the WHO GHO adapter already provides.
 *
 * Access (keyless, verified live 2026-08-18):
 *   https://apps.who.int/nha/database/Home/IndicatorsDownload/en
 *   → 200, 38,924,260 bytes, Content-Disposition GHED_data.XLSX. No key, no
 *     cookie, no ETag and no Last-Modified (change detection has to be
 *     content-hash based). One download, one parse, every indicator below.
 *
 * Vintage, from the workbook's own `Version` sheet: "Last updated: December 12th,
 * 2025 · Year 2023 added for December 2025 update. Data for 2024 are preliminary
 * and subject to revision." Only CHL and COL have 2024 rows among our 25, so we
 * **cap the series at 2023**: a single-country preliminary vintage is not a
 * comparable latest year, and it also keeps us aligned with the GHO mirror used
 * for the citations.
 *
 * Shape gotchas, all measured on the real file:
 *   - The `Data` sheet is 4,613 rows × 4,120 columns (`A1:FBL4613`) and its
 *     sheet XML inflates to 142 MB. Feeding that through a generic grid builder
 *     (`XLSX.read` / `sheet_to_json`) blows memory and time, so this module
 *     streams `xl/worksheets/sheet1.xml` row by row out of the ZIP and keeps
 *     only the ~16 columns it needs.
 *   - Rows are sparse and cells are addressed by reference, not position: row 2
 *     carries 362 of 4,120 cells. Column letters (`A`…`FBL`) must be converted
 *     to indices; a missing value is an ABSENT CELL, not "" or "NULL".
 *   - Text cells carry `t="s"` and their `<v>` is an index into
 *     `xl/sharedStrings.xml` (8.4 MB). Header row 1 is entirely shared strings,
 *     so the variable-code → column map is built from it.
 *   - `code` is ISO3 and matched all 25 Futuros geos exactly — no name matching.
 *   - Numbers appear in scientific notation (`5.2187E-2`); `Number()` handles it.
 *   - Coverage is NOT uniform: VEN only starts in 2018 (6 points), CUB's USD
 *     per-capita series stop at 2020, PER's external-financing series stops at
 *     2019. Latest-value logic downstream must be per country, never a global
 *     "latest year".
 *
 * Deliberate omissions (they would duplicate a fact the corpus already has):
 *   - `che_gdp` — already twice in the corpus (`sh_xpd_chex_gd_zs` and
 *     `owid_health_expenditure`); the World Bank series is byte-identical to
 *     GHED's own (BRA 2023 = 9.73092747 in all three).
 *   - `oops_che`, `gghed_gdp`, `pvtd_gdp` — same concept as
 *     `paho_out_of_pocket_expenditure`, `paho_public_health_expenditure_gdp`
 *     and `paho_private_health_expenditure_gdp`.
 *   - `dom_che` — identically 100 − `ext_che`.
 *   - `vpp_che` — numerically identical to `vhi_che` in 545 of our 584 rows;
 *     only the scheme-side `vhi_che` (HF.2.1) is shipped, so one fact is not
 *     counted twice.
 *   - PHC and disease-split series (`phc_che` 10/25, `gghed_phc_gghed` 8/25,
 *     `dis*_che` 3/25) — below or barely at the coverage floor for LATAM.
 *
 * Citations: WHO's GHO OData API republishes 11 of these GHED codes per country
 * with byte-identical values, so those indicators cite the exact per-country
 * record (`ghoapi.azureedge.net/api/<CODE>?$filter=SpatialDim eq '<ISO3>'`,
 * verified 200 + non-empty for all of them). GHO carries NO PPP per-capita
 * series (all five PPP codes return `{"value":[]}`) and no scheme-mix or macro
 * codes, so those five cite the GHED file itself — the artifact that literally
 * contains the row. There is no working per-country GHED deep link:
 * `apps.who.int/nha/database/country_profile/<ISO3>/en` returns HTTP 200 with
 * the who.int "page not found" shell (identical bytes for BRA, HTI and ZZZ), and
 * the real country profile is a parameterless Power BI embed.
 *
 * Licence: WHO publishing policy → CC BY-NC-SA 3.0 IGO. Non-commercial AND
 * share-alike; recorded as `non-commercial` (the stricter leg the registry
 * vocabulary can express) with the share-alike obligation stated in the source
 * record's methodology text.
 */
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchBuffer, toSeries, unzipFindCsv,
} from "../../lib";

/** The one download. Redirect-free, keyless; ~39 MB. */
const DOWNLOAD_URL = "https://apps.who.int/nha/database/Home/IndicatorsDownload/en";

/** 2024 exists only for CHL and COL and the file flags it preliminary. */
const MAX_YEAR = 2023;

/** GHO OData mirror — a real per-country record, for the codes GHO republishes. */
function ghoUrl(ghoCode: string, iso3: string): string {
  return (
    `https://ghoapi.azureedge.net/api/${encodeURIComponent(ghoCode)}` +
    `?$filter=SpatialDim%20eq%20'${iso3}'`
  );
}

interface Pick {
  /** GHED `variable code` — the column header in the Data sheet. */
  code: string;
  id: string;
  label_es: string;
  /** Verbatim from the workbook's Codebook sheet (`variable name`). */
  label_en: string;
  unit: string;
  good_direction: "up" | "down" | "neutral";
  pillars: string[];
  /** GHO indicator code when the OData API republishes this series. */
  gho?: string;
}

/**
 * 14 picks. `label_en` is the Codebook's own `variable name`, `unit` follows the
 * Codebook's `unit`/`currency` columns (Percentage → the stated denominator;
 * Ones + US$ / International $ (PPP) → per-capita currency levels).
 */
const PICKS: Pick[] = [
  {
    code: "gghed_gge", id: "ghed_gghed_gge",
    label_es: "Gasto público interno en salud (GGHE-D) como % del gasto público total (GGE)",
    label_en: "Domestic General Government Health Expenditure (GGHE-D) as % General Government Expenditure (GGE)",
    unit: "% del gasto público total", good_direction: "up",
    pillars: ["salud", "trabajo-economia"], gho: "GHED_GGHE-DGGE_SHA2011",
  },
  {
    code: "gghed_che", id: "ghed_gghed_che",
    label_es: "Gasto público interno en salud (GGHE-D) como % del gasto corriente en salud (CHE)",
    label_en: "Domestic General Government Health Expenditure (GGHE-D) as % Current Health Expenditure (CHE)",
    unit: "% del gasto corriente en salud", good_direction: "up",
    pillars: ["salud"], gho: "GHED_GGHE-DCHE_SHA2011",
  },
  {
    code: "pvtd_che", id: "ghed_pvtd_che",
    label_es: "Gasto privado interno en salud (PVT-D) como % del gasto corriente en salud (CHE)",
    label_en: "Domestic Private Health Expenditure (PVT-D) as % Current Health Expenditure (CHE)",
    unit: "% del gasto corriente en salud", good_direction: "neutral",
    pillars: ["salud"], gho: "GHED_PVT-DCHE_SHA2011",
  },
  {
    code: "che_ppp_pc", id: "ghed_che_ppp_pc",
    label_es: "Gasto corriente en salud (CHE) per cápita, en $ internacionales corrientes (PPA)",
    label_en: "Current Health Expenditure (CHE), in current international $ (PPP) per capita",
    unit: "$ internacionales PPA per cápita", good_direction: "up",
    pillars: ["salud"],
  },
  {
    code: "gghed_ppp_pc", id: "ghed_gghed_ppp_pc",
    label_es: "Gasto público interno en salud (GGHE-D) per cápita, en $ internacionales corrientes (PPA)",
    label_en: "Domestic General Government Health Expenditure (GGHE-D), in current international $ (PPP) per capita",
    unit: "$ internacionales PPA per cápita", good_direction: "up",
    pillars: ["salud"],
  },
  {
    code: "che_pc_usd", id: "ghed_che_pc_usd",
    label_es: "Gasto corriente en salud (CHE) per cápita, en US$",
    label_en: "Current Health Expenditure (CHE) per Capita in US$",
    unit: "US$ corrientes per cápita", good_direction: "up",
    pillars: ["salud"], gho: "GHED_CHE_pc_US_SHA2011",
  },
  {
    code: "gghed_pc_usd", id: "ghed_gghed_pc_usd",
    label_es: "Gasto público interno en salud (GGHE-D) per cápita, en US$",
    label_en: "Domestic General Government Health Expenditure (GGHE-D) per Capita in US$",
    unit: "US$ corrientes per cápita", good_direction: "up",
    pillars: ["salud"], gho: "GHED_GGHE-D_pc_US_SHA2011",
  },
  {
    code: "oop_pc_usd", id: "ghed_oop_pc_usd",
    label_es: "Gasto de bolsillo en salud (OOPS) per cápita, en US$",
    label_en: "Out-of-Pocket Expenditure (OOPS) per Capita in US$",
    unit: "US$ corrientes per cápita", good_direction: "down",
    pillars: ["salud", "cohesion-social-inclusion"], gho: "GHED_OOP_pc_US_SHA2011",
  },
  {
    code: "ext_che", id: "ghed_ext_che",
    label_es: "Financiamiento externo de la salud (EXT) como % del gasto corriente en salud (CHE)",
    label_en: "External Health Expenditure (EXT) as % of Current Health Expenditure (CHE)",
    unit: "% del gasto corriente en salud", good_direction: "down",
    pillars: ["salud"], gho: "GHED_EXTCHE_SHA2011",
  },
  {
    code: "ext_pc_usd", id: "ghed_ext_pc_usd",
    label_es: "Financiamiento externo de la salud (EXT) per cápita, en US$",
    label_en: "External Health Expenditure (EXT) per Capita in US$",
    unit: "US$ corrientes per cápita", good_direction: "down",
    pillars: ["salud"], gho: "GHED_EXT_pc_US_SHA2011",
  },
  {
    code: "shi_che", id: "ghed_shi_che",
    label_es: "Seguridad social en salud (SHI) como % del gasto corriente en salud (CHE)",
    label_en: "Social Health Insurance (SHI) as % of Current Health Expenditure (CHE)",
    unit: "% del gasto corriente en salud", good_direction: "neutral",
    pillars: ["salud", "trabajo-economia"],
  },
  {
    code: "vhi_che", id: "ghed_vhi_che",
    label_es: "Seguros voluntarios de salud (VHI) como % del gasto corriente en salud (CHE)",
    label_en: "Voluntary Health Insurance (VHI) as % of Current Health Expenditure (CHE)",
    unit: "% del gasto corriente en salud", good_direction: "neutral",
    pillars: ["salud"],
  },
  {
    code: "cfa_che", id: "ghed_cfa_che",
    label_es: "Esquemas de financiamiento obligatorio (CFA) como % del gasto corriente en salud (CHE)",
    label_en: "Compulsory Financing Arrangements (CFA) as % of Current Health Expenditure (CHE)",
    unit: "% del gasto corriente en salud", good_direction: "neutral",
    pillars: ["salud"],
  },
  {
    code: "gge_gdp", id: "ghed_gge_gdp",
    label_es: "Gasto público total (GGE) como % del PIB",
    label_en: "General Government Expenditure (GGE) as % Gross Domestic Product (GDP)",
    unit: "% del PIB", good_direction: "neutral",
    pillars: ["trabajo-economia"],
  },
];

// ─── minimal XLSX reading (the Data sheet is too wide for a grid builder) ────

/** "A" → 0, "Z" → 25, "AA" → 26 … "FBL" → 4119. */
function colIndex(letters: string): number {
  let n = 0;
  for (let i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
  return n - 1;
}

const ENTITIES: Record<string, string> = {
  "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'",
};
function unescapeXml(s: string): string {
  return s.includes("&") ? s.replace(/&(?:amp|lt|gt|quot|apos);/g, (m) => ENTITIES[m]) : s;
}

/** `xl/sharedStrings.xml` → the shared-string table (rich-text runs concatenated). */
function parseSharedStrings(xml: string): string[] {
  const out: string[] = [];
  const chunks = xml.split("<si>");
  for (let i = 1; i < chunks.length; i++) {
    const end = chunks[i].indexOf("</si>");
    const si = end < 0 ? chunks[i] : chunks[i].slice(0, end);
    let text = "";
    for (const m of si.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)) text += m[1];
    out.push(unescapeXml(text));
  }
  return out;
}

interface Cell { col: number; value: string; shared: boolean }

/** One `<row>`'s cells, addressed by column index. Sparse and out of order. */
function parseRow(rowXml: string): Cell[] {
  const cells: Cell[] = [];
  const parts = rowXml.split("<c ");
  for (let i = 1; i < parts.length; i++) {
    const p = parts[i];
    const ref = /^r="([A-Z]+)\d+"/.exec(p);
    if (!ref) continue;
    const tagEnd = p.indexOf(">");
    const shared = tagEnd > 0 && p.slice(0, tagEnd).includes('t="s"');
    const v = /<v>([^<]*)<\/v>/.exec(p);
    if (!v) continue;                       // style-only cell: no value at all
    cells.push({ col: colIndex(ref[1]), value: v[1], shared });
  }
  return cells;
}

/** Resolve a sheet name to its part path via workbook.xml + its rels. */
function sheetPath(zip: Buffer, sheetName: string): string | null {
  const wb = unzipFindCsv(zip, (n) => n === "xl/workbook.xml")?.toString("utf8");
  const rels = unzipFindCsv(zip, (n) => n === "xl/_rels/workbook.xml.rels")?.toString("utf8");
  if (!wb || !rels) return null;
  const sheet = new RegExp(`<sheet[^>]*name="${sheetName}"[^>]*r:id="([^"]+)"`).exec(wb);
  if (!sheet) return null;
  const rel = new RegExp(`Id="${sheet[1]}"[^>]*Target="([^"]+)"`).exec(rels);
  if (!rel) return null;
  return "xl/" + rel[1].replace(/^\.?\//, "");
}

export const adapterWHOGHED: Adapter = {
  name: "WHO Global Health Expenditure Database",
  run: async () => {
    const raw = await fetchBuffer(DOWNLOAD_URL, { timeoutMs: 300_000, retries: 1 });
    if (!raw) {
      console.warn("  [who-ghed] GHED_data.XLSX download failed");
      return [];
    }
    const zip = Buffer.from(raw);

    let sheet: Buffer | null = null;
    let shared: string[] = [];
    try {
      const path = sheetPath(zip, "Data");
      if (!path) {
        console.warn("  [who-ghed] no 'Data' sheet in the workbook — layout changed");
        return [];
      }
      sheet = unzipFindCsv(zip, (n) => n === path);
      const ss = unzipFindCsv(zip, (n) => n === "xl/sharedStrings.xml");
      if (!sheet || !ss) {
        console.warn("  [who-ghed] workbook parts unreadable (sheet or sharedStrings)");
        return [];
      }
      shared = parseSharedStrings(ss.toString("utf8"));
    } catch (e) {
      console.warn(`  [who-ghed] workbook unreadable: ${(e as Error).message}`);
      return [];
    }

    const ours = new Set<string>(ISO3_COUNTRIES as readonly string[]);
    const wanted = new Map<string, Pick>(PICKS.map((p) => [p.code, p]));
    /** column index → the pick it feeds. Built from header row 1. */
    const colToPick = new Map<number, Pick>();
    let codeCol = -1;
    let yearCol = -1;
    /** pick id → iso3 → year → value. */
    const store = new Map<string, Map<string, Map<number, number>>>();
    for (const p of PICKS) store.set(p.id, new Map());

    // Stream `<row>` elements: 4,613 rows / 142 MB of XML, never materialized whole.
    const ROW_OPEN = Buffer.from("<row ");
    const ROW_CLOSE = Buffer.from("</row>");
    let cursor = 0;
    let rowNo = 0;
    while (cursor < sheet.length) {
      const start = sheet.indexOf(ROW_OPEN, cursor);
      if (start < 0) break;
      const close = sheet.indexOf(ROW_CLOSE, start);
      const nextOpen = sheet.indexOf(ROW_OPEN, start + ROW_OPEN.length);
      // A self-closing `<row r="N"/>` has no `</row>`: stop at the next row
      // instead, and resume the scan AT it so the row is not skipped.
      let end: number;
      if (close >= 0 && (nextOpen < 0 || close < nextOpen)) {
        end = close;
        cursor = close + ROW_CLOSE.length;
      } else {
        end = nextOpen < 0 ? sheet.length : nextOpen;
        cursor = end;
        if (nextOpen < 0) cursor = sheet.length;
      }
      const rowXml = sheet.toString("utf8", start, end);
      rowNo++;

      const cells = parseRow(rowXml);
      if (rowNo === 1) {
        for (const c of cells) {
          const name = c.shared ? shared[Number(c.value)] : c.value;
          if (name === "code") codeCol = c.col;
          else if (name === "year") yearCol = c.col;
          const pick = wanted.get(name);
          if (pick) colToPick.set(c.col, pick);
        }
        if (codeCol < 0 || yearCol < 0) {
          console.warn("  [who-ghed] header row has no 'code'/'year' column — layout changed");
          return [];
        }
        for (const p of PICKS) {
          if (![...colToPick.values()].includes(p)) {
            console.warn(`  [who-ghed] variable '${p.code}' absent from the Data sheet`);
          }
        }
        continue;
      }

      let iso3 = "";
      let year = 0;
      const values: Array<[Pick, number]> = [];
      for (const c of cells) {
        if (c.col === codeCol) {
          iso3 = c.shared ? shared[Number(c.value)] : c.value;
        } else if (c.col === yearCol) {
          year = Number(c.value);
        } else {
          const pick = colToPick.get(c.col);
          if (!pick || c.shared) continue;
          const v = Number(c.value);
          if (Number.isFinite(v)) values.push([pick, v]);
        }
      }
      if (!ours.has(iso3) || !Number.isFinite(year) || year < 2000 || year > MAX_YEAR) continue;
      for (const [pick, v] of values) {
        const byIso = store.get(pick.id)!;
        let byYear = byIso.get(iso3);
        if (!byYear) { byYear = new Map(); byIso.set(iso3, byYear); }
        byYear.set(year, v);
      }
    }

    const out: IndicatorData[] = [];
    for (const p of PICKS) {
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso3, byYear] of store.get(p.id)!) {
        const series = toSeries([...byYear].map(([year, value]) => ({ year, value })));
        if (series.length >= 2) byCountry.set(iso3, series);   // a point is not a series
      }
      if (byCountry.size < 8) {
        console.warn(`  [who-ghed] ${p.id}: only ${byCountry.size} countries — skipped`);
        continue;
      }
      const gho = p.gho;
      const spec: IndicatorSpec = {
        id: p.id,
        label_es: p.label_es,
        label_en: p.label_en,
        unit: p.unit,
        good_direction: p.good_direction,
        pillars: p.pillars,
        source_key: "WHO_GHED",
        source_name: "OMS · Base de datos mundial de gasto en salud (GHED)",
        citation_prefix: `ghed-${p.code.replace(/_/g, "")}`,
        // Per-country GHO record where GHO mirrors the code; otherwise the GHED
        // file itself, which is the artifact that contains the row.
        source_url: (iso3: string) => (gho ? ghoUrl(gho, iso3) : DOWNLOAD_URL),
      };
      out.push({ spec, byCountry });
    }
    return out;
  },
};
