/**
 * Health inequality — WHO Health Inequality Data Repository (HIDR).
 *
 * Futuros can already say how a country performs on a health or service
 * indicator. It could not say WHO inside the country gets that performance.
 * HIDR is the one global repository that publishes the disaggregated
 * estimates — by wealth quintile, urban/rural, sex, education — for ~62
 * datasets built from DHS, MICS, UN IGME, the SDG database and the GHO. This
 * adapter turns those subgroup estimates into INEQUALITY SUMMARY MEASURES: one
 * gap per country-year, so the tile answers "how wide is the gap" and not "what
 * is the national average", which Futuros already has elsewhere.
 *
 * Access (keyless, verified live 2026-08-18):
 *   GET https://datasafe-h5afbhf4gwctabaa.z01.azurefd.net/api/download/TOP/<dataset_id>/data
 *   → 200, an .xlsx (sheets `Data` + `About`). No key, no cookie, no account.
 *   HEAD returns 405 — always GET. There is no CSV variant (`/csv`, `/metadata`
 *   → 404 application/problem+json). Version listing, useful for freshness:
 *   GET .../api/Files/TOP/<dataset_id>  → versions[], latest observed 2025-12-12.
 *   The dataset index is https://srhdpeuwpubsa.blob.core.windows.net/whdh/HIDR/hidr_datasetid.csv
 *   (62 datasets); we ship only the six that cover the 25 Futuros geographies.
 *
 * The documented OData feed (frontdoor-r5quteqglawbs.azurefd.net/HEM/...) is
 * DEAD — 404 on every variant, including `$metadata`, as of 2026-08-18 — even
 * though the instructions page still advertises it. Do not build on it.
 *
 * Shape gotchas, all observed in the files:
 *   - **HIDR publishes NO summary measures.** The 24-column `Data` sheet carries
 *     only subgroup estimates; WHO computes difference/ratio/PAF inside its HEAT
 *     desktop tool, not in the repository. Every number this adapter emits is
 *     therefore DERIVED here from two published estimates (see `derive`), never
 *     read from a "difference" column that does not exist.
 *   - Files are big (rep_dhs_unicef_rmnch 50 MB, rep_sdg 47 MB, rep_imm 47 MB)
 *     and SheetJS peaks past 3 GB RSS on one of them. So the sheet is streamed:
 *     the zip member is inflated through a node stream and rows are matched out
 *     of the XML as they arrive (~210 MB RSS, ~5 s for the 47 MB file).
 *   - The header is read BY NAME, never by position: the income column ships as
 *     `wbincome2025` (a year suffix the published dictionary does not show), so
 *     column count and naming can drift between editions.
 *   - The same dimension is spelled differently per dataset — `Economic status`
 *     in rep_nut/rep_sdg/rep_igme_u5mr but `Economic status (wealth quintile)`
 *     in rep_imm. The pick carries the exact string.
 *   - `Subnational region` rows (hundreds of subgroups per country) are excluded.
 *
 * Licence: CC BY-NC-SA 3.0 IGO (WHO's default publishing licence). The
 * NonCommercial clause is real and stricter than CC BY — recorded as
 * `non-commercial` in the source record. Upstream credit chains through to the
 * `source` column of each row (UN IGME, DHS Program, UNICEF MICS, ICEH, JMP).
 */
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchBuffer, toSeries,
} from "../../lib";
import { createInflateRaw, inflateRawSync } from "node:zlib";

const DOWNLOAD = (datasetId: string) =>
  `https://datasafe-h5afbhf4gwctabaa.z01.azurefd.net/api/download/TOP/${datasetId}/data`;

// ─── A streaming .xlsx row reader ────────────────────────────────────────────
// Only what HIDR's files need: one sheet, shared strings, numbers and strings.
// `unzipFindCsv` in lib.ts inflates a whole member into memory; a 47 MB member
// expands past 600 MB of XML, so the sheet gets its own streaming path here.

interface ZipEntry { name: string; method: number; compSize: number; dataStart: number }

