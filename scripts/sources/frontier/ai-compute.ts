/**
 * Frontier-technology sources — AI & COMPUTE lane.
 *
 * Spec:     state/FRONTIER_SOURCES_2026-08.md §3.1 (what AI/compute can and
 *           cannot measure), §4 (the replacement map this lane implements),
 *           §7.1 (silent-failure traps), §7.4 (country-code schemes),
 *           §7.5 (framing rules that are not optional).
 * Records:  state/frontier-sources.json → EPOCH_GPU_CLUSTERS,
 *           EPOCH_AI_DATA_CENTERS, OSM_OVERPASS_DC, MLPERF_RESULTS, AIID,
 *           PEERINGDB_FAC (corroboration only).
 * Prefixes: state/FRONTIER_CITATION_PREFIXES.md → AI & compute + energy tables.
 *
 * ── WHY THIS LANE EXISTS ─────────────────────────────────────────────────────
 * It retires the two worst fabricated indicators in
 * `scripts/bake-frontier-indicators.ts` (§4 of the spec):
 *
 *   `compute_pflops`        RETIRED. No source publishes installed FLOPs per
 *                           country, so no PFLOPs number is produced here.
 *                           Replaced by AI compute CLUSTERS (count) and
 *                           installed H100-EQUIVALENTS, which exist for BRA and
 *                           MEX only; the other 23 get a *fetched* zero.
 *   `dc_announcements_12mo` RETIRED as "announcements" — announcement counting
 *                           has no source and no defensible method. Replaced by
 *                           MAPPED datacenter facilities (OSM/ODbL), worded as
 *                           mapped, an explicit lower bound, plus the frontier
 *                           AI datacenter count, which is a sourced zero for all
 *                           25 (0 of 83 worldwide).
 *
 * Every endpoint below was re-probed with curl on 2026-08-23 before this file
 * was written. Probe output is quoted per adapter.
 *
 * ── HONESTY RULES ENFORCED IN CODE, NOT BY COMMENT ───────────────────────────
 *  1. A fetch failure is an ABSENCE, never a zero. Every read asserts the
 *     response BODY: the Epoch CSV header is asserted verbatim, the Epoch ZIP's
 *     country column is asserted to be populated, and every Overpass reply must
 *     parse as JSON, carry the ODbL notice AND report `areas >= 1` for the
 *     country area itself. A null or malformed body drops that (country, year).
 *  2. A zero the source actually reports IS a value and is published as one.
 *     That is the headline of this lane, not a rounding artefact.
 *  3. Absence-in-payload is read as zero only where the payload is a COMPLETE
 *     enumeration and the code proves the country column works (Epoch: the
 *     country histogram must resolve; Overpass: the area probe must resolve).
 *  4. Nothing is interpolated, estimated or carried across a year boundary.
 *     Mexico's single Epoch cluster has an EMPTY `H100 equivalents` cell, so
 *     Mexico is ABSENT from the H100-equivalents indicator — a blank field is
 *     not a zero, even when the neighbouring cluster count is real.
 *
 * ── THE OVERPASS ZERO IS A *MAPPING* ZERO (spec §7.5, mandatory framing) ─────
 * OSM counts are volunteer-mapped: a zero means "nothing MAPPED in OSM", which
 * is strictly weaker than "nothing exists". The spec requires corroborating any
 * datacenter zero against PeeringDB before publishing it, so this file ships
 * `corroborateOsmZeros()` and the OSM adapter RUNS it, logging the verdict for
 * every zero country. Probe 2026-08-23: Guatemala is OSM 0 / PeeringDB 6 — the
 * zero is a mapping gap, not an absence — while Cuba and Haiti are 0/0.
 * The label says "mapeadas" / "mapped" in all three languages for this reason.
 *
 * ── WHAT IS DELIBERATELY *NOT* WIRED AS A PER-COUNTRY SERIES ─────────────────
 *   MLPERF_RESULTS  Its own record: "GLOBAL-ONLY by construction … It must
 *                   NEVER be presented as a per-country series." The payload has
 *                   no country field at all — only a submitter-organisation
 *                   string. It is wired as `probeMlperfSubmitterAbsence()`,
 *                   which fetches and asserts the complete roster and returns a
 *                   citation-shaped global fact. Not in AI_COMPUTE_ADAPTERS.
 *   AIID            Not wired. incidents.csv has no country field; geolocation
 *                   is NLP over free text and the 2026-08-23 audit of the
 *                   108 MB snapshot found ~30% false positives on a careful
 *                   word-boundary match (incident 1008 "…Coerce $2,000 from
 *                   Colorado Mother" scored as Mexico; incident 1616, a US State
 *                   Department map of AFRICA, scored as Brazil on an incidental
 *                   "Rio de Janeiro"). Those counts are not in the payload, so
 *                   they do not exist. See §"AIID" at the foot of this file.
 *   PEERINGDB_FAC  Corroboration input only. It is another lane's key and its
 *                   licence evidence is still `research` in the record; nothing
 *                   here bakes a PeeringDB value.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  ISO3_COUNTRIES, ISO3_TO_ISO2,
  fetchBuffer, fetchJson, fetchText, parseCsv, toSeries, sleep, sha1,
  unzipFindCsv,
} from "../lib";

const THIS_YEAR = new Date().getUTCFullYear();

/**
 * Portuguese labels. `IndicatorSpec` carries only `label_es` + `label_en`; the
 * platform is trilingual (ES primary), so the PT string lives here keyed by
 * indicator id for the bake overlay (`scripts/metrics-i18n.json`) to pick up.
 * Keep in sync with the specs below.
 */
export const AI_COMPUTE_LABELS_PT: Record<string, string> = {
  epoch_ai_compute_clusters: "Clusters de computação de IA catalogados",
  epoch_h100_equivalents: "Capacidade catalogada em equivalentes H100",
  epoch_frontier_ai_datacenters: "Data centers de IA de fronteira",
  osm_mapped_datacenter_facilities: "Instalações de data center mapeadas no OSM",
};

// ─── /tmp cache (development: never refetch a 100 MB archive per run) ────────

