/**
 * frontier/patents.ts — patents & IP lane of the frontier-technology corpus.
 *
 * Question this lane answers: **how much frontier-technology invention does each
 * country actually register, and how much of it is foreign?** The frontier fields
 * are cut from RAW IPC symbols, not from WIPO's 35-field taxonomy, because that
 * taxonomy buries quantum (G06N10) inside "Computer technology"
 * (state/FRONTIER_SOURCES_2026-08.md §7.5):
 *
 *   AI / computational models  IPC G06N       quantum computing  IPC G06N10
 *   biotechnology              IPC C12N       nuclear            IPC G21
 *
 * The resident / non-resident split IS the technology-dependency measure: a
 * register whose frontier filings are 90% non-resident is a market being filed
 * *against*, not a place inventing.
 *
 * ─── THE LICENCE WALL (read before adding a source here) ─────────────────────
 * Seven sources were probed for this lane. **Five of the seven are cite-only**
 * (`license.redistribute === false` in state/frontier-sources.json), which makes
 * them structurally ineligible for a value-producing engine — `validateRegistry()`
 * in scripts/sources/registry/schema.ts rejects it, and this file honours the same
 * gate by never emitting an `IndicatorData` for them:
 *
 *   WIPO_IPSTATS_TECH          cite-only  25/25 coverage — the one all-25 table, UNBAKEABLE
 *   RICYT_PATENTS              cite-only  23/25, resident/non-resident back to 1990
 *   OECD_PAT_WIPO_FIELDS       cite-only  16/25, 35 WIPO domains, fresher than WIPO's own bulk
 *   EPO_LOD_SPARQL             cite-only  EP filings by named LATAM applicant
 *   WIPO_IPC_TECH_CONCORDANCE  cite-only  the IPC→35-field crosswalk (internal mapping input only)
 *
 * Only two national registers carry a licence that permits baking:
 *   INAPI_CL_PATENTS   CC0 (CKAN license_title "Creative Commons CCZero")  → Chile
 *   SIC_CO_PATENTS_IPC CC BY-SA 4.0 (Socrata licenseId CC_40_BY_SA)        → Colombia
 *
 * So this file bakes **two countries** and says so plainly. The other five are
 * described in `PATENTS_CITE_ONLY_SOURCES` below as citation targets, with the
 * verified deep links a citation lane needs — and with NO values, deliberately.
 * The path from 2 countries to 25 is a licence email (spec §7.7), not more code.
 *
 * SHARE-ALIKE INHERITS: any table derived from SIC_CO_PATENTS_IPC carries CC BY-SA
 * 4.0 downstream. That obligation travels with the baked values, it is not a note.
 *
 * ─── Honesty contract ────────────────────────────────────────────────────────
 *  - A fetch failure is NEVER a zero. A year whose payload did not arrive is
 *    absent from the series. A year the register covers but in which no filing
 *    carried the IPC prefix is a REAL zero and is published as 0 — that is the
 *    headline for quantum, which is 0 in every Colombian year and every Chilean
 *    year but one.
 *  - Every request asserts the BODY (CKAN `success`, the xlsx header row, the
 *    Socrata column names), never the status code (spec §7.1).
 *  - No estimates, no interpolation, no regional proxy.
 */
import {
  type Adapter,
  type IndicatorData,
  type IndicatorSpec,
  type SeriesPoint,
  fetchBuffer,
  fetchJson,
  mapLimit,
  sleep,
  toSeries,
  unzipFindCsv,
} from "../lib";

// ─── Frontier fields, defined on raw IPC ─────────────────────────────────────

export interface FrontierIpcField {
  /** slug used in indicator ids and citation prefixes */
  key: "ai" | "quantum" | "biotech" | "nuclear";
  /** IPC prefix, normalised (no spaces, uppercase) */
  ipc: string;
  /**
   * Coarse substring for a server-side `like` pre-filter. Exact matching is
   * always redone client-side against `ipcMatcher` — the pre-filter only reduces
   * bytes on the wire and must never be the thing that decides a count.
   */
  coarse: string;
  label_es: string;
  label_en: string;
  label_pt: string;
  extraPillar?: string;
}

/**
 * NOTE ON NESTING: G06N10 (quantum) is a main group INSIDE subclass G06N, so the
 * `ai` count contains the `quantum` count. That is WIPO/IPC's own hierarchy and
 * the lane brief's definition; it is not double counting, and the labels say so.
 */
export const FRONTIER_IPC_FIELDS: FrontierIpcField[] = [
  {
    key: "ai",
    ipc: "G06N",
    coarse: "G06N",
    label_es: "inteligencia artificial (CIP G06N)",
    label_en: "artificial intelligence (IPC G06N)",
    label_pt: "inteligência artificial (CIP G06N)",
  },
  {
    key: "quantum",
    ipc: "G06N10",
    coarse: "G06N",
    label_es: "computación cuántica (CIP G06N10)",
    label_en: "quantum computing (IPC G06N10)",
    label_pt: "computação quântica (CIP G06N10)",
  },
  {
    key: "biotech",
    ipc: "C12N",
    coarse: "C12N",
    label_es: "biotecnología (CIP C12N)",
    label_en: "biotechnology (IPC C12N)",
    label_pt: "biotecnologia (CIP C12N)",
    extraPillar: "salud",
  },
  {
    key: "nuclear",
    ipc: "G21",
    coarse: "G21",
    label_es: "tecnología nuclear (CIP G21)",
    label_en: "nuclear technology (IPC G21)",
    label_pt: "tecnologia nuclear (CIP G21)",
    extraPillar: "infraestructura",
  },
];