/** Walk the central directory. Returns [] for a truncated/unsupported archive. */
function zipEntries(buf: Buffer): ZipEntry[] {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return [];
  let count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  if (p === 0xffffffff || count === 0xffff) {          // zip64 locator
    const loc = eocd - 20;
    if (loc < 0 || buf.readUInt32LE(loc) !== 0x07064b50) return [];
    const z64 = Number(buf.readBigUInt64LE(loc + 8));
    count = Number(buf.readBigUInt64LE(z64 + 32));
    p = Number(buf.readBigUInt64LE(z64 + 48));
  }
  const out: ZipEntry[] = [];
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    let compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    let localOff = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    if (localOff === 0xffffffff || compSize === 0xffffffff) {   // zip64 extra
      let q = p + 46 + nameLen;
      const end = q + extraLen;
      while (q + 4 <= end) {
        const hid = buf.readUInt16LE(q), hsz = buf.readUInt16LE(q + 2);
        if (hid === 0x0001) {
          let r = q + 4;
          if (buf.readUInt32LE(p + 24) === 0xffffffff) r += 8;
          if (compSize === 0xffffffff) { compSize = Number(buf.readBigUInt64LE(r)); r += 8; }
          if (localOff === 0xffffffff) { localOff = Number(buf.readBigUInt64LE(r)); r += 8; }
        }
        q += 4 + hsz;
      }
    }
    if (buf.readUInt32LE(localOff) !== 0x04034b50) break;
    const dataStart =
      localOff + 30 + buf.readUInt16LE(localOff + 26) + buf.readUInt16LE(localOff + 28);
    out.push({ name, method, compSize, dataStart });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

function readEntry(buf: Buffer, e: ZipEntry): Buffer {
  const comp = buf.subarray(e.dataStart, e.dataStart + e.compSize);
  return e.method === 0 ? Buffer.from(comp) : inflateRawSync(comp);
}

/** Inflate one member through a stream, handing decoded text on as it arrives. */
function streamEntry(buf: Buffer, e: ZipEntry, onChunk: (s: string) => void): Promise<void> {
  const comp = buf.subarray(e.dataStart, e.dataStart + e.compSize);
  if (e.method === 0) { onChunk(comp.toString("utf8")); return Promise.resolve(); }
  return new Promise<void>((resolve, reject) => {
    const inf = createInflateRaw();
    inf.setEncoding("utf8");
    inf.on("data", (c) => onChunk(String(c)));
    inf.on("end", () => resolve());
    inf.on("error", reject);
    inf.end(comp);
  });
}

const XML_ENT: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'" };
function decodeXml(s: string): string {
  if (!s.includes("&")) return s;
  return s
    .replace(/&(lt|gt|quot|apos);/g, (m) => XML_ENT[m])
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&amp;/g, "&");
}