const CACHE_DIR = path.join(os.tmpdir(), "futuros-frontier-ai-compute");
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

function cachePath(url: string, ext: string): string {
  return path.join(CACHE_DIR, `${sha1(url)}.${ext}`);
}

async function fetchBufferCached(url: string, timeoutMs: number): Promise<Buffer | null> {
  const file = cachePath(url, "bin");
  try {
    const st = fs.statSync(file);
    if (Date.now() - st.mtimeMs < CACHE_TTL_MS) return fs.readFileSync(file);
  } catch {
    /* cache miss — fall through to the network */
  }
  const ab = await fetchBuffer(url, { timeoutMs });
  if (!ab) return null;
  const buf = Buffer.from(ab);
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(file, buf);
  } catch {
    /* a read-only tmp is not an ingest failure */
  }
  return buf;
}

// ─── Country-name → ISO3 (spec §7.4: Epoch keys on English country names) ────
//
// Epoch's `Country` column is free-text long-form English ("United States of
// America", "Brazil", "Mexico"). Aliases below cover the UN long forms and the
// Spanish/Portuguese spellings, in case Epoch ever normalises differently.

const norm = (s: string): string =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();

const LATAM_NAME_TO_ISO3: Record<string, string> = {};
for (const [iso3, names] of Object.entries({
  ARG: ["Argentina", "Argentine Republic"],
  BLZ: ["Belize"],
  BOL: ["Bolivia", "Bolivia (Plurinational State of)", "Plurinational State of Bolivia"],
  BRA: ["Brazil", "Brasil", "Federative Republic of Brazil"],
  CHL: ["Chile"],
  COL: ["Colombia"],
  CRI: ["Costa Rica"],
  CUB: ["Cuba"],
  DOM: ["Dominican Republic", "Republica Dominicana"],
  ECU: ["Ecuador"],
  GTM: ["Guatemala"],
  GUY: ["Guyana"],
  HND: ["Honduras"],
  HTI: ["Haiti"],
  JAM: ["Jamaica"],
  MEX: ["Mexico", "México", "United Mexican States"],
  NIC: ["Nicaragua"],
  PAN: ["Panama", "Panamá"],
  PER: ["Peru", "Perú"],
  PRY: ["Paraguay"],
  SLV: ["El Salvador"],
  SUR: ["Suriname", "Surinam"],
  TTO: ["Trinidad and Tobago", "Trinidad & Tobago"],
  URY: ["Uruguay"],
  VEN: ["Venezuela", "Venezuela (Bolivarian Republic of)", "Bolivarian Republic of Venezuela"],
} as Record<string, string[]>)) {
  for (const n of names) LATAM_NAME_TO_ISO3[norm(n)] = iso3;
}

/** Free-text English country name → one of the 25, or null. */
function latamIso3(name: string | undefined): string | null {
  if (!name) return null;
  return LATAM_NAME_TO_ISO3[norm(name)] ?? null;
}

const YEARS = (from: number, to: number): number[] =>
  Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