/**
 * Build the exact matcher for an IPC prefix.
 *
 * IPC symbols normalise to `SECTION + 2 digits + SUBCLASS letter + group/subgroup`,
 * e.g. `G06N3/08`, `G21C3/00`, `C12N15/11`. A prefix ending in a DIGIT is a main
 * group and must not swallow a longer group (`G06N10` must not match a
 * hypothetical `G06N100/…`), so it gets a `(?!\d)` guard. A prefix ending in a
 * LETTER is a class/subclass and legitimately matches every group beneath it.
 */
export function ipcMatcher(prefix: string): RegExp {
  return new RegExp(`^${prefix}${/\d$/.test(prefix) ? "(?!\\d)" : ""}`);
}

/** "A61B 17/58; C12N 15/11;" → ["A61B17/58", "C12N15/11"] */
export function splitIpc(raw: string | undefined | null): string[] {
  if (!raw) return [];
  return raw
    .split(/[;,]/)
    .map((s) => s.replace(/\s+/g, "").toUpperCase())
    .filter(Boolean);
}

// ─── Shared shaping ──────────────────────────────────────────────────────────

/** Current calendar year — the in-progress year is excluded from every series. */
const CURRENT_YEAR = new Date().getUTCFullYear();

/**
 * Portuguese labels: `IndicatorSpec` carries only `label_es` + `label_en`, so the
 * PT string every user-facing label needs lives here, keyed by indicator id.
 * Populated EAGERLY at module load (not as a side effect of `run()`), so a
 * consumer can read it without first executing the adapters.
 */
export const PATENTS_LABELS_PT: Record<string, string> = {};

function registerPtLabels(idPrefix: string, unitPt: string): void {
  void unitPt;
  for (const f of FRONTIER_IPC_FIELDS) {
    PATENTS_LABELS_PT[`${idPrefix}_patent_apps_${f.key}`] = `Pedidos de patente em ${f.label_pt}`;
  }
  PATENTS_LABELS_PT[`${idPrefix}_patent_apps_frontier_resident`] =
    "Pedidos de patente de fronteira de residentes";
  PATENTS_LABELS_PT[`${idPrefix}_patent_apps_frontier_nonresident`] =
    "Pedidos de patente de fronteira de não residentes";
  PATENTS_LABELS_PT[`${idPrefix}_patent_apps_frontier_nonresident_share`] =
    "Dependência tecnológica: % de pedidos de fronteira de não residentes";
  PATENTS_LABELS_PT[`${idPrefix}_patent_apps_total`] =
    "Pedidos de patente de invenção (todas as matérias)";
}
registerPtLabels("inapi_cl", "pedidos");
registerPtLabels("sic_co", "pedidos publicados");

interface BuildOpts {
  idPrefix: string;
  citePrefix: string;
  sourceKey: string;
  sourceName: string;
  iso3: string;
  /** Every year the register actually covers. A field with no hit in one of these years is a REAL 0. */
  yearUniverse: Set<number>;
  /** field key → year → { resident, nonResident } */
  counts: Map<string, Map<number, { res: number; non: number }>>;
  /**
   * Field keys whose payload ACTUALLY ARRIVED. A field missing from this set is
   * a transport failure, and its indicator is not emitted at all — an empty
   * `counts` entry would otherwise render as a full series of fetched zeros,
   * which is precisely the defect the honesty contract forbids.
   */
  fieldsFetched: Set<string>;
  /** year → total applications in the register (the denominator) */
  totals: Map<number, number>;
  /** id suffix → deep link that returns exactly the rows behind that number */
  deepLink: (suffix: string) => string;
  /** what the register calls its unit of observation, for the ES/EN/PT labels */
  unitLabel: { es: string; en: string; pt: string };
  /** unit for the all-subject-matter denominator, when it comes off a different register */
  totalUnit?: string;
}

function series(points: Array<[number, number]>): SeriesPoint[] {
  return toSeries(points.map(([year, value]) => ({ year, value })));
}

function one(
  spec: Omit<IndicatorSpec, "source_url">,
  iso3: string,
  pts: SeriesPoint[],
  url: string,
  pt: string,
): IndicatorData | null {
  if (!pts.length) return null;
  PATENTS_LABELS_PT[spec.id] = pt;
  return {
    spec: { ...spec, source_url: () => url },
    byCountry: new Map<string, SeriesPoint[]>([[iso3, pts]]),
  };
}

/**
 * Turn one national register's parsed counts into the lane's indicator set.
 * Identical shape for Chile and Colombia so the two are directly comparable,
 * while each keeps its own `source_key` — one indicator, one source, always.
 */