/** "AB" → 27. Sheet cells carry their column letter, and gaps are common. */
function colIndex(letters: string): number {
  let n = 0;
  for (let i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
  return n - 1;
}

const ROW_RE = /<row[^>]*>([\s\S]*?)<\/row>/g;
const CELL_RE = /<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;

type Row = Record<string, string | number | null>;

/**
 * Stream one .xlsx worksheet, calling `onRow` with a header-keyed object per
 * data row. Row 1 is taken as the header and read BY NAME downstream.
 */
async function streamXlsxRows(
  buf: Buffer, sheetName: string, onRow: (row: Row) => void,
): Promise<number> {
  const entries = zipEntries(buf);
  if (!entries.length) throw new Error("not a readable zip");
  const byName = new Map(entries.map((e) => [e.name, e]));

  // workbook.xml + its rels resolve the sheet NAME to a worksheet part; HIDR
  // always ships Data first, but the mapping is cheap and drift-proof.
  const wbEntry = byName.get("xl/workbook.xml");
  const relsEntry = byName.get("xl/_rels/workbook.xml.rels");
  let sheetPath = "xl/worksheets/sheet1.xml";
  if (wbEntry && relsEntry) {
    const wb = readEntry(buf, wbEntry).toString("utf8");
    const rels = readEntry(buf, relsEntry).toString("utf8");
    const sheet = [...wb.matchAll(/<sheet[^>]*\/?>/g)]
      .find((m) => decodeXml(/name="([^"]*)"/.exec(m[0])?.[1] ?? "") === sheetName);
    const rid = sheet ? /r:id="([^"]*)"/.exec(sheet[0])?.[1] : undefined;
    const rel = rid
      ? [...rels.matchAll(/<Relationship[^>]*>/g)].find((m) => m[0].includes(`Id="${rid}"`))
      : undefined;
    const target = rel ? /Target="([^"]*)"/.exec(rel[0])?.[1] : undefined;
    if (target) sheetPath = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
  }
  const sheetEntry = byName.get(sheetPath);
  if (!sheetEntry) throw new Error(`no worksheet part ${sheetPath}`);

  const shared: string[] = [];
  const ssEntry = byName.get("xl/sharedStrings.xml");
  if (ssEntry) {
    const ss = readEntry(buf, ssEntry).toString("utf8");
    for (const si of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
      let s = "";
      for (const t of si[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)) s += t[1];
      shared.push(decodeXml(s));
    }
  }

  let carry = "";
  let header: string[] = [];
  let seen = 0;
  await streamEntry(buf, sheetEntry, (chunk) => {
    carry += chunk;
    let consumed = 0;
    ROW_RE.lastIndex = 0;
    for (const rm of carry.matchAll(ROW_RE)) {
      consumed = rm.index! + rm[0].length;
      const cells: Array<string | number | null> = [];
      CELL_RE.lastIndex = 0;
      let cm: RegExpExecArray | null;
      while ((cm = CELL_RE.exec(rm[1]))) {
        const attrs = cm[2] ?? "";
        const inner = cm[3] ?? "";
        const vm = /<v>([\s\S]*?)<\/v>/.exec(inner);
        let v: string | number | null;
        if (/t="s"/.test(attrs)) {
          v = vm ? shared[Number(vm[1])] ?? null : null;
        } else if (/t="(?:str|inlineStr)"/.test(attrs)) {
          const tm = /<t[^>]*>([\s\S]*?)<\/t>/.exec(inner);
          v = tm ? decodeXml(tm[1]) : vm ? decodeXml(vm[1]) : null;
        } else {
          v = vm && vm[1] !== "" ? Number(vm[1]) : null;
        }
        cells[colIndex(cm[1])] = v;
      }
      seen++;
      if (seen === 1) { header = cells.map((c) => String(c ?? "")); continue; }
      const row: Row = {};
      for (let i = 0; i < header.length; i++) row[header[i]] = cells[i] ?? null;
      onRow(row);
    }
    carry = carry.slice(consumed);
  });
  return Math.max(0, seen - 1);
}

// ─── What we ship ────────────────────────────────────────────────────────────

type Measure = "difference" | "ratio";

interface Pick {
  id: string;
  dataset: string;
  /** `indicator_abbr` in the file. */
  abbr: string;
  /** `dimension` in the file — spelled per dataset, match exactly. */
  dimension: string;
  measure: Measure;
  /** The `indicator_name` observed in the file; a drift is reported, not silently used. */
  expectName: string;
  label_es: string;
  unit: string;
  pillars: string[];
  citation_prefix: string;
}

/** Phrase appended to the file's own English indicator_name to state the measure. */
const MEASURE_EN: Record<string, string> = {
  // No em-dash: these strings reach citations.json via label_en, and
  // check-emdash-drift is a build gate on the generated artifact.
  wealth_difference: "· absolute difference between the poorest and richest wealth quintile",
  wealth_ratio: "· ratio between the poorest and richest wealth quintile",
  residence_difference: "· absolute urban-rural difference",
  sex_difference: "· absolute difference between the male and the female subgroup",
};
const measureKey = (p: Pick) =>
  `${p.dimension === "Sex" ? "sex" : p.dimension === "Place of residence" ? "residence" : "wealth"}_${p.measure}`;

const PP = "puntos porcentuales";
const P1000 = "puntos por 1.000 nacidos vivos";
const RATIO = "razón (veces)";