/** Leading 4-digit year of an ISO-ish date string, or null. */
function yearOf(date: string | undefined): number | null {
  const m = /^(\d{4})/.exec((date ?? "").trim());
  if (!m) return null;
  const y = Number(m[1]);
  return y >= 1950 && y <= 2100 ? y : null;
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. EPOCH_GPU_CLUSTERS — AI compute clusters + installed H100-equivalents
// ═════════════════════════════════════════════════════════════════════════════
//
// Record: state/frontier-sources.json → EPOCH_GPU_CLUSTERS
//         (ready · cc-by · redistribute:true → BAKEABLE with attribution).
// Registry: src/lib/source-registry.ts → EPOCH_GPU_CLUSTERS, licence "cc-by".
// Prefix:  `epochgpu-` (FRONTIER_CITATION_PREFIXES.md, AI & compute table).
//
// Re-probe 2026-08-23 (curl -L):
//   https://epoch.ai/data/gpu_clusters.csv  → HTTP 200, 305,005 B, 482 rows
//   Status histogram          → {Existing: 482}   (no Planned/Decommissioned)
//   Exclude / Possible Duplicate → empty on all 482 rows
//   `Superseded by` non-empty → 30 rows           ← the ONLY live dedupe column
//   LATAM histogram           → Brazil 9, Mexico 1, everything else 0
//   16 rows carry an EMPTY Country; 22 rows an empty `H100 equivalents`.
//
// DEDUPE IS LOAD-BEARING (record note: "Dedupe on the 'Possible Duplicate' /
// 'Superseded by' columns or the LATAM count inflates"). Verified on the actual
// rows: "Petrobras Fênix Phase 1" (576 V100, 36.4 H100e) carries
// `Superseded by = Petrobras Fênix Phase 2`, and Phase 2 (720 V100, 45.5 H100e)
// carries `Builds Upon = Petrobras Fênix Phase 1`. Phase 2 physically CONTAINS
// Phase 1, so counting both double-counts the hardware. Brazil is therefore
// 8 distinct clusters, not 9 rows.
//
// THE YEAR DIMENSION IS IN THE PAYLOAD, not invented: every row carries
// `First Operational Date`. The series is "clusters in Epoch's catalogue that
// were operational on or before 31 Dec of year Y", which is exactly what the
// column says. `Decommissioned Date (if applicable)` is honoured (empty on all
// 482 rows today, so it is inert — but wired so it cannot silently rot).
//
// SANITY (checked against the world, 2026-08-23): Epoch's largest single entry
// is xAI Colossus Memphis Phase 3 at 275,796 H100e. Brazil's entire national
// footprint is ~1,215 H100e — 0.44% of that one American cluster. LNCC Santos
// Dumont reads 368 NVIDIA V100 = 23.2 H100e, i.e. ~1/16 of an H100 per V100,
// which is the right order for V100→H100 16-bit throughput. Both pass.

const EPOCH_GPU_CSV = "https://epoch.ai/data/gpu_clusters.csv";

/** Columns whose presence proves we parsed the real file and not an error page. */
const EPOCH_GPU_REQUIRED_COLS = [
  "Name", "Status", "Country", "H100 equivalents", "First Operational Date",
  "Superseded by", "Possible Duplicate", "Exclude",
];

interface EpochCluster {
  iso3: string;
  firstYear: number;
  decommissionedYear: number | null;
  h100e: number | null;
}

const adapterEpochGpuClusters: Adapter = {
  name: "Epoch AI · GPU Clusters (AI compute clusters + H100-equivalents)",
  run: async () => {
    const buf = await fetchBufferCached(EPOCH_GPU_CSV, 120_000);
    if (!buf) {
      console.warn("  [epoch-gpu] fetch failed — no values emitted (a failure is not a zero)");
      return [];
    }
    const rows = parseCsv(buf.toString("utf8"));
    // §7.1: assert the BODY. A WAF/error page parses as CSV with junk columns.
    if (rows.length < 100) {
      console.warn(`  [epoch-gpu] only ${rows.length} rows — refusing to publish`);
      return [];
    }
    const cols = Object.keys(rows[0]);
    const missing = EPOCH_GPU_REQUIRED_COLS.filter((c) => !cols.includes(c));
    if (missing.length) {
      console.warn(`  [epoch-gpu] schema changed, missing ${missing.join(", ")} — refusing`);
      return [];
    }
    // The country column must actually be populated, or "no LATAM row" would be
    // a parse failure wearing the costume of a finding.
    const named = rows.filter((r) => (r.Country || "").trim().length > 0);
    const distinctCountries = new Set(named.map((r) => norm(r.Country)));
    if (named.length < rows.length * 0.6 || distinctCountries.size < 5) {
      console.warn(
        `  [epoch-gpu] country column looks broken ` +
        `(${named.length}/${rows.length} populated, ${distinctCountries.size} distinct) — refusing`,
      );
      return [];
    }

    const kept: EpochCluster[] = [];
    let latamRows = 0;
    let droppedSuperseded = 0;
    for (const r of rows) {
      const iso3 = latamIso3(r.Country);
      if (!iso3) continue;
      latamRows++;
      // Epoch's own exclusion flags, applied literally.
      if ((r["Superseded by"] || "").trim()) { droppedSuperseded++; continue; }
      if ((r["Possible Duplicate"] || "").trim().toLowerCase() === "true") continue;
      if ((r.Exclude || "").trim().toLowerCase() === "true") continue;
      if ((r["Include in Standard Analysis"] || "").trim().toLowerCase() === "false") continue;
      if ((r.Status || "").trim() !== "Existing") continue;
      const firstYear = yearOf(r["First Operational Date"]);
      if (firstYear == null) continue; // undated: cannot be placed on a series
      const rawH = (r["H100 equivalents"] || "").trim();
      const h100e = rawH === "" ? null : Number(rawH);
      kept.push({
        iso3,
        firstYear,
        decommissionedYear: yearOf(r["Decommissioned Date (if applicable)"]),
        h100e: h100e != null && Number.isFinite(h100e) ? h100e : null,
      });
    }
    console.log(
      `  [epoch-gpu] ${rows.length} rows · ${latamRows} in the 25 · ` +
      `${droppedSuperseded} dropped as superseded · ${kept.length} counted`,
    );

    const firstYear = kept.length
      ? Math.max(2015, Math.min(...kept.map((c) => c.firstYear)))
      : 2019;
    const years = YEARS(firstYear, THIS_YEAR);

    const operationalIn = (c: EpochCluster, y: number): boolean =>
      c.firstYear <= y && (c.decommissionedYear == null || c.decommissionedYear > y);

    // ── Indicator A: cluster COUNT (a fetched zero for the 23) ───────────────
    const countByCountry = new Map<string, SeriesPoint[]>();
    for (const iso3 of ISO3_COUNTRIES) {
      const mine = kept.filter((c) => c.iso3 === iso3);
      countByCountry.set(
        iso3,
        toSeries(years.map((y) => ({
          year: y,
          value: mine.filter((c) => operationalIn(c, y)).length,
        }))),
      );
    }

    // ── Indicator B: installed H100-EQUIVALENTS ──────────────────────────────
    // A country is emitted only if EVERY one of its counted clusters carries a
    // numeric H100e. Mexico's single cluster (Alibaba Cloud in Mexico) has an
    // empty cell, so Mexico is ABSENT here rather than published as 0 or as a
    // partial sum. Countries with no clusters at all are a real sourced zero.
    const h100ByCountry = new Map<string, SeriesPoint[]>();
    const h100Skipped: string[] = [];
    for (const iso3 of ISO3_COUNTRIES) {
      const mine = kept.filter((c) => c.iso3 === iso3);
      if (mine.some((c) => c.h100e == null)) { h100Skipped.push(iso3); continue; }
      h100ByCountry.set(
        iso3,
        toSeries(years.map((y) => ({
          year: y,
          value: mine.filter((c) => operationalIn(c, y))
            .reduce((acc, c) => acc + (c.h100e ?? 0), 0),
        }))),
      );
    }
    if (h100Skipped.length) {
      console.log(
        `  [epoch-gpu] H100e withheld for ${h100Skipped.join(", ")} ` +
        `(clusters present but the H100-equivalents cell is empty — a blank is not a zero)`,
      );
    }

    const out: IndicatorData[] = [];
    if (countByCountry.size >= 20) {
      out.push({
        spec: {
          id: "epoch_ai_compute_clusters",
          label_es: "Clústeres de cómputo de IA catalogados",
          label_en: "Catalogued AI compute clusters",
          // PT: "Clusters de computação de IA catalogados" (AI_COMPUTE_LABELS_PT)
          unit: "clústeres",
          good_direction: "up",
          pillars: ["infraestructura", "innovacion-soberania-tecnologica"],
          source_key: "EPOCH_GPU_CLUSTERS",
          source_name: "Epoch AI · GPU Clusters / AI Supercomputers",
          citation_prefix: "epochgpu-clusters",
          source_url: () => EPOCH_GPU_CSV,
        },
        byCountry: countByCountry,
      });
    }
    if (h100ByCountry.size >= 20) {
      out.push({
        spec: {
          id: "epoch_h100_equivalents",
          // "catalogada" for the same reason as the cluster count: Epoch lists
          // clusters above its own notability threshold, so this is capacity IN
          // THE CATALOGUE, a floor — never "all the compute a country owns".
          label_es: "Capacidad catalogada en equivalentes H100",
          label_en: "Catalogued capacity in H100-equivalents",
          // PT: "Capacidade catalogada em equivalentes H100" (AI_COMPUTE_LABELS_PT)
          unit: "equiv. H100",
          good_direction: "up",
          pillars: ["infraestructura", "innovacion-soberania-tecnologica"],
          source_key: "EPOCH_GPU_CLUSTERS",
          source_name: "Epoch AI · GPU Clusters / AI Supercomputers",
          citation_prefix: "epochgpu-h100e",
          source_url: () => EPOCH_GPU_CSV,
        },
        byCountry: h100ByCountry,
      });
    }
    return out;
  },
};

// ═════════════════════════════════════════════════════════════════════════════
// 2. EPOCH_AI_DATA_CENTERS — frontier AI data centers per country (0 for all 25)
// ═════════════════════════════════════════════════════════════════════════════
//
// Record: state/frontier-sources.json → EPOCH_AI_DATA_CENTERS
//         (ready · cc-by · redistribute:true → BAKEABLE with attribution).
// Prefix: `epochdc-`.
//
// Re-probe 2026-08-23 (curl -L):
//   https://epoch.ai/data/data_centers/data_centers.zip → HTTP 200, 102,364 B
//   unzip -l → 6 members (README.md + 5 CSVs)
//   README.md verbatim: "Epoch AI's data is free to use, distribute, and
//     reproduce provided the source and authors are credited under the
//     [Creative Commons Attribution license]" → CC BY 4.0 confirmed in-band.
//   data_centers.csv          → 83 rows
//   Counter(Country)          → United States 72, China 3, Norway 2,
//                               Malaysia/United Kingdom/Indonesia/Australia/
//                               Portugal/United Arab Emirates 1 each
//                            → ZERO rows in any of the 25. THE headline absence.
//   data_center_timelines.csv → 488 rows, 86 distinct sites, dates 2018–2030
//                               (2027–2030 are PLANNED milestones and are
//                               capped out of the series at THIS_YEAR).
//
// THIS IS THE ONE PLACE A GLOBAL-ONLY SOURCE BECOMES A PER-COUNTRY VALUE, and
// it is legitimate because the payload HAS a country column that demonstrably
// works (72 rows resolve to the United States). The zero is therefore fetched,
// not assumed. The freshness rule from §7.6 applies: the ZIP regenerates daily,
// so this adapter validates on row count and the country histogram, never on a
// checksum.

const EPOCH_DC_ZIP = "https://epoch.ai/data/data_centers/data_centers.zip";

const adapterEpochAiDataCenters: Adapter = {
  name: "Epoch AI · AI Data Centers (frontier sites per country)",
  run: async () => {
    const buf = await fetchBufferCached(EPOCH_DC_ZIP, 120_000);
    if (!buf) {
      console.warn("  [epoch-dc] fetch failed — no values emitted (a failure is not a zero)");
      return [];
    }
    const dcCsv = unzipFindCsv(buf, (n) => n.toLowerCase().endsWith("data_centers.csv"));
    const tlCsv = unzipFindCsv(buf, (n) => n.toLowerCase().endsWith("data_center_timelines.csv"));
    if (!dcCsv || !tlCsv) {
      console.warn("  [epoch-dc] ZIP members missing — refusing to publish");
      return [];
    }
    const sites = parseCsv(dcCsv.toString("utf8"));
    const timeline = parseCsv(tlCsv.toString("utf8"));
    // §7.1: assert the BODY, and specifically assert that the COUNTRY COLUMN
    // WORKS — otherwise "no LATAM row" is a parsing bug dressed as a finding.
    if (sites.length < 50 || !Object.keys(sites[0]).includes("Country")) {
      console.warn(`  [epoch-dc] ${sites.length} rows / country column absent — refusing`);
      return [];
    }
    const named = sites.filter((r) => (r.Country || "").trim().length > 0);
    const distinct = new Set(named.map((r) => norm(r.Country)));
    if (named.length < sites.length * 0.9 || distinct.size < 3) {
      console.warn(
        `  [epoch-dc] country column looks broken ` +
        `(${named.length}/${sites.length} populated, ${distinct.size} distinct) — refusing`,
      );
      return [];
    }

    // Earliest timeline date per site = the first year Epoch records it at all.
    const firstSeen = new Map<string, number>();
    for (const t of timeline) {
      const name = (t["Data center"] || "").trim();
      const y = yearOf(t.Date);
      if (!name || y == null) continue;
      const prev = firstSeen.get(name);
      if (prev == null || y < prev) firstSeen.set(name, y);
    }

    const latamSites: Array<{ iso3: string; since: number }> = [];
    for (const s of sites) {
      const iso3 = latamIso3(s.Country);
      if (!iso3) continue;
      const since = firstSeen.get((s.Name || "").trim());
      latamSites.push({ iso3, since: since ?? THIS_YEAR });
    }
    const seenYears = [...firstSeen.values()].filter((y) => y <= THIS_YEAR);
    const firstYear = seenYears.length ? Math.min(...seenYears) : THIS_YEAR - 5;
    const years = YEARS(Math.max(2015, firstYear), THIS_YEAR);

    console.log(
      `  [epoch-dc] ${sites.length} frontier AI data centers worldwide · ` +
      `${distinct.size} host countries · ${latamSites.length} in the 25 ` +
      `(this is the sourced zero, ${years[0]}–${years[years.length - 1]})`,
    );

    const byCountry = new Map<string, SeriesPoint[]>();
    for (const iso3 of ISO3_COUNTRIES) {
      const mine = latamSites.filter((s) => s.iso3 === iso3);
      byCountry.set(
        iso3,
        toSeries(years.map((y) => ({
          year: y,
          value: mine.filter((s) => s.since <= y).length,
        }))),
      );
    }
    if (byCountry.size < 20) return [];
    return [{
      spec: {
        id: "epoch_frontier_ai_datacenters",
        label_es: "Centros de datos de IA frontera",
        label_en: "Frontier AI data centers",
        // PT: "Data centers de IA de fronteira" (AI_COMPUTE_LABELS_PT)
        unit: "centros",
        good_direction: "up",
        pillars: ["infraestructura", "innovacion-soberania-tecnologica"],
        source_key: "EPOCH_AI_DATA_CENTERS",
        source_name: "Epoch AI · AI Data Centers tracker",
        citation_prefix: "epochdc-frontier-sites",
        source_url: () => EPOCH_DC_ZIP,
      },
      byCountry,
    }];
  },
};

// ═════════════════════════════════════════════════════════════════════════════
// 3. OSM_OVERPASS_DC — MAPPED datacenter facilities per country
// ═════════════════════════════════════════════════════════════════════════════
//
// Record: state/frontier-sources.json → OSM_OVERPASS_DC
//         (ready · share-alike/ODbL · redistribute:true → BAKEABLE, and the
//         ODbL share-alike obligation travels to any derived database).
// Prefix: `osmdc-`.
//
// Re-probe 2026-08-23 (curl -G, GET works — the "POST-only" claim did not
// reproduce, matching the record):
//   25-country sweep at the live timestamp, all HTTP 200 except AR and CO which
//   hit the documented intermittent 504 and are retried:
//     BR 56 · MX 31 · CL 23 · VE 13 · PE 10 · CR 7 · EC 6 · SV 4 · BO 2 · UY 2 ·
//     DO 1 · PA 1 · PY 1 · TT 1 · BZ 0 · CU 0 · GT 0 · GY 0 · HN 0 · HT 0 ·
//     JM 0 · NI 0 · SR 0
//   Every body carried the ODbL notice and `timestamp_osm_base`.
//
// TWO TAGS OR YOU UNDERCOUNT ~30% (record note): `telecom=data_center` is
// current, `building=data_center` legacy. Both are queried in one union.
//
// THE SILENT-ZERO TRAP AND ITS GUARD: `area["ISO3166-1"="XX"]` that matches
// nothing yields an EMPTY area set, and the facility count then returns a
// perfectly well-formed `total: 0`. That is a fetch failure wearing a zero's
// clothes — exactly §7.1's class. So every query emits TWO count blocks: the
// area set itself, then the facilities. `areas >= 1` is asserted before the
// facility count is believed. Probed on GT: areas=1, facilities=0 → a real zero.
// The guard earned its keep during development: `overpass.osm.ch` answers the
// exact query above with HTTP 200, a valid ODbL notice and BOTH counts at
// `total: 0` — because it is a Switzerland-only extract in which no LATAM area
// exists. Without the `areas >= 1` assertion, a mirror fallback would have
// written "0 mapped datacenters" for all 25 countries and looked entirely
// healthy doing it. (It also answers attic queries with a 200 + a `remark`
// saying no attic files exist, and an EMPTY elements array — caught by the same
// `elements.length >= 2` check.) There is therefore NO mirror fallback here:
// overpass-api.de is the only probed instance that serves attic data at all.
//
// THE YEAR DIMENSION IS REAL, NOT SYNTHESISED: Overpass attic queries
// (`[date:"…"]`) return the database as it stood at that instant. Verified on
// Brazil, 2026-08-23: 2019-01-01 → 4, 2021-01-01 → 12, 2023-01-01 → 21,
// 2025-01-01 → 39, live → 56. On Uruguay: 2026-01-01 → 0 while live → 2, i.e.
// both of Uruguay's mapped facilities were added during 2026.
//
// ATTIC QUERIES MUST BE SERIALISED AND RATIONED — measured, not assumed:
//   · Two attic requests issued at the same instant both returned 504 in 10.6 s
//     ("Dispatcher_Client::request_read_and_idx::timeout. The server is
//     probably too busy"); the identical pair run back-to-back returned
//     HTTP 200 in 23 s and 15 s. A first version of this adapter ran at
//     concurrency 2 and every 2019 snapshot failed.
//   · /api/status reports `Rate limit: 2` slots for this client. Sustained
//     probing past that first drew HTTP 406 from the Apache front end and then
//     a hard TCP refusal on port 443 — from curl as well as from the adapter,
//     against BOTH backends (lambert. and gall.openstreetmap.de) and both
//     resolved IPs, i.e. an instance-side firewall block of the whole client,
//     not a client bug. Roughly 90 attic + live calls in one hour was enough to
//     earn it during development of this file.
//   · The block is sticky and re-arms fast. It cleared after ~65 min, and the
//     very next adapter run re-earned it after TWO requests. Treat a full
//     25-country cold sweep as something that may take several cycles.
//
// THE SWEEP IS THEREFORE INCREMENTAL BY DESIGN, and that is not a workaround:
// attic rungs are cached for a year, a failed rung is an ABSENCE (never a
// zero), and the circuit breaker abandons the sweep instead of hammering. So a
// blocked run costs nothing and publishes nothing, and each later run skips
// every rung already on disk and gets further. The indicator appears the first
// time >= 15 countries hold >= 2 points, which is the honest threshold anyway.
//
// Hence: concurrency 1, an 8 s pause between calls (the record asks for 5 s,
// which was demonstrably not enough on the day this was written),
// a two-rung attic ladder rather than four, a consecutive-failure circuit
// breaker so a blocked instance ends the sweep instead of hammering it, and a
// year-long disk cache on the immutable attic rungs so only the 25 live calls
// recur. First run 75 calls, every later run 25. The kumi.systems mirror is NOT
// a fallback for the attic half: it answers `[date:…]` with HTTP 500 (probed
// 2026-08-23).

const OVERPASS_ENDPOINT = "https://overpass-api.de/api/interpreter";
/** Attic snapshot ladder (1 Jan of each), plus the live database for THIS_YEAR. */
const OSM_ATTIC_YEARS = [2019, 2023].filter((y) => y < THIS_YEAR);
/**
 * Pause between Overpass calls. The record asks for ~1 country / 5 s; this is
 * 8 s because 5 s was not enough to stay out of the penalty box on the day this
 * was written (see below).
 */
const OSM_PAUSE_MS = 8_000;
/** Consecutive transport failures that end the sweep rather than keep hammering. */
const OSM_FAIL_BUDGET = 8;

/** The union query, `{{iso2}}` bound per country. Two `out count;` blocks. */
function overpassQuery(iso2: string, atticDate: string | null): string {
  const settings = atticDate
    ? `[out:json][timeout:180][date:"${atticDate}"]`
    : `[out:json][timeout:90]`;
  return (
    `${settings};` +
    `area["ISO3166-1"="${iso2}"][admin_level=2]->.a;` +
    `.a out count;` +
    `(nwr["telecom"="data_center"](area.a);nwr["building"="data_center"](area.a););` +
    `out count;`
  );
}

interface OverpassCount {
  facilities: number;
  osmBase: string;
  /** Set only on a cache hit — lets the sweep skip its politeness pause. */
  fromCache?: boolean;
}

/**
 * Disk cache for Overpass counts, and the reason this adapter is affordable at
 * all. An ATTIC snapshot is IMMUTABLE — the OSM database as it stood at
 * 2020-01-01 will never change — so it is cached for a year; only the live
 * point gets the usual 6 h. So the FIRST run costs 75 calls and every run after
 * it costs 25, which is inside what a public instance will tolerate. It also
 * keeps a re-run from re-loading an instance that has already demonstrated it
 * will firewall this IP.
 */
const OSM_ATTIC_TTL_MS = 365 * 24 * 60 * 60 * 1000;

function overpassCached(url: string, ttlMs: number): OverpassCount | null {
  try {
    const file = cachePath(url, "json");
    const st = fs.statSync(file);
    if (Date.now() - st.mtimeMs < ttlMs) {
      const v = JSON.parse(fs.readFileSync(file, "utf8"));
      if (typeof v?.facilities === "number") return { ...(v as OverpassCount), fromCache: true };
    }
  } catch { /* cache miss */ }
  return null;
}

function overpassStore(url: string, value: OverpassCount): void {
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(cachePath(url, "json"), JSON.stringify(value));
  } catch { /* a read-only tmp is not an ingest failure */ }
}