function buildIndicators(o: BuildOpts): IndicatorData[] {
  const out: IndicatorData[] = [];
  const years = [...o.yearUniverse].filter((y) => y < CURRENT_YEAR).sort((a, b) => a - b);
  if (!years.length) return out;

  const basePillars = ["innovacion-soberania-tecnologica", "trabajo-economia"];

  for (const f of FRONTIER_IPC_FIELDS) {
    if (!o.fieldsFetched.has(f.key)) continue; // failure ⇒ absent, never a zero series
    const byYear = o.counts.get(f.key) ?? new Map();
    // A year in the universe with no hit is a fetched zero, not a gap.
    const pts = series(years.map((y) => [y, (byYear.get(y)?.res ?? 0) + (byYear.get(y)?.non ?? 0)]));
    const ind = one(
      {
        id: `${o.idPrefix}_patent_apps_${f.key}`,
        label_es: `Solicitudes de patente en ${f.label_es}`,
        label_en: `Patent applications in ${f.label_en}`,
        unit: o.unitLabel.es,
        good_direction: "up",
        pillars: f.extraPillar ? [...basePillars, f.extraPillar] : basePillars,
        source_key: o.sourceKey,
        source_name: o.sourceName,
        citation_prefix: `${o.citePrefix}-patent-${f.key}`,
      },
      o.iso3,
      pts,
      o.deepLink(f.key),
      `Pedidos de patente em ${f.label_pt}`,
    );
    if (ind) out.push(ind);
  }

  // All-subject-matter denominator. Independent of the frontier field queries,
  // so it is built before the completeness gate below.
  const totPts = series(
    years
      .map((y): [number, number] | null => {
        const v = o.totals.get(y);
        return v === undefined ? null : [y, v];
      })
      .filter((p): p is [number, number] => p !== null),
  );
  const totInd = one(
    {
      id: `${o.idPrefix}_patent_apps_total`,
      label_es: "Solicitudes de patente de invención (todas las materias)",
      label_en: "Invention patent applications (all subject matter)",
      unit: o.totalUnit ?? o.unitLabel.es,
      good_direction: "up",
      pillars: basePillars,
      source_key: o.sourceKey,
      source_name: o.sourceName,
      citation_prefix: `${o.citePrefix}-patent-total`,
    },
    o.iso3,
    totPts,
    o.deepLink("total"),
    "Pedidos de patente de invenção (todas as matérias)",
  );
  if (totInd) out.push(totInd);

  // Frontier aggregate = a filing counted once if it carries ANY of the four
  // prefixes. Computed in the adapter (it needs the row identity), passed in
  // under the reserved key "__frontier". If ANY field failed to fetch, the
  // aggregate and the dependency ratio built on it would silently under-count,
  // so neither is emitted at all.
  const complete = FRONTIER_IPC_FIELDS.every((f) => o.fieldsFetched.has(f.key));
  if (!complete) {
    console.warn(
      `  [${o.idPrefix}] frontier aggregate and dependency ratio withheld — ` +
        `only ${o.fieldsFetched.size}/${FRONTIER_IPC_FIELDS.length} fields fetched`,
    );
    return out;
  }
  const frontier = o.counts.get("__frontier") ?? new Map();
  const res = series(years.map((y) => [y, frontier.get(y)?.res ?? 0]));
  const non = series(years.map((y) => [y, frontier.get(y)?.non ?? 0]));

  const rInd = one(
    {
      id: `${o.idPrefix}_patent_apps_frontier_resident`,
      label_es: "Solicitudes de patente de frontera de residentes",
      label_en: "Frontier-technology patent applications by residents",
      unit: o.unitLabel.es,
      good_direction: "up",
      pillars: basePillars,
      source_key: o.sourceKey,
      source_name: o.sourceName,
      citation_prefix: `${o.citePrefix}-patent-frontier-res`,
    },
    o.iso3,
    res,
    o.deepLink("frontier-resident"),
    "Pedidos de patente de fronteira de residentes",
  );
  if (rInd) out.push(rInd);

  const nInd = one(
    {
      id: `${o.idPrefix}_patent_apps_frontier_nonresident`,
      label_es: "Solicitudes de patente de frontera de no residentes",
      label_en: "Frontier-technology patent applications by non-residents",
      unit: o.unitLabel.es,
      good_direction: "neutral",
      pillars: basePillars,
      source_key: o.sourceKey,
      source_name: o.sourceName,
      citation_prefix: `${o.citePrefix}-patent-frontier-nonres`,
    },
    o.iso3,
    non,
    o.deepLink("frontier-nonresident"),
    "Pedidos de patente de fronteira de não residentes",
  );
  if (nInd) out.push(nInd);

  // Dependency: share of frontier filings that come from abroad. Only defined
  // for years with at least one frontier filing — a 0/0 year is undefined, and
  // an undefined ratio is dropped, never written as 0% or 100%.
  const dep = series(
    years
      .map((y): [number, number] | null => {
        const c = frontier.get(y);
        const total = (c?.res ?? 0) + (c?.non ?? 0);
        if (!total) return null;
        return [y, ((c?.non ?? 0) / total) * 100];
      })
      .filter((p): p is [number, number] => p !== null),
  );
  const dInd = one(
    {
      id: `${o.idPrefix}_patent_apps_frontier_nonresident_share`,
      label_es: "Dependencia tecnológica: % de solicitudes de frontera de no residentes",
      label_en: "Technology dependency: non-resident share of frontier applications",
      unit: "%",
      good_direction: "down",
      pillars: basePillars,
      source_key: o.sourceKey,
      source_name: o.sourceName,
      citation_prefix: `${o.citePrefix}-patent-frontier-depshare`,
    },
    o.iso3,
    dep,
    o.deepLink("frontier-dependency"),
    "Dependência tecnológica: % de pedidos de fronteira de não residentes",
  );
  if (dInd) out.push(dInd);

  return out;
}

// ─── Minimal, namespace-tolerant XLSX reader ─────────────────────────────────
//
// scripts/sources/xlsx.ts exists but its regexes assume UNPREFIXED tags (`<row>`,
// `<c>`, `<si>`, `<t>`). INAPI's workbooks put every element in the `x:` namespace
// (`<x:row>`, `<x:si><x:t>`), which is exactly the trap the source record warns
// about: a plain `<t>` regex returns ZERO strings and the file looks empty. That
// is a parser bug, not missing data. This reader is prefix-agnostic, and it is
// local to this lane so no other stream's file has to change.