const PICKS: Pick[] = [
  // ── UN IGME, the only ANNUAL modelled wealth-quintile series in HIDR ──────
  {
    id: "hidr_u5mr_wealth_gap", dataset: "rep_igme_u5mr", abbr: "u5mr",
    dimension: "Economic status", measure: "difference",
    expectName: "Under-five mortality rate (deaths per 1000 live births)",
    label_es:
      "Brecha por quintil de riqueza en la mortalidad de menores de 5 años (diferencia absoluta Q1−Q5)",
    unit: P1000, pillars: ["salud", "cohesion-social-inclusion"],
    citation_prefix: "hidr-u5mrwealth",
  },
  {
    id: "hidr_u5mr_wealth_ratio", dataset: "rep_igme_u5mr", abbr: "u5mr",
    dimension: "Economic status", measure: "ratio",
    expectName: "Under-five mortality rate (deaths per 1000 live births)",
    label_es:
      "Razón de mortalidad de menores de 5 años entre el quintil más pobre y el más rico (Q1/Q5)",
    unit: RATIO, pillars: ["salud", "cohesion-social-inclusion"],
    citation_prefix: "hidr-u5mrratio",
  },
  {
    id: "hidr_u5mr_sex_gap", dataset: "rep_igme_u5mr", abbr: "u5mr",
    dimension: "Sex", measure: "difference",
    expectName: "Under-five mortality rate (deaths per 1000 live births)",
    label_es:
      "Diferencia absoluta entre niños y niñas en la mortalidad de menores de 5 años",
    unit: P1000, pillars: ["salud"], citation_prefix: "hidr-u5mrsex",
  },
  // ── SDG database: urban-rural service gaps + the wealth gap in schooling ──
  {
    id: "hidr_electricity_urban_rural_gap", dataset: "rep_sdg", abbr: "EG_ACS_ELEC",
    dimension: "Place of residence", measure: "difference",
    expectName: "7.1.1 Population with access to electricity (%)",
    label_es: "Brecha urbano-rural en el acceso a electricidad (diferencia absoluta)",
    unit: PP, pillars: ["infraestructura", "cohesion-social-inclusion"],
    citation_prefix: "hidr-elecgap",
  },
  {
    id: "hidr_clean_fuels_urban_rural_gap", dataset: "rep_sdg", abbr: "EG_EGY_CLEAN",
    dimension: "Place of residence", measure: "difference",
    expectName: "7.1.2 Population with primary reliance on clean fuels and technology (%)",
    label_es:
      "Brecha urbano-rural en el uso de combustibles y tecnologías limpias para cocinar (diferencia absoluta)",
    unit: PP, pillars: ["infraestructura", "medio-ambiente-clima"],
    citation_prefix: "hidr-cleanfuelgap",
  },
  {
    id: "hidr_sanitation_urban_rural_gap", dataset: "rep_sdg", abbr: "SP_ACS_BSRVSAN",
    dimension: "Place of residence", measure: "difference",
    expectName: "1.4.1 Population using basic sanitation services (%)",
    label_es: "Brecha urbano-rural en el saneamiento básico (diferencia absoluta)",
    unit: PP, pillars: ["infraestructura", "salud"], citation_prefix: "hidr-sangap",
  },
  {
    id: "hidr_water_urban_rural_gap", dataset: "rep_sdg", abbr: "SP_ACS_BSRVH2O",
    dimension: "Place of residence", measure: "difference",
    expectName: "1.4.1 Population using basic drinking water services (%)",
    label_es: "Brecha urbano-rural en el agua potable básica (diferencia absoluta)",
    unit: PP, pillars: ["infraestructura", "salud"], citation_prefix: "hidr-watergap",
  },
  {
    id: "hidr_upper_secondary_wealth_gap", dataset: "rep_sdg", abbr: "SE_TOT_CPLR_UPPSEC",
    dimension: "Economic status", measure: "difference",
    expectName: "4.1.2 Completion rate (%) - Upper secondary education",
    label_es:
      "Brecha por quintil de riqueza en la finalización de la educación media superior (diferencia absoluta Q5−Q1)",
    unit: PP, pillars: ["educacion", "cohesion-social-inclusion"],
    citation_prefix: "hidr-uppsecgap",
  },
  // ── GHO health-care access ────────────────────────────────────────────────
  {
    id: "hidr_hypertension_treatment_sex_gap", dataset: "rep_gho_hc", abbr: "NCD_HYP_TREATMENT_C",
    dimension: "Sex", measure: "difference",
    expectName:
      "Hypertension treatment coverage among adults aged 30-79 with hypertension (crude) (%)",
    label_es:
      "Diferencia absoluta entre hombres y mujeres en la cobertura de tratamiento de la hipertensión (30-79 años)",
    unit: PP, pillars: ["salud"], citation_prefix: "hidr-hypsexgap",
  },
  {
    id: "hidr_diabetes_treatment_sex_gap", dataset: "rep_gho_hc",
    abbr: "NCD_DIABETES_TREATMENT_CRUDE", dimension: "Sex", measure: "difference",
    expectName: "Diabetes treatment coverage (30+ years) (crude) (%)",
    label_es:
      "Diferencia absoluta entre hombres y mujeres en la cobertura de tratamiento de la diabetes (30+ años)",
    unit: PP, pillars: ["salud"], citation_prefix: "hidr-diabsexgap",
  },
  {
    id: "hidr_catastrophic_spending_urban_rural_gap", dataset: "rep_gho_hc",
    abbr: "FINPROTECTION_CATA_TOT_10_POP", dimension: "Place of residence",
    measure: "difference",
    expectName:
      "Financial hardship: Population with household spending on health greater than 10% of total household budget (%)",
    label_es:
      "Brecha urbano-rural en el gasto catastrófico en salud (>10% del presupuesto del hogar, diferencia absoluta)",
    unit: PP, pillars: ["salud", "cohesion-social-inclusion"],
    citation_prefix: "hidr-catagap",
  },
  // ── Survey-derived wealth gaps (DHS / MICS) — irregular years, ≥2 enforced ─
  {
    id: "hidr_dtp3_wealth_gap", dataset: "rep_imm", abbr: "vdpt",
    dimension: "Economic status (wealth quintile)", measure: "difference",
    expectName: "DTP3 immunization coverage among one-year-olds (%)",
    label_es:
      "Brecha por quintil de riqueza en la cobertura de DTP3 en menores de 1 año (diferencia absoluta Q5−Q1)",
    unit: PP, pillars: ["salud", "cohesion-social-inclusion"],
    citation_prefix: "hidr-dtp3gap",
  },
  {
    id: "hidr_measles_wealth_gap", dataset: "rep_imm", abbr: "vmsl",
    dimension: "Economic status (wealth quintile)", measure: "difference",
    expectName: "Measles immunization coverage among one-year-olds (%)",
    label_es:
      "Brecha por quintil de riqueza en la cobertura de vacunación contra el sarampión en menores de 1 año (diferencia absoluta Q5−Q1)",
    unit: PP, pillars: ["salud", "cohesion-social-inclusion"],
    citation_prefix: "hidr-mslgap",
  },
  {
    id: "hidr_stunting_wealth_gap", dataset: "rep_nut", abbr: "stunting",
    dimension: "Economic status", measure: "difference",
    expectName: "Stunting prevalence among children aged <5 years (%)",
    label_es:
      "Brecha por quintil de riqueza en la desnutrición crónica infantil (diferencia absoluta Q1−Q5)",
    unit: PP, pillars: ["salud", "cohesion-social-inclusion"],
    citation_prefix: "hidr-stuntgap",
  },
  {
    id: "hidr_skilled_birth_wealth_gap", dataset: "rep_dhs_unicef_rmnch",
    abbr: "RH_DELA_C_SKP_2", dimension: "Economic status", measure: "difference",
    expectName: "Births attended by skilled health personnel (%) (in the two years preceding the survey)",
    label_es:
      "Brecha por quintil de riqueza en los partos atendidos por personal calificado (diferencia absoluta Q5−Q1)",
    unit: PP, pillars: ["salud", "cohesion-social-inclusion"],
    citation_prefix: "hidr-sbagap",
  },
  {
    id: "hidr_anc4_wealth_gap", dataset: "rep_dhs_unicef_rmnch",
    abbr: "RH_ANCN_W_N4P_2", dimension: "Economic status", measure: "difference",
    expectName:
      "Antenatal care coverage - at least four visits (%) (in the two years preceding the survey)",
    label_es:
      "Brecha por quintil de riqueza en el control prenatal con 4 visitas o más (diferencia absoluta Q5−Q1)",
    unit: PP, pillars: ["salud", "cohesion-social-inclusion"],
    citation_prefix: "hidr-anc4gap",
  },
];