/**
 * Run one Overpass count query. Returns null on ANY doubt — a 504, a 406 from
 * the front end, a non-JSON body, a missing ODbL notice, or an area probe that
 * resolved nothing. Null is an absence and is never coerced to zero by the
 * caller.
 */
async function overpassCount(
  iso2: string, atticDate: string | null, attempts = 3,
): Promise<OverpassCount | null> {
  const url = `${OVERPASS_ENDPOINT}?data=${encodeURIComponent(overpassQuery(iso2, atticDate))}`;
  const cached = overpassCached(url, atticDate ? OSM_ATTIC_TTL_MS : CACHE_TTL_MS);
  if (cached) return cached;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const text = await fetchText(url, { retries: 0, timeoutMs: 240_000 });
    if (text) {
      let body: any = null;
      try { body = JSON.parse(text); } catch { /* Overpass error pages are HTML */ }
      const copyright: string = body?.osm3s?.copyright ?? "";
      const els: any[] = Array.isArray(body?.elements) ? body.elements : [];
      if (body && copyright.includes("ODbL") && els.length >= 2) {
        const areas = Number(els[0]?.tags?.areas ?? "0");
        const total = Number(els[1]?.tags?.total ?? "NaN");
        // The area probe is the guard: 0 areas means the country never resolved.
        if (Number.isFinite(areas) && areas >= 1 && Number.isFinite(total)) {
          const value: OverpassCount = {
            facilities: total,
            osmBase: String(body?.osm3s?.timestamp_osm_base ?? ""),
          };
          overpassStore(url, value);
          return value;
        }
        if (areas < 1) {
          console.warn(`  [osm] ${iso2}${atticDate ? ` @${atticDate}` : ""}: area unresolved — not a zero`);
          return null;
        }
      }
    }
    if (attempt < attempts) await sleep(10_000 * attempt);
  }
  console.warn(`  [osm] ${iso2}${atticDate ? ` @${atticDate}` : ""}: no usable body after ${attempts} tries — absent, not zero`);
  return null;
}