const RE_SI = /<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g;
const RE_T = /<(?:\w+:)?t[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g;
const RE_ROW = /<(?:\w+:)?row\b[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g;
const RE_CELL = /<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g;
const RE_V = /<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/;

function xmlDecode(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&amp;/g, "&");
}

/** "AB12" → 27 (zero-based column index). Blank cells are OMITTED from the XML, so
 *  every cell must be placed by REFERENCE, never by position. */
function colIndex(ref: string): number {
  const m = ref.match(/^([A-Z]+)/);
  if (!m) return -1;
  let n = 0;
  for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/**
 * Read the first worksheet of an in-memory .xlsx into `{ header, rows }` of
 * strings. Returns null on anything unreadable — never throws, never a
 * half-parsed grid.
 */
export function readXlsxRows(
  buf: Buffer,
): { header: string[]; rows: string[][] } | null {
  const sheetBuf = unzipFindCsv(buf, (n) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(n));
  if (!sheetBuf) return null;
  const ssBuf = unzipFindCsv(buf, (n) => n.toLowerCase() === "xl/sharedstrings.xml");
  const shared: string[] = [];
  if (ssBuf) {
    const ssx = ssBuf.toString("utf8");
    RE_SI.lastIndex = 0;
    for (const si of ssx.matchAll(RE_SI)) {
      let s = "";
      for (const t of si[1].matchAll(RE_T)) s += t[1];
      shared.push(xmlDecode(s));
    }
  }
  const xml = sheetBuf.toString("utf8");
  const grid: string[][] = [];
  for (const rowM of xml.matchAll(RE_ROW)) {
    const cells: string[] = [];
    for (const cM of rowM[1].matchAll(RE_CELL)) {
      const attrs = cM[1];
      const body = cM[2] ?? "";
      const refM = attrs.match(/\br="([A-Z]+\d+)"/);
      const ci = refM ? colIndex(refM[1]) : cells.length;
      const t = (attrs.match(/\bt="([^"]+)"/) || [])[1] || "n";
      const v = body.match(RE_V);
      let val = "";
      if (t === "s") {
        if (v) val = shared[parseInt(v[1], 10)] ?? "";
      } else if (t === "inlineStr" || t === "str") {
        const it = body.match(/<(?:\w+:)?t[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/);
        val = xmlDecode(it ? it[1] : v ? v[1] : "");
      } else if (v) {
        val = v[1];
      }
      if (ci >= 0) cells[ci] = val;
    }
    grid.push(cells);
  }
  if (grid.length < 2) return null;
  return { header: grid[0].map((h) => (h ?? "").trim()), rows: grid.slice(1) };
}

// ─── INAPI Chile — solicitudes de patentes (CC0) ─────────────────────────────
//
// datos.gob.cl CKAN package `solicitudes-de-patentes`, one .xlsx per year
// 2009–present, 23 columns. Resource ids are enumerated from CKAN and NEVER
// hardcoded (they change when a year is re-published). Licence: CKAN
// license_title "Creative Commons CCZero" on all four INAPI packages — the most
// permissive licence in the whole patents domain, and the reason Chile is one of
// only two countries this lane can bake.
//
// Residency: the `Country` column is the applicant's country in Spanish upper
// case ("CHILE", "ESTADOS UNIDOS DE AMERICA"). A blank would be UNKNOWN, not
// non-resident — the code keeps a separate bucket for it rather than folding
// unknowns into the foreign side and inflating the dependency ratio. (Across
// 2009–2026, zero rows were blank; the bucket exists so a future blank cannot
// silently become a dependency signal.)
//
// Scope: `TypeName === "Patente de Invención"` only — industrial designs and
// utility models are a different instrument and would inflate the denominator.
// The Colombian adapter below applies the identical scope (`tr_mite`), so the two
// registers are like-for-like.
//
// The 2010 file is genuinely thin (944 invention applications against 2,614 in
// 2011): the workbook itself carries only 1,467 data rows. That is INAPI's own
// vintage, not a parse artefact, and it is published as fetched.

const INAPI_PACKAGE = "solicitudes-de-patentes";
const INAPI_CKAN = `https://datos.gob.cl/api/3/action/package_show?id=${INAPI_PACKAGE}`;
const INAPI_INVENTION = "Patente de Invención";

interface CkanResource {
  id: string;
  name?: string;
  format?: string;
  url?: string;
}

/** Cache big downloads to /tmp during development: FUTUROS_PATENTS_CACHE=1. */
function cachePath(url: string): string {
  const slug = url.replace(/[^a-zA-Z0-9]+/g, "-").slice(-90);
  return `/tmp/futuros-patents${slug}`;
}

async function fetchXlsx(url: string): Promise<Buffer | null> {
  const useCache = process.env.FUTUROS_PATENTS_CACHE === "1";
  if (useCache) {
    try {
      const { readFileSync, existsSync } = await import("node:fs");
      const p = cachePath(url);
      if (existsSync(p)) {
        const b = readFileSync(p);
        if (b.byteLength > 1000) return b;
      }
    } catch {
      /* cache miss is not an error */
    }
  }
  const ab = await fetchBuffer(url, { timeoutMs: 120_000, retries: 2 });
  if (!ab || ab.byteLength < 1000) return null;
  const buf = Buffer.from(ab);
  if (useCache) {
    try {
      const { writeFileSync } = await import("node:fs");
      writeFileSync(cachePath(url), buf);
    } catch {
      /* best effort */
    }
  }
  return buf;
}

export const adapterInapiChilePatents: Adapter = {
  name: "INAPI Chile — patentes por campo de frontera (IPC, CC0)",
  run: async (): Promise<IndicatorData[]> => {
    const pkg = await fetchJson<any>(INAPI_CKAN, { timeoutMs: 60_000 });
    // Assert the BODY, not the status code: CKAN answers 200 with success:false.
    if (!pkg || pkg.success !== true || !Array.isArray(pkg.result?.resources)) {
      console.warn("  [inapi-cl] CKAN package_show returned no resource list — no values emitted");
      return [];
    }
    const licence = String(pkg.result.license_title ?? "");
    if (!/cczero|cc0|public domain/i.test(licence)) {
      // The bake permission IS the licence. If datos.gob.cl ever changes it, this
      // adapter must go silent rather than keep re-serving values it may not.
      console.warn(`  [inapi-cl] licence is now "${licence}", not CC0 — refusing to bake`);
      return [];
    }

    const byYear = new Map<number, CkanResource>();
    for (const r of pkg.result.resources as CkanResource[]) {
      if ((r.format ?? "").toLowerCase() !== "xlsx" || !r.url) continue;
      const m = (r.name ?? r.url).match(/(19|20)\d{2}/);
      if (!m) continue;
      const y = parseInt(m[0], 10);
      if (y >= CURRENT_YEAR) continue; // in-progress year: partial, would read as a crash
      byYear.set(y, r);
    }
    if (byYear.size < 5) {
      console.warn(`  [inapi-cl] only ${byYear.size} yearly resources discovered — refusing`);
      return [];
    }

    const yearUniverse = new Set<number>();
    const totals = new Map<number, number>();
    const counts = new Map<string, Map<number, { res: number; non: number }>>();
    const bump = (field: string, year: number, resident: boolean | null) => {
      const m = counts.get(field) ?? new Map<number, { res: number; non: number }>();
      const c = m.get(year) ?? { res: 0, non: 0 };
      if (resident === true) c.res += 1;
      else if (resident === false) c.non += 1;
      m.set(year, c);
      counts.set(field, m);
    };
    let unknownResidency = 0;
    const latest = { year: -1, resourceId: "" };

    const years = [...byYear.keys()].sort((a, b) => a - b);
    await mapLimit(years, 3, async (year) => {
      const r = byYear.get(year)!;
      const buf = await fetchXlsx(r.url!);
      await sleep(250); // be gentle with datos.gob.cl
      if (!buf) {
        // A failed download is an ABSENT year, never a zero.
        console.warn(`  [inapi-cl] ${year}: download failed — year omitted (not zeroed)`);
        return;
      }
      const grid = readXlsxRows(buf);
      if (!grid) {
        console.warn(`  [inapi-cl] ${year}: workbook unreadable — year omitted`);
        return;
      }
      const col = (name: string) => grid.header.indexOf(name);
      const iIpc = col("IPC");
      const iCountry = col("Country");
      const iType = col("TypeName");
      const iNum = col("ApplicationNumber");
      if (iIpc < 0 || iCountry < 0 || iType < 0) {
        console.warn(`  [inapi-cl] ${year}: header changed (${grid.header.join("|")}) — year omitted`);
        return;
      }
      let n = 0;
      const seen = new Set<string>();
      for (const row of grid.rows) {
        if ((row[iType] ?? "").trim() !== INAPI_INVENTION) continue;
        const id = iNum >= 0 ? (row[iNum] ?? "").trim() : "";
        if (id) {
          if (seen.has(id)) continue;
          seen.add(id);
        }
        n += 1;
        const country = (row[iCountry] ?? "").trim();
        const resident = country ? country.toUpperCase() === "CHILE" : null;
        if (resident === null) unknownResidency += 1;
        const ipc = splitIpc(row[iIpc]);
        let anyFrontier = false;
        for (const f of FRONTIER_IPC_FIELDS) {
          const rx = ipcMatcher(f.ipc);
          if (ipc.some((s) => rx.test(s))) {
            bump(f.key, year, resident);
            anyFrontier = true;
          }
        }
        if (anyFrontier) bump("__frontier", year, resident);
      }
      if (!n) {
        console.warn(`  [inapi-cl] ${year}: zero invention applications parsed — treating as unreadable`);
        return;
      }
      yearUniverse.add(year);
      totals.set(year, n);
      if (year > latest.year) {
        latest.year = year;
        latest.resourceId = r.id;
      }
    });

    if (unknownResidency) {
      console.warn(`  [inapi-cl] ${unknownResidency} rows with no applicant country — excluded from the resident/non-resident split`);
    }
    if (yearUniverse.size < 5) {
      console.warn(`  [inapi-cl] only ${yearUniverse.size} years parsed — refusing to emit a series`);
      return [];
    }

    // Deep link: the CKAN RESOURCE page for the most recent year actually parsed
    // (verified 200). Specific record, not a portal landing page.
    const deep = `https://datos.gob.cl/dataset/${pkg.result.id}/resource/${latest.resourceId}`;
    return buildIndicators({
      idPrefix: "inapi_cl",
      citePrefix: "inapi",
      sourceKey: "INAPI_CL_PATENTS",
      sourceName: "INAPI Chile · solicitudes de patentes (datos.gob.cl, CC0)",
      iso3: "CHL",
      yearUniverse,
      counts,
      // Every field is derived from the same parsed rows, so if a year parsed at
      // all, all four fields were evaluated for it. A year that failed to
      // download is missing from `yearUniverse` and therefore from every field.
      fieldsFetched: new Set(FRONTIER_IPC_FIELDS.map((f) => f.key)),
      totals,
      deepLink: () => deep,
      unitLabel: { es: "solicitudes", en: "applications", pt: "pedidos" },
    });
  },
};

// ─── SIC Colombia — patentes con CIP (Socrata, CC BY-SA) ─────────────────────
//
// Three sibling Socrata datasets cover the Colombian pipeline. Only two carry the
// `clasificacion` (IPC) column, and only one of those is on the APPLICATION side:
//
//   4vvt-vbpv  presentadas  filings          residente ✓   IPC ✗  ← denominator only
//   9n7g-3red  publicadas   published apps   residente ✓   IPC ✓  ← the frontier cut
//   w8hf-jz4a  concedidas   grants           residente ✓   IPC ✓
//
// So the frontier-field series is built on PUBLICADAS — applications published at
// the 18-month mark — and is labelled as such. `presentadas` supplies the
// all-subject-matter denominator. Probed 2026-08-23: presentadas 53,963 rows,
// publicadas 53,274, concedidas 24,103.
//
// Socrata MANGLES accented column names (`a_o_de_publicaci_n`, `v_a_presntac`,
// including the source's own typo). Those names are PINNED here, never derived,
// and the adapter asserts they are present in the first row before counting.
//
// LICENCE: CC BY-SA 4.0 (`licenseId: CC_40_BY_SA`). Share-alike INHERITS to any
// derived table — the obligation travels with these values downstream.

const SIC_HOST = "https://www.datos.gov.co/resource";
const SIC_PUBLICADAS = "9n7g-3red";
const SIC_PRESENTADAS = "4vvt-vbpv";
const SIC_YEAR_PUB = "a_o_de_publicaci_n";
const SIC_YEAR_PRES = "a_o_presentaci_n";
const SIC_RESIDENT = "Residente";
/**
 * Both Colombian registers mix three instruments — Patente de Invención 49,185,
 * Patente de Modelo de Utilidad 4,074 and Esquemas de Trazado 15 in `publicadas`.
 * Every query below is scoped to invention patents so Colombia and Chile count
 * the same thing; without it the denominator is ~9% too high.
 */
const SIC_INVENTION = "tr_mite='Patente de Invención'";

function soqlUrl(dataset: string, params: Record<string, string>): string {
  const qs = new URLSearchParams(params).toString();
  return `${SIC_HOST}/${dataset}.json?${qs}`;
}

export const adapterSicColombiaPatents: Adapter = {
  name: "SIC Colombia — patentes por campo de frontera (CIP, CC BY-SA)",
  run: async (): Promise<IndicatorData[]> => {
    // 1. The year universe: every year the published-applications register covers.
    //    A frontier field with no filing in one of these years is a REAL zero.
    const histUrl = soqlUrl(SIC_PUBLICADAS, {
      $select: `${SIC_YEAR_PUB},count(1)`,
      $where: SIC_INVENTION,
      $group: SIC_YEAR_PUB,
      $limit: "500",
    });
    const hist = await fetchJson<Array<Record<string, string>>>(histUrl, { timeoutMs: 60_000 });
    if (!Array.isArray(hist) || !hist.length || !(SIC_YEAR_PUB in hist[0])) {
      console.warn("  [sic-co] publicadas year histogram missing or column renamed — no values emitted");
      return [];
    }
    const yearUniverse = new Set<number>();
    for (const r of hist) {
      const y = parseInt(r[SIC_YEAR_PUB] ?? "", 10);
      if (Number.isFinite(y) && y >= 1900 && y < CURRENT_YEAR) yearUniverse.add(y);
    }
    if (yearUniverse.size < 5) {
      console.warn(`  [sic-co] only ${yearUniverse.size} years in the register — refusing`);
      return [];
    }

    // 2. Frontier fields. The server-side `like` is only a byte filter; the exact
    //    IPC decision is redone client-side on the split symbol list.
    const counts = new Map<string, Map<number, { res: number; non: number }>>();
    const frontierRows = new Map<string, { year: number; res: boolean }>();
    const bump = (field: string, year: number, resident: boolean) => {
      const m = counts.get(field) ?? new Map<number, { res: number; non: number }>();
      const c = m.get(year) ?? { res: 0, non: 0 };
      if (resident) c.res += 1;
      else c.non += 1;
      m.set(year, c);
      counts.set(field, m);
    };

    const fieldsFetched = new Set<string>();
    for (const f of FRONTIER_IPC_FIELDS) {
      const url = soqlUrl(SIC_PUBLICADAS, {
        $select: `solicitud,${SIC_YEAR_PUB},residente,clasificacion`,
        $where: `${SIC_INVENTION} AND upper(clasificacion) like '%${f.coarse}%'`,
        $limit: "50000",
      });
      const rows = await fetchJson<Array<Record<string, string>>>(url, { timeoutMs: 90_000 });
      await sleep(400);
      if (!Array.isArray(rows)) {
        // Absent, not zero: this field's series is simply not emitted.
        console.warn(`  [sic-co] ${f.key}: query failed — field omitted (not zeroed)`);
        continue;
      }
      if (rows.length && !("clasificacion" in rows[0])) {
        console.warn(`  [sic-co] ${f.key}: 'clasificacion' column gone — field omitted`);
        continue;
      }
      fieldsFetched.add(f.key);
      const rx = ipcMatcher(f.ipc);
      const seen = new Set<string>();
      for (const r of rows) {
        const ipc = splitIpc(r.clasificacion);
        if (!ipc.some((s) => rx.test(s))) continue;
        const year = parseInt(r[SIC_YEAR_PUB] ?? "", 10);
        if (!Number.isFinite(year) || !yearUniverse.has(year)) continue;
        const key = `${r.solicitud ?? ""}|${year}`;
        if (seen.has(key)) continue; // one filing, many IPC symbols — count it once
        seen.add(key);
        const resident = (r.residente ?? "") === SIC_RESIDENT;
        bump(f.key, year, resident);
        // Frontier aggregate: dedupe ACROSS fields too, so a filing that is both
        // AI and biotech is one frontier filing, not two.
        if (!frontierRows.has(key)) frontierRows.set(key, { year, res: resident });
      }
    }
    if (!fieldsFetched.size) {
      console.warn("  [sic-co] no frontier field query succeeded — no values emitted");
      return [];
    }
    for (const { year, res } of frontierRows.values()) bump("__frontier", year, res);

    // 3. Denominator: all filings, from `presentadas` (no IPC there, but it is the
    //    application-side register and carries the residency flag).
    const totals = new Map<number, number>();
    const presUrl = soqlUrl(SIC_PRESENTADAS, {
      $select: `${SIC_YEAR_PRES},count(1)`,
      $where: SIC_INVENTION,
      $group: SIC_YEAR_PRES,
      $limit: "500",
    });
    const pres = await fetchJson<Array<Record<string, string>>>(presUrl, { timeoutMs: 60_000 });
    if (Array.isArray(pres) && pres.length && SIC_YEAR_PRES in pres[0]) {
      for (const r of pres) {
        const y = parseInt(r[SIC_YEAR_PRES] ?? "", 10);
        const n = parseInt(r.count_1 ?? "", 10);
        if (Number.isFinite(y) && Number.isFinite(n) && y < CURRENT_YEAR) totals.set(y, n);
      }
    } else {
      console.warn("  [sic-co] presentadas histogram unavailable — total-applications series omitted");
    }

    // Deep link: the exact SoQL query behind each number. Clicking it re-runs the
    // count against the live register — a specific record, never a portal landing.
    //
    // The quantum link deliberately uses the COARSE G06N filter rather than
    // `G06N 10`: the zero this lane publishes was established by exact matching
    // over every G06N filing, so the citation shows the reader all 60 of them and
    // lets them see that none is G06N10. A link that returned an empty array
    // would be weaker evidence, not stronger — an empty result cannot be told
    // apart from a mis-spaced query.
    const deepLink = (suffix: string): string => {
      const f = FRONTIER_IPC_FIELDS.find((x) => x.key === suffix);
      if (f) {
        return soqlUrl(SIC_PUBLICADAS, {
          $select: `${SIC_YEAR_PUB},residente,count(1)`,
          $where: `${SIC_INVENTION} AND upper(clasificacion) like '%${f.coarse}%'`,
          $group: `${SIC_YEAR_PUB},residente`,
          $order: SIC_YEAR_PUB,
        });
      }
      if (suffix === "total") {
        return soqlUrl(SIC_PRESENTADAS, {
          $select: `${SIC_YEAR_PRES},residente,count(1)`,
          $where: SIC_INVENTION,
          $group: `${SIC_YEAR_PRES},residente`,
          $order: SIC_YEAR_PRES,
        });
      }
      const ors = [...new Set(FRONTIER_IPC_FIELDS.map((x) => x.coarse))]
        .map((c) => `upper(clasificacion) like '%${c}%'`)
        .join(" OR ");
      return soqlUrl(SIC_PUBLICADAS, {
        $select: `${SIC_YEAR_PUB},residente,count(1)`,
        $where: `${SIC_INVENTION} AND (${ors})`,
        $group: `${SIC_YEAR_PUB},residente`,
        $order: SIC_YEAR_PUB,
      });
    };

    return buildIndicators({
      idPrefix: "sic_co",
      citePrefix: "sicco",
      sourceKey: "SIC_CO_PATENTS_IPC",
      sourceName: "SIC Colombia · patentes publicadas con CIP (datos.gov.co, CC BY-SA 4.0)",
      iso3: "COL",
      yearUniverse,
      counts,
      fieldsFetched,
      totals,
      deepLink,
      unitLabel: { es: "solicitudes publicadas", en: "published applications", pt: "pedidos publicados" },
      // the denominator comes off `presentadas` (filings), not `publicadas`
      totalUnit: "solicitudes presentadas",
    });
  },
};

// ─── Cite-only sources: citation targets, never values ────────────────────────
//
// These five are `redistribute:false`. They are described here — endpoint, what
// the probe actually returned, and the per-record deep link a citation needs —
// so the citation lane can point at them without any code re-probing what has
// already been probed. THEY CARRY NO VALUES BY DESIGN. Nothing in this array is
// an `Adapter`, and nothing here may be spread into `PATENTS_ADAPTERS`.

export interface CiteOnlyPatentSource {
  source_key: string;
  citation_prefix: string;
  /** The endpoint the probe hit (2026-08-23). */
  endpoint: string;
  /** Per-record deep link pattern for a citation. */
  deep_link: string;
  licence: string;
  /** Verbatim from state/frontier-sources.json — the reason it cannot be baked. */
  why_cite_only: string;
  latam_geo: string;
  /** What a live probe returned on 2026-08-23, so nobody re-probes to find out. */
  probe_2026_08_23: string;
}

export const PATENTS_CITE_ONLY_SOURCES: CiteOnlyPatentSource[] = [
  {
    source_key: "WIPO_IPSTATS_TECH",
    citation_prefix: "wipo-ipstats",
    endpoint: "https://www.wipo.int/documents/d/ip-statistics/wipo-data-patent-indicators.zip",
    deep_link: "https://www3.wipo.int/ipstats/",
    licence: "cite-only",
    why_cite_only:
      "\"By using WIPO's statistical data, users agree not to republish or commercially re-sell WIPO's statistical datasets.\"",
    latam_geo: "25/25 (HTI and SUR have NO ROWS — publish as NO FILING, never as a reported zero)",
    probe_2026_08_23:
      "ZIP 200, 4,038,248 B; dc_indicator_patent_4_publication_by_technology.csv 663,584 rows, " +
      "header year,office,origin,tec_id,count; CSVs dated 2023-12-06 and max(year) = 2022 " +
      "(freshness MUST key on max(year) inside the file, not the HTTP date). " +
      "office='**' filter is REQUIRED or offices triple-count. " +
      "tec_id 6 (Computer technology), office '**', 2022: BRA 15, CHL 12, MEX 9, COL 1, ECU 1, PAN 1.",
  },
  {
    source_key: "RICYT_PATENTS",
    citation_prefix: "ricytpat",
    endpoint: "https://app.ricyt.org/api/comparative/{countries}/{start},{end}/{indicator}",
    deep_link: "https://app.ricyt.org/ui/v3/comparative.html?indicator={indicator}&start_year={start}&end_year={end}",
    licence: "cite-only (no licence page exists — an unstated licence is not an open licence)",
    why_cite_only:
      "No licence or terms page exists; every candidate URL 404s. Highest-value licence ask in the domain (spec §7.7): one email to RICYT/OEI would move 23 countries back to 1990 into bakeable.",
    latam_geo: "23/25 (no BLZ, no SUR)",
    probe_2026_08_23:
      "/api/indicators 200, 126,708 B, 100 indicators including CPATSOL (Solicitudes de Patentes, " +
      "rows SOLICRES/SOLICNRES/SOLICTOTAL), CPATOTOR and dig_patents_area (13 frontier areas). " +
      "/api/comparative/ALL/2000,2024/CPATSOL 200, 60,241 B; ARG SOLICRES 2023 = 421, SOLICNRES 2023 = 2,997. " +
      "Argument ORDER is load-bearing; a bad indicator id returns HTTP 500, NOT 404 — do not trip the circuit breaker. " +
      "Values are 4-decimal STRINGS on integer counts; a missing year means missing, never zero.",
  },
  {
    source_key: "OECD_PAT_WIPO_FIELDS",
    citation_prefix: "oecdpat-wipo",
    endpoint:
      "https://sdmx.oecd.org/public/rest/data/OECD.STI.PIE,DSD_PATENTS@DF_PATENTS_WIPO,1.0/.....{iso3}.....?startPeriod=2000",
    deep_link:
      "https://data-explorer.oecd.org/vis?df[ds]=dsDisseminateFinalDMZ&df[id]=DSD_PATENTS%40DF_PATENTS_WIPO",
    licence: "cite-only (held there conservatively — the OECD terms page is unread)",
    why_cite_only:
      "The OECD terms page 403s to curl and, via proxy, has no 'Creative Commons' string; 'Permitted Use' is a collapsed heading. Two OECD records cannot hold opposite postures on one unread page.",
    latam_geo:
      "16/25 — BLZ BOL DOM GUY HND HTI NIC PRY SUR return NO ROWS rather than zeros; an ingest that counts rows would SILENTLY DROP them",
    probe_2026_08_23:
      "SDMX-CSV 200 for REF_AREA=CHL from 2015: 1,011,343 B, 8,424 rows. First row " +
      "…,9P50_1,A,AP,PATN,APPLICATION,CHL,_Z,APPLICANT,_Z,WIPO_05,_Z,2023,0,A,1,0 — an EXPLICIT 0 with " +
      "OBS_STATUS 'A', which must not be coerced to null. The key needs ALL 11 dimension slots " +
      "(a short key returns 422) and REF_AREA is slot 6, hence '.....{ISO3}.....'. " +
      "PATENT_AUTHORITIES 9P50_1 and 9P50_2 are NOT interchangeable — pick one or double-count.",
  },
  {
    source_key: "EPO_LOD_SPARQL",
    citation_prefix: "epolod",
    endpoint: "https://data.epo.org/linked-data/query?query={sparql}&format=application%2Fsparql-results%2Bjson",
    deep_link: "https://data.epo.org/linked-data/data/publication/EP/{number}/{kind}/-",
    licence: "cite-only (no licence text retrievable; 'linked open data' in a product name is not a grant)",
    why_cite_only:
      "The documentation page is a JS shell with no 'licen'/'terms'/'Creative' string.",
    latam_geo: "queryable for every country; the value is WHICH ORGANISATIONS file, not a count",
    probe_2026_08_23:
      "COUNT(DISTINCT ?pub) over ?pub pat:applicantVC/vcard:hasAddress/pat:countryCode — " +
      "BRA 7,690 · MEX 2,455 · ARG 1,352 · CHL 1,172 · COL 471 (control: US 2,109,762). " +
      "TRAP: country lives on the ADDRESS node as pat:countryCode, NOT as vc:country-name — the wrong " +
      "shape returns 200 with an EMPTY bindings array, which must never be written as a zero. " +
      "A COUNT query always returns one binding, so bindings.length === 0 is the failure signal. " +
      "Expect the Brazil set to be dominated by multinational subsidiaries ('Ford Motor Company Brasil " +
      "Ltda.') — that finding IS the dependency story. Raise the timeout well above the house 25 s.",
  },
  {
    source_key: "WIPO_IPC_TECH_CONCORDANCE",
    citation_prefix: "wipo-ipc",
    endpoint: "https://www.wipo.int/documents/2948119/3215563/ipc_technology.xlsx",
    deep_link: "https://www.wipo.int/en/web/ip-statistics",
    licence: "cite-only (same WIPO statistics terms — do not republish the crosswalk itself)",
    why_cite_only:
      "May be used as an INTERNAL mapping input only; the file itself may not be re-served.",
    latam_geo: "n/a — it is an enabler, not a geo series",
    probe_2026_08_23:
      "200, 45,518 B, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, real parseable " +
      "workbook. NOT USED by this lane: the four frontier fields are cut from RAW IPC precisely because " +
      "the 35-field taxonomy buries quantum (G06N10) inside 'Computer technology' (spec §7.5). It becomes " +
      "necessary only when this lane is asked to report the WIPO 35-field frame itself.",
  },
];

/**
 * The two adapters that may write values. Cite-only sources are NOT here and
 * must never be added — see the licence wall at the top of this file.
 */
export const PATENTS_ADAPTERS: Adapter[] = [
  adapterInapiChilePatents,
  adapterSicColombiaPatents,
];