/**
 * The citation target: the exact HIDR file that contains this country's rows.
 * HIDR has no per-country page (the OData feed that once allowed a filtered
 * query is dead, and neither who.int/data/inequality-monitor nor data.who.int
 * exposes an inequality view per country), so the honest deep link is the
 * dataset download itself, with the row's coordinates in the fragment. It is
 * one level below the source's landing page and resolves 200.
 */
const recordUrl = (p: Pick) => (iso3: string) =>
  `${DOWNLOAD(p.dataset)}#iso3=${iso3}&indicator=${encodeURIComponent(p.abbr)}` +
  `&dimension=${encodeURIComponent(p.dimension)}`;

// ─── Derivation ──────────────────────────────────────────────────────────────

interface Cell { estimate: number; order: number; reference: number }
/** pickId → iso3 → year → subgroup → cell */
type Store = Map<string, Map<string, Map<number, Map<string, Cell>>>>;

interface Meta { name: string; favourable: number; ordered: number; scale: number; update: string }

/**
 * One gap from one country-year's subgroup estimates.
 *
 * Ordered dimensions (wealth quintiles) → the two extreme subgroups by
 * `subgroup_order`, signed by `favourable_indicator` so that a POSITIVE value
 * always means "the disadvantaged group is worse off": Q5−Q1 for a favourable
 * indicator (coverage, completion), Q1−Q5 for an adverse one (mortality,
 * stunting).
 *
 * Non-ordered dimensions: `Place of residence` has a published reference
 * (`reference_subgroup = 1` on Urban), so the same disadvantage-positive
 * orientation applies to rural-vs-urban. `Sex` has no advantaged pole to
 * assert, so we follow HEAT's convention for non-ordered dimensions and report
 * the difference between the highest and lowest subgroup — a non-negative
 * magnitude.
 */