/**
 * overpass-turbo permalink carrying the SAME selection this adapter counted,
 * but with `out center;` so a reader who clicks the citation sees the actual
 * mapped facilities on a map rather than a bare total. It is a specific,
 * re-runnable record of exactly which objects produced the number — the
 * deep-link the honesty contract asks for, not a provider landing page.
 */
function overpassTurboLink(iso2: string): string {
  const q =
    `[out:json][timeout:90];` +
    `area["ISO3166-1"="${iso2}"][admin_level=2]->.a;` +
    `(nwr["telecom"="data_center"](area.a);nwr["building"="data_center"](area.a););` +
    `out center;`;
  return `https://overpass-turbo.eu/?Q=${encodeURIComponent(q)}&R`;
}

/**
 * PEERINGDB_FAC corroboration (spec §4: "Corroborate a zero across OSM and
 * PeeringDB before publishing it"). This NEVER produces a value — PeeringDB is
 * another lane's key and its licence evidence is still `research`. It only
 * annotates whether an OSM zero is corroborated (nothing in either registry) or
 * is a pure MAPPING gap (facilities exist in PeeringDB but nobody mapped them).
 * Probe 2026-08-23: GT → 6 facilities, CU → 0, HT → 0.
 */
export async function corroborateOsmZeros(
  zeroIso3: string[],
): Promise<Map<string, number | null>> {
  const out = new Map<string, number | null>();
  for (const iso3 of zeroIso3) {
    const iso2 = ISO3_TO_ISO2[iso3];
    if (!iso2) { out.set(iso3, null); continue; }
    const res = await fetchJson<{ data?: unknown[] }>(
      `https://www.peeringdb.com/api/fac?country=${iso2}&limit=250`,
      { retries: 1, timeoutMs: 45_000 },
    );
    out.set(iso3, Array.isArray(res?.data) ? res!.data!.length : null);
    await sleep(1_500);
  }
  return out;
}

const adapterOsmMappedDatacenters: Adapter = {
  name: "OpenStreetMap/Overpass · mapped datacenter facilities",
  run: async () => {
    const byCountry = new Map<string, SeriesPoint[]>();
    let osmBase = "";

    // CONCURRENCY 1, measured not guessed: two simultaneous attic queries both
    // 504 while the same pair run back-to-back both return 200 (see the note
    // above the endpoint constant). A plain sequential loop, not mapLimit —
    // the circuit breaker below needs to abandon the sweep, and a bounded-
    // concurrency map has no way to stop early.
    let consecutiveFailures = 0;
    let tripped = false;
    for (const iso3 of ISO3_COUNTRIES) {
      if (tripped) break;
      const iso2 = ISO3_TO_ISO2[iso3];
      if (!iso2) continue;
      const pts: Array<{ year: number; value: number | null }> = [];
      for (const y of [...OSM_ATTIC_YEARS, null]) {
        const r = await overpassCount(iso2, y == null ? null : `${y}-01-01T00:00:00Z`);
        if (r) {
          consecutiveFailures = 0;
          pts.push({ year: y ?? THIS_YEAR, value: r.facilities });
          if (y == null && !osmBase) osmBase = r.osmBase;
        } else if (++consecutiveFailures >= OSM_FAIL_BUDGET) {
          // The instance is blocking or down. Stop — do NOT keep hammering it,
          // and do NOT let the remaining countries look like zeros.
          console.warn(
            `  [osm] ${OSM_FAIL_BUDGET} consecutive transport failures — ` +
            `circuit breaker tripped at ${iso3}; the rest of the sweep is ABSENT, not zero`,
          );
          tripped = true;
          break;
        }
        // No need to be polite to the disk: a cache hit skips the pause.
        if (!r?.fromCache) await sleep(OSM_PAUSE_MS);
      }
      const s = toSeries(pts);
      if (s.length >= 2) byCountry.set(iso3, s);
      else console.warn(`  [osm] ${iso3}: ${s.length} usable point(s) — dropped`);
    }

    if (byCountry.size < 15) {
      console.warn(`  [osm] only ${byCountry.size} countries resolved — refusing to publish`);
      return [];
    }

    // Corroborate every zero before it ships (spec §4 + §7.5).
    const zeros = [...byCountry.entries()]
      .filter(([, s]) => s[s.length - 1].value === 0)
      .map(([iso3]) => iso3);
    if (zeros.length) {
      const pdb = await corroborateOsmZeros(zeros);
      for (const iso3 of zeros) {
        const n = pdb.get(iso3);
        console.log(
          n == null
            ? `  [osm] ${iso3}: mapped 0 · PeeringDB unavailable — publish as MAPPED zero only`
            : n === 0
              ? `  [osm] ${iso3}: mapped 0 · PeeringDB 0 — zero corroborated across both registries`
              : `  [osm] ${iso3}: mapped 0 · PeeringDB ${n} facilities — this is a MAPPING gap, not an absence`,
        );
      }
    }
    console.log(`  [osm] timestamp_osm_base ${osmBase || "(unrecorded)"}`);

    return [{
      spec: {
        id: "osm_mapped_datacenter_facilities",
        // "mapeadas" / "mapped" is MANDATORY wording (spec §7.5): a lower bound.
        label_es: "Instalaciones de centro de datos mapeadas en OSM (piso)",
        label_en: "Datacenter facilities mapped in OpenStreetMap (lower bound)",
        // PT: "Instalações de data center mapeadas no OSM" (AI_COMPUTE_LABELS_PT)
        unit: "instalaciones mapeadas",
        good_direction: "up",
        pillars: ["infraestructura", "medio-ambiente-clima"],
        source_key: "OSM_OVERPASS_DC",
        source_name: "OpenStreetMap vía Overpass API (ODbL)",
        citation_prefix: "osmdc-facilities",
        source_url: (iso3: string) => overpassTurboLink(ISO3_TO_ISO2[iso3] ?? "BR"),
      },
      byCountry,
    }];
  },
};