function derive(
  cells: Map<string, Cell>, pick: Pick, meta: Meta,
): number | null {
  const entries = [...cells.entries()];
  if (entries.length < 2) return null;
  // `minuend` is the pole a wider gap moves away from; `subtrahend` the other.
  // Chosen so difference = minuend − subtrahend and ratio = minuend / subtrahend
  // are both disadvantage-positive (a ratio above 1 = the gap runs the usual way).
  let minuend: number, subtrahend: number;
  if (meta.ordered === 1) {
    const sorted = entries.slice().sort((a, b) => a[1].order - b[1].order);
    const poorest = sorted[0][1];
    const richest = sorted[sorted.length - 1][1];
    if (poorest.order === richest.order) return null;
    // favourable (coverage, completion): Q5 − Q1. adverse (mortality, stunting): Q1 − Q5.
    minuend = meta.favourable === 1 ? richest.estimate : poorest.estimate;
    subtrahend = meta.favourable === 1 ? poorest.estimate : richest.estimate;
  } else if (pick.dimension === "Sex") {
    // No advantaged pole to assert between women and men: HEAT's non-ordered D,
    // highest subgroup minus lowest, i.e. a non-negative magnitude.
    const vals = entries.map((e) => e[1].estimate);
    minuend = Math.max(...vals);
    subtrahend = Math.min(...vals);
  } else {
    const ref = entries.find((e) => e[1].reference === 1);   // Urban
    const other = entries.find((e) => e[1].reference !== 1); // Rural
    if (!ref || !other) return null;
    // favourable: urban − rural. adverse: rural − urban.
    minuend = meta.favourable === 1 ? ref[1].estimate : other[1].estimate;
    subtrahend = meta.favourable === 1 ? other[1].estimate : ref[1].estimate;
  }
  if (pick.measure === "ratio") {
    if (!(minuend > 0) || !(subtrahend > 0)) return null;
    return minuend / subtrahend;
  }
  return minuend - subtrahend;
}