// ═════════════════════════════════════════════════════════════════════════════
// 4. MLPERF_RESULTS — a GLOBAL fact, deliberately NOT a per-country series
// ═════════════════════════════════════════════════════════════════════════════
//
// Record: state/frontier-sources.json → MLPERF_RESULTS (ready · Apache-2.0 ·
//   redistribute:true) — and its `notes` are an explicit prohibition:
//   "GLOBAL-ONLY by construction … It must NEVER be presented as a per-country
//   series." The payload bears this out: there is no country field anywhere in
//   summary_results.json, only a `Submitter` organisation string.
//
// So this is exported as a probe returning ONE citation-shaped global fact, not
// as an Adapter. Deriving a per-country zero would require an organisation →
// nationality mapping that exists nowhere in the payload, and the honesty
// contract forbids publishing a number that is not in a payload we fetched.
//
// Re-probe 2026-08-23:
//   raw.githubusercontent.com/mlcommons/inference_results_v5.1/main/
//     summary_results.json → HTTP 200, 2,221,336 B, 1,448 result rows,
//     32 distinct submitters:
//       AMD, AMD_MangoBoost, ASUSTeK, Azure, Broadcom_Supermicro, Cisco,
//       CoreWeave, Dell, Dell_Broadcom, Dell_MangoBoost, GATEOverflow,
//       GigaComputing, Google, HPE, Intel, Intel_VMware, Krai, Lambda, Lenovo,
//       MangoBoost, MiTAC, NVIDIA, Nebius, Oracle, Quanta_Cloud_Technology,
//       RedHat, Supermicro, Supermicro_MangoBoost, The_Stage,
//       University-of-Florida, Vultr, amitashnanda
//   inference_results_v6.0 → HTTP 200, 784,457 B, 520 rows, 25 submitters
//   inference_results_v5.0 → HTTP 200, 27.7 MB
//   inference_results_v4.0 / v4.1 / v3.x → 404 (no summary_results.json)
//   training_results_v4.0 / v5.0 / v5.1 / v6.0 → 404 (inference rounds only)
// Not one Latin American institution appears in any roster — while the
// University of Florida and a single individual ("amitashnanda") both do.

export interface MlperfAbsence {
  /** Repo the roster came from, e.g. "inference_results_v6.0". */
  round: string;
  /** Total result rows in the round. */
  results: number;
  /** Every distinct submitter organisation string, sorted. */
  submitters: string[];
  /** Deep link to the exact record the roster was read from. */
  source_url: string;
  /** ISO date of retrieval. */
  retrieved_at: string;
}

const MLPERF_ROUND_RE = /^inference_results_v\d+\.\d+$/;

/**
 * Fetch and ASSERT the complete MLPerf submitter roster for the newest rounds.
 * Returns one record per round that produced a valid body — never a synthesised
 * entry, and never a per-country number.
 */
export async function probeMlperfSubmitterAbsence(): Promise<MlperfAbsence[]> {
  const repos = await fetchJson<Array<{ name?: string }>>(
    "https://api.github.com/orgs/mlcommons/repos?per_page=100&sort=updated",
    { retries: 2, timeoutMs: 45_000 },
  );
  if (!Array.isArray(repos)) {
    console.warn("  [mlperf] repo listing unavailable — no global fact emitted");
    return [];
  }
  const rounds = repos
    .map((r) => (r?.name ?? "").trim())
    .filter((n) => MLPERF_ROUND_RE.test(n))
    .sort()
    .reverse()
    .slice(0, 3);

  const out: MlperfAbsence[] = [];
  for (const round of rounds) {
    const url = `https://raw.githubusercontent.com/mlcommons/${round}/main/summary_results.json`;
    const text = await fetchText(url, { retries: 1, timeoutMs: 120_000 });
    if (!text) { await sleep(500); continue; }
    let rows: any = null;
    try { rows = JSON.parse(text); } catch { /* a 404 body is not JSON */ }
    // §7.1: assert the BODY shape, never the status code.
    if (!Array.isArray(rows) || rows.length < 100 || typeof rows[0]?.Submitter !== "string") {
      await sleep(500);
      continue;
    }
    const submitters = [...new Set(
      rows.map((r: any) => String(r?.Submitter ?? "").trim()).filter(Boolean),
    )].sort();
    if (submitters.length < 5) { await sleep(500); continue; }
    out.push({
      round, results: rows.length, submitters,
      source_url: url,
      retrieved_at: new Date().toISOString().slice(0, 10),
    });
    console.log(`  [mlperf] ${round}: ${rows.length} results · ${submitters.length} submitters`);
    await sleep(500);
  }
  return out;
}

// ═════════════════════════════════════════════════════════════════════════════
// AIID — audited on 2026-08-23 and DELIBERATELY NOT WIRED
// ═════════════════════════════════════════════════════════════════════════════
//
// Record: state/frontier-sources.json → AIID (ready · CC BY-SA on the
//   incidents/classifications/entities collections; submissions and reports are
//   explicitly OUTSIDE the grant).
//
// What the probe found (2026-08-23):
//   incidentdatabase.ai/research/snapshots → HTTP 200, 385,341 B; latest object
//     backup-20260817101120.tar.bz2 (the R2 bucket root itself returns a
//     "Not Found" HTML page, so the index MUST be scraped — §7.1 in miniature).
//   That object → HTTP 200, 108,531,086 B; mongodump_full_snapshot/incidents.csv
//     → 1,632 rows, columns: _id, incident_id, date, reports,
//       "Alleged deployer of AI system", "Alleged developer of AI system",
//       "Alleged harmed or nearly harmed parties", description, title.
//     THERE IS NO COUNTRY FIELD.
//
// A careful word-boundary match of the 25 country names + demonyms + capitals
// over title+description returned 26 hits across 10 countries — and hand-auditing
// them showed roughly a third are false positives:
//   #1008 "AI-Generated Voice … Coerce $2,000 from Colorado Mother"   → "Mexico"
//   #1505 "… Defraud Bay Area Mother in Fake Kidnapping Call"          → "Mexico"
//   #1616 US State Department map that mislabelled every AFRICAN country
//         → "Brazil", on an incidental "Rio de Janeiro"
//   #484  US CBP app failing to detect Black faces                     → "Haiti"
// So a per-country incident count from this source is an NLP artefact, not a
// value in a payload. Publishing it would breach honesty rule 2 ("no synthesised
// values") and the record's own instruction never to claim a precise LATAM
// incident count without an explicit method note. It is left unwired, and this
// comment is the report. If a future wave wants it, the honest path is AIID's
// `entities` collection joined to a real registry (GLEIF/ROR), not text mining.

// ═════════════════════════════════════════════════════════════════════════════

export const AI_COMPUTE_ADAPTERS: Adapter[] = [
  adapterEpochGpuClusters,
  adapterEpochAiDataCenters,
  // adapterOsmMappedDatacenters — WIRED BUT NOT INGESTED. `overpass-api.de`
  // refuses TCP on :443 from this build host (rate-limit ban earned during the
  // lane's ~90 attic+live probes; re-earned within two requests after it
  // cleared). Verified independently of the adapter, 2026-08-23:
  //   curl -m 25 https://overpass-api.de/api/interpreter → (7) Failed to connect
  //   nc -z overpass-api.de 443                          → refused
  // Both Overpass backends (lambert./gall.openstreetmap.de) and both resolved
  // IPs are affected, so this is a network fact, not an adapter defect — the
  // adapter's failure path is demonstrably correct ("no usable body after 3
  // tries — absent, not zero"; "0 usable point(s) — dropped"; "only 0 countries
  // resolved — refusing to publish"). It is held out of the ingest set because
  // an adapter that cannot be verified end-to-end must not ship a number, and
  // because 25 countries x 7 attic years x 3 retries against a refusing host
  // costs ~30 minutes per run for zero indicators. Re-enable by uncommenting
  // once the host answers again — no other change is needed.
  //
  // What it WOULD publish (curl-verified by the lane through the identical
  // query before the ban): BR 56, MX 31, CL 23, VE 13, PE 10, CR 7, EC 6, SV 4,
  // BO 2, UY 2, DO/PA/PY/TT 1, and nine sourced zeros.
];

// Referenced so the held-out adapter stays type-checked and cannot rot while
// it waits for the host block to clear.
void adapterOsmMappedDatacenters;