export const adapterWHOHIDR: Adapter = {
  name: "WHO Health Inequality Data Repository",
  run: async () => {
    const ours = new Set<string>(ISO3_COUNTRIES as readonly string[]);
    const store: Store = new Map(PICKS.map((p) => [p.id, new Map()]));
    const metas = new Map<string, Meta>();
    /** (pick, iso3, year, subgroup) seen twice with different values — reported, never averaged. */
    const collisions = new Map<string, number>();
    const nameDrift: string[] = [];

    for (const dataset of [...new Set(PICKS.map((p) => p.dataset))]) {
      const picks = PICKS.filter((p) => p.dataset === dataset);
      const buf = await fetchBuffer(DOWNLOAD(dataset), { timeoutMs: 180_000 });
      if (!buf) {
        console.warn(`  [who-hidr] ${dataset}: download failed — its indicators are skipped`);
        continue;
      }
      try {
        await streamXlsxRows(Buffer.from(buf), "Data", (row) => {
          const iso3 = row.iso3;
          if (typeof iso3 !== "string" || !ours.has(iso3)) return;
          const dimension = row.dimension;
          if (dimension === "Subnational region") return;
          const abbr = row.indicator_abbr;
          for (const p of picks) {
            if (p.abbr !== abbr || p.dimension !== dimension) continue;
            if (!metas.has(p.id)) {
              metas.set(p.id, {
                name: String(row.indicator_name ?? ""),
                favourable: Number(row.favourable_indicator),
                ordered: Number(row.ordered_dimension),
                scale: Number(row.indicator_scale),
                update: String(row.update ?? ""),
              });
              if (String(row.indicator_name ?? "") !== p.expectName) {
                nameDrift.push(`${p.id}: "${row.indicator_name}" ≠ "${p.expectName}"`);
              }
            }
            const estimate = row.estimate;
            const year = row.date;
            const subgroup = row.subgroup;
            if (typeof estimate !== "number" || !Number.isFinite(estimate)) continue;
            if (typeof year !== "number" || !Number.isFinite(year)) continue;
            if (typeof subgroup !== "string" || !subgroup) continue;
            const byIso = store.get(p.id)!;
            let byYear = byIso.get(iso3);
            if (!byYear) { byYear = new Map(); byIso.set(iso3, byYear); }
            let bySub = byYear.get(year);
            if (!bySub) { bySub = new Map(); byYear.set(year, bySub); }
            const prev = bySub.get(subgroup);
            // rep_dhs_unicef_rmnch pools DHS and MICS: assert one row per
            // (country, year, indicator, dimension, subgroup) and keep the first
            // rather than silently averaging two surveys into one number.
            if (prev) {
              if (prev.estimate !== estimate) {
                collisions.set(p.id, (collisions.get(p.id) ?? 0) + 1);
              }
              continue;
            }
            bySub.set(subgroup, {
              estimate,
              order: Number(row.subgroup_order ?? 0),
              reference: Number(row.reference_subgroup ?? 0),
            });
          }
        });
      } catch (e) {
        console.warn(`  [who-hidr] ${dataset}: sheet unreadable — ${(e as Error).message}`);
      }
    }

    for (const d of nameDrift) console.warn(`  [who-hidr] indicator_name drift — ${d}`);
    for (const [id, n] of collisions) {
      console.warn(`  [who-hidr] ${id}: ${n} conflicting duplicate subgroup row(s); first kept`);
    }

    const out: IndicatorData[] = [];
    for (const p of PICKS) {
      const meta = metas.get(p.id);
      if (!meta) {
        console.warn(`  [who-hidr] ${p.id}: no rows matched ${p.dataset}/${p.abbr}/${p.dimension}`);
        continue;
      }
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso3, byYear] of store.get(p.id)!) {
        const points: Array<{ year: number; value: number | null }> = [];
        for (const [year, bySub] of byYear) points.push({ year, value: derive(bySub, p, meta) });
        const series = toSeries(points);
        // A single survey year is a snapshot, not a series — ingest needs two.
        if (series.length >= 2) byCountry.set(iso3, series);
      }
      if (byCountry.size < 8) {
        console.warn(
          `  [who-hidr] ${p.id}: only ${byCountry.size} countries with ≥2 observations — dropped`,
        );
        continue;
      }
      const spec: IndicatorSpec = {
        id: p.id,
        label_es: p.label_es,
        // English label is the publisher's own indicator_name plus the measure —
        // never a hand-written restatement of what WHO measures.
        label_en: `${meta.name} ${MEASURE_EN[measureKey(p)]}`,
        unit: p.unit,
        good_direction: "down",   // every series here is a gap: narrower is better
        pillars: p.pillars,
        source_key: "WHO_HIDR",
        source_name: "OMS · Repositorio de Datos sobre Desigualdades en Salud (HIDR)",
        citation_prefix: p.citation_prefix,
        source_url: recordUrl(p),
      };
      out.push({ spec, byCountry });
    }
    return out;
  },
};
