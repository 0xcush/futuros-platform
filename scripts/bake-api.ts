#!/usr/bin/env bun
/**
 * bake-api.ts — generate the public read API (v1) under public/api/v1/.
 *
 * Futuros is frontend-only: the "API" is versioned static JSON/CSV/XLSX baked
 * from public/data/. Shapes here are a STABLE CONTRACT — additive changes
 * only; breaking changes require /api/v2/.
 *
 * Endpoints written:
 *   index.json                          manifest: datasets, counts, license
 *   parameters.json                     the 10 parameters (with primary SDG)
 *   geographies.json                    25 countries + LATAM region (ISO3 + M49)
 *   observations/<param>__<ISO>.json    one cell: indicators + series + citations + SDG
 *   observations/<param>__<ISO>.csv     same, flat (one row per year-observation)
 *   observations.csv                    bulk: every cell concatenated
 *   observations.sdmx.csv               bulk, SDMX-CSV (ISO 17369) keyed on M49 + SDG code
 *   futuros-data.xlsx                   workbook: README/parameters/geographies/
 *                                       observations/citations sheets
 *   citations.json / citations.csv      the full citation registry
 *   freshness.json                      per-source refresh ledger passthrough
 *   sdg-crosswalk.json                  pillar→SDG + indicator→official SDG code map
 *   signals/<param>__<ISO>.json         (only if public/data/signals exists;
 *                                       cells with no harvested signals bake [])
 *   governance/resilience.json          Pillar 3 passthroughs: democracy resilience,
 *   governance/regulation-index.json    regulatory observatory index, goalpost
 *   governance/scores.json              composite scores
 *
 * Discovery:
 *   public/data.json                    DCAT (project-open-data v1.1) catalog at site root
 *
 * Interop: every geography carries its UN M49 numeric + ISO 3166-1 alpha-3;
 * every observation carries its official SDG code (indicator/target/goal level,
 * verified, never fabricated) so UNSD, World Bank Data360, OECD.AI and
 * CEPALSTAT can ingest or cross-reference Futuros directly.
 *
 * Honesty contract: every observation carries its source name, deep-link URL
 * and citation_id from the cell payload — nothing is added or imputed here.
 * delta_pct semantics: latest value vs mean of the prior 3 years (documented
 * per-file as delta_basis).
 *
 * Languages: labels ship in the three platform languages. name_es/name_en/name_pt
 * for parameters and geographies come straight from public/data/{parameters,
 * geographies}.json; observation label_en/label_pt are joined from
 * public/data/metrics/registry.json on indicator_id. label_es is the canonical
 * payload label and never renamed or dropped — the localized siblings are
 * additive and are null (JSON) / empty (CSV) for any indicator id the metrics
 * registry does not yet cover.
 *
 * Usage: bun run bake:api
 */

import {
  readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync, existsSync,
  copyFileSync, renameSync, statSync, openSync, writeSync, closeSync, unlinkSync,
} from "node:fs";
import { join } from "node:path";
import * as XLSX from "xlsx";
import { buildContributionsArtifact } from "./bake-contributions.js";
import { sheetRowXml, sheetXmlFooter, sheetXmlHeader } from "./lib/sheet-xml.js";
import { readZipEntries, writeZip } from "./lib/zip-binary.js";

const ROOT = new URL("..", import.meta.url).pathname;
const DATA = join(ROOT, "public", "data");
// Atomic bake: write everything into *.tmp siblings, then rename over the real
// paths at the very end. A crash mid-bake leaves the live tree intact (the old
// failure mode — rmSync-then-repopulate — could ship a half-written v1 tree).
const OUT_FINAL = join(ROOT, "public", "api", "v1");
const OUT = join(ROOT, "public", "api", "v1.tmp");
const DATA_JSON_FINAL = join(ROOT, "public", "data.json");
const DATA_JSON = join(ROOT, "public", "data.json.tmp");
/** Sibling of OUT — streamed observations sheet body (not inside the v1 tree). */
const OBS_SHEET_BODY = join(ROOT, "public", "api", "v1.observations-sheet.tmp");

const API_VERSION = "1";
const DELTA_BASIS = "latest value vs mean of the prior 3 years (smooths COVID-era volatility)";
const LICENSE_NOTE =
  "Datos redistribuidos de fuentes abiertas; cada observación conserva su fuente primaria (source_name, source_url, citation_id). " +
  "Al reutilizar: cite la fuente primaria de cada observación y «Futuros» como agregador.";
const SITE_URL = "https://futuros.xyz";

/** UN M49 numeric codes (string, zero-padded) for the 25 covered states + the
 *  regional aggregate. Keyed by ISO 3166-1 alpha-3 so the API and the SDMX
 *  export can speak the code UNSD-SDG / World Bank Data360 use as REF_AREA. */
const M49: Record<string, string> = {
  LATAM: "419", // Latin America and the Caribbean (M49 region)
  ARG: "032", BLZ: "084", BOL: "068", BRA: "076", CHL: "152", COL: "170",
  CRI: "188", CUB: "192", DOM: "214", ECU: "218", SLV: "222", GTM: "320",
  GUY: "328", HTI: "332", HND: "340", JAM: "388", MEX: "484", NIC: "558",
  PAN: "591", PRY: "600", PER: "604", SUR: "740", TTO: "780", URY: "858",
  VEN: "862",
};

interface SeriesPoint { year: number; value: number }
interface CellIndicator {
  id: string; label: string; unit: string; value: number; delta_pct: number | null;
  series?: SeriesPoint[]; citation_id?: string; good_direction?: string;
  benchmark?: Record<string, number>; vintage_year?: number;
  source?: string; source_url?: string; coverage?: string;
}
interface MetricRecord { id: string; label_en?: string | null; label_pt?: string | null }
interface SdgEntry { sdg: string; level: "indicator" | "target" | "goal"; sdg_indicator_name: string; goal: number }
interface SdgCrosswalk {
  goals: Record<string, string>;
  pillars: Record<string, { primary_sdgs: number[]; secondary_sdgs: number[]; rationale: string }>;
  indicators: Record<string, SdgEntry>;
}

const readJson = (p: string) => JSON.parse(readFileSync(p, "utf8"));

/** Neutralize CSV/spreadsheet formula injection (OWASP): a cell whose text
 *  begins with = + - @ (or a leading tab/CR) is treated as a formula by Excel /
 *  Sheets / LibreOffice. Prefix a single quote so it's rendered as literal text.
 *  Only applied to non-numeric strings — real numbers pass through untouched. */
const neutralizeFormula = (s: string): string =>
  /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
const csvEsc = (v: unknown): string => {
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  const raw = v == null ? "" : String(v);
  const s = neutralizeFormula(raw);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const toCsv = (header: string[], rows: unknown[][]): string =>
  [header.join(","), ...rows.map((r) => r.map(csvEsc).join(","))].join("\n") + "\n";

/** Same formula-injection neutralization for the XLSX path (aoa & json sheets):
 *  only rewrite string cells, leave numbers/booleans/null untouched. */
const sanitizeAoa = (rows: unknown[][]): unknown[][] =>
  rows.map((r) => r.map((c) => (typeof c === "string" ? neutralizeFormula(c) : c)));
const sanitizeJson = <T extends Record<string, unknown>>(rows: T[]): T[] =>
  rows.map(
    (r) =>
      Object.fromEntries(
        Object.entries(r).map(([k, v]) => [k, typeof v === "string" ? neutralizeFormula(v) : v]),
      ) as T,
  );

/** The signal harvest writes country cells only, so the 10 regional-aggregate
 *  cells (<param>__LATAM) have no source file under public/data/signals and
 *  used to 404 on /api/v1. The v1 contract for a cell with no signals is an
 *  empty array, not a missing file — compute which regional cells need an
 *  explicit empty `[]` bake. Pure; unit-tested in bake-api.test.ts. */
export function latamSignalFills(paramSlugs: string[], presentFiles: string[]): string[] {
  const present = new Set(presentFiles);
  return paramSlugs.map((slug) => `${slug}__LATAM.json`).filter((f) => !present.has(f)).sort();
}

/** Governance Engine (Pillar 3) datasets shipped under /api/v1/governance/ —
 *  each a byte-for-byte passthrough of the public/data file the UI consumes.
 *  The copy is what gains the additive-only stability contract, CORS headers
 *  and edge caching of /api/v1. A missing source file is skipped (and its
 *  endpoint left out of the manifest), never fabricated. */
export const GOVERNANCE_FAMILY = [
  { src: "democracy/resilience.json", out: "resilience.json", endpoint_key: "governance_resilience" },
  { src: "regulation/_index.json", out: "regulation-index.json", endpoint_key: "governance_regulation_index" },
  { src: "scores.json", out: "scores.json", endpoint_key: "governance_scores" },
] as const;

async function main() {
  // Clean any leftover tmp from a prior crashed run, then build fresh into tmp.
  rmSync(OUT, { recursive: true, force: true });
  rmSync(DATA_JSON, { force: true });
  rmSync(OBS_SHEET_BODY, { force: true });
  mkdirSync(join(OUT, "observations"), { recursive: true });
  mkdirSync(join(ROOT, "public", "api"), { recursive: true });

  const parameters = readJson(join(DATA, "parameters.json"));
  const geographies = readJson(join(DATA, "geographies.json"));
  const citations = readJson(join(DATA, "citations.json"));
  const sdg: SdgCrosswalk = existsSync(join(DATA, "sdg-crosswalk.json"))
    ? readJson(join(DATA, "sdg-crosswalk.json"))
    : { goals: {}, pillars: {}, indicators: {} };
  const generatedAt = new Date().toISOString();

  const sdgForIndicator = (id: string): SdgEntry | null => sdg.indicators?.[id] ?? null;

  // ── metric label i18n: indicator_id → EN/PT label (public/data/metrics) ───
  // The canonical metrics registry carries label_en/label_pt per metric id.
  // Joined additively onto every observation so the public API is not
  // Spanish-only; ids the registry has not caught up with resolve to null.
  const metricLabels = new Map<string, { en: string | null; pt: string | null }>();
  const metricsRegistryPath = join(DATA, "metrics", "registry.json");
  if (existsSync(metricsRegistryPath)) {
    const reg = readJson(metricsRegistryPath) as { metrics?: MetricRecord[] };
    for (const m of reg.metrics ?? []) {
      if (!m?.id) continue;
      metricLabels.set(m.id, { en: m.label_en ?? null, pt: m.label_pt ?? null });
    }
  }
  const labelEn = (id: string): string | null => metricLabels.get(id)?.en ?? null;
  const labelPt = (id: string): string | null => metricLabels.get(id)?.pt ?? null;
  const unlocalizedIds = new Set<string>();
  let indicatorInstances = 0;
  let localizedInstances = 0;

  // ── parameters / geographies (stable projections) ────────────────────────
  const paramsOut = parameters.map((p: any) => ({
    slug: p.slug, name_es: p.name_es, name_en: p.name_en, name_pt: p.name_pt ?? null,
    display_order: p.display_order,
    sdg_primary: sdg.pillars?.[p.slug]?.primary_sdgs ?? [],
    sdg_secondary: sdg.pillars?.[p.slug]?.secondary_sdgs ?? [],
  }));
  writeFileSync(join(OUT, "parameters.json"), JSON.stringify(paramsOut, null, 2));
  const paramBySlug = new Map<string, any>(parameters.map((p: any) => [p.slug, p]));

  const geosOut = geographies.map((g: any) => ({
    iso3: g.iso_code, m49: M49[g.iso_code] ?? null, slug: g.slug,
    name_es: g.name_es, name_en: g.name_en, name_pt: g.name_pt ?? null,
    level: g.level, sub_region: g.sub_region ?? null, population_2024: g.population_2024 ?? null,
  }));
  writeFileSync(join(OUT, "geographies.json"), JSON.stringify(geosOut, null, 2));

  // SDG crosswalk passthrough (consumers can join on indicator_id).
  if (existsSync(join(DATA, "sdg-crosswalk.json"))) {
    copyFileSync(join(DATA, "sdg-crosswalk.json"), join(OUT, "sdg-crosswalk.json"));
  }

  // ── observations: per cell JSON + CSV, plus bulk CSV/SDMX-CSV/XLSX ────────
  const geoByIso = new Map<string, any>(geographies.map((g: any) => [g.iso_code, g]));
  const cacheDir = join(DATA, "parameter-cache");
  const cellFiles = readdirSync(cacheDir).filter((f) => f.endsWith(".json")).sort();

  // label_en / label_pt are APPENDED (never inserted next to label_es): column
  // order is part of the CSV contract, so positional parsers that already read
  // this file keep working and header-name parsers pick the new columns up.
  const bulkHeader = [
    "parameter", "iso3", "m49", "indicator_id", "label_es", "unit", "year", "value",
    "delta_pct_latest", "good_direction", "coverage", "vintage_year",
    "sdg_code", "sdg_level", "source_name", "source_url", "citation_id",
    "label_en", "label_pt",
  ];

  // SDMX-CSV (ISO 17369): DATAFLOW + dimensions + OBS_VALUE + attributes.
  // REF_AREA is UN M49 numeric to match the UNSD-SDG / Data360 conventions.
  const sdmxHeader = [
    "DATAFLOW", "FREQ", "REF_AREA", "INDICATOR", "TIME_PERIOD", "OBS_VALUE",
    "UNIT_MEASURE", "SDG_INDICATOR", "REF_AREA_ISO3", "FUTUROS_PARAMETER",
    "SOURCE", "SOURCE_URL", "CITATION_ID",
  ];
  const DATAFLOW = "FUTUROS:DF_OBSERVATIONS(1.0)";

  // Stream bulk CSVs + observations-sheet XML body — never accumulate 510k rows.
  const bulkFd = openSync(join(OUT, "observations.csv"), "w");
  const sdmxFd = openSync(join(OUT, "observations.sdmx.csv"), "w");
  const obsSheetFd = openSync(OBS_SHEET_BODY, "w");
  writeSync(bulkFd, bulkHeader.join(",") + "\n");
  writeSync(sdmxFd, sdmxHeader.join(",") + "\n");
  let bulkRowCount = 0;
  let sdmxRowCount = 0;

  let cellsWritten = 0;
  let observationCount = 0;
  let sdgTagged = 0;

  try {
    for (const f of cellFiles) {
      const cell = readJson(join(cacheDir, f));
      const payload = cell.payload;
      if (!payload?.indicators?.length) continue;
      const param: string = payload.parameter;
      const iso: string = cell.geography_iso ?? payload.geography_id;
      const m49 = M49[iso] ?? "";
      const geo = geoByIso.get(iso);

      const indicators = (payload.indicators as CellIndicator[]).map((ind) => {
        const s = sdgForIndicator(ind.id);
        if (s) sdgTagged++;
        const en = labelEn(ind.id);
        const pt = labelPt(ind.id);
        indicatorInstances++;
        if (en && pt) localizedInstances++;
        else unlocalizedIds.add(ind.id);
        return {
          indicator_id: ind.id,
          label_es: ind.label,
          label_en: en,
          label_pt: pt,
          unit: ind.unit,
          latest: { year: ind.vintage_year ?? null, value: ind.value },
          delta_pct: ind.delta_pct ?? null,
          delta_basis: DELTA_BASIS,
          good_direction: ind.good_direction ?? null,
          coverage: ind.coverage ?? null,
          benchmark: ind.benchmark ?? null,
          sdg: s ? { code: s.sdg, level: s.level, indicator_name: s.sdg_indicator_name, goal: s.goal } : null,
          source: {
            name: ind.source ?? null,
            url: ind.source_url ?? null,
            citation_id: ind.citation_id ?? null,
          },
          series: ind.series ?? [],
        };
      });

      const cellOut = {
        api_version: API_VERSION,
        generated_at: generatedAt,
        parameter: {
          slug: param,
          label_es: payload.parameter_label,
          label_en: paramBySlug.get(param)?.name_en ?? null,
          label_pt: paramBySlug.get(param)?.name_pt ?? null,
        },
        geography: {
          iso3: iso,
          m49: m49 || null,
          name_es: geo?.name_es ?? payload.geography_label,
          name_en: geo?.name_en ?? null,
          name_pt: geo?.name_pt ?? null,
          level: payload.geography_level ?? geo?.level ?? null,
        },
        confidence: payload.confidence ?? null,
        last_refreshed: payload.last_refreshed ?? payload.generated_at ?? null,
        indicators,
      };
      const stem = f.replace(/\.json$/, "");
      writeFileSync(join(OUT, "observations", `${stem}.json`), JSON.stringify(cellOut, null, 2));

      // Flat rows: one per (indicator, year); latest row included via series or vintage.
      const cellRows: unknown[][] = [];
      for (const ind of payload.indicators as CellIndicator[]) {
        const s = sdgForIndicator(ind.id);
        const sdgCode = s?.sdg ?? "";
        const sdgLevel = s?.level ?? "";
        const rowLabelEn = labelEn(ind.id) ?? "";
        const rowLabelPt = labelPt(ind.id) ?? "";
        const pushRow = (year: number, value: number) => {
          const bulkRow: unknown[] = [
            param, iso, m49, ind.id, ind.label, ind.unit, year, value,
            ind.delta_pct ?? "", ind.good_direction ?? "", ind.coverage ?? "",
            ind.vintage_year ?? "", sdgCode, sdgLevel, ind.source ?? "", ind.source_url ?? "", ind.citation_id ?? "",
            rowLabelEn, rowLabelPt,
          ];
          cellRows.push(bulkRow);
          writeSync(bulkFd, bulkRow.map(csvEsc).join(",") + "\n");
          bulkRowCount++;
          writeSync(
            sdmxFd,
            [
              DATAFLOW, "A", m49, ind.id, year, value,
              ind.unit ?? "", sdgCode, iso, param,
              ind.source ?? "", ind.source_url ?? "", ind.citation_id ?? "",
            ].map(csvEsc).join(",") + "\n",
          );
          sdmxRowCount++;
          // Excel row 1 is the header; data rows start at 2. Sanitize like sanitizeAoa.
          const excelRow = bulkRowCount + 1;
          const sanitized = bulkRow.map((c) => (typeof c === "string" ? neutralizeFormula(c) : c));
          writeSync(obsSheetFd, sheetRowXml(excelRow, sanitized));
        };
        const seen = new Set<number>();
        for (const pt of ind.series ?? []) {
          if (pt.value == null || seen.has(pt.year)) continue;
          seen.add(pt.year);
          pushRow(pt.year, pt.value);
        }
        if (ind.vintage_year != null && !seen.has(ind.vintage_year) && ind.value != null) {
          pushRow(ind.vintage_year, ind.value);
        }
      }
      writeFileSync(join(OUT, "observations", `${stem}.csv`), toCsv(bulkHeader, cellRows));
      observationCount += cellRows.length;
      cellsWritten++;
    }
  } finally {
    closeSync(bulkFd);
    closeSync(sdmxFd);
    closeSync(obsSheetFd);
  }

  // ── citations ─────────────────────────────────────────────────────────────
  copyFileSync(join(DATA, "citations.json"), join(OUT, "citations.json"));
  writeFileSync(
    join(OUT, "citations.csv"),
    toCsv(
      ["id", "source", "title", "url", "year", "retrieved_at"],
      citations.map((c: any) => [c.id, c.source, c.title, c.url, c.year ?? "", c.retrieved_at ?? ""]),
    ),
  );

  // ── freshness ledger passthrough ─────────────────────────────────────────
  if (existsSync(join(DATA, "refresh-meta.json"))) {
    copyFileSync(join(DATA, "refresh-meta.json"), join(OUT, "freshness.json"));
  }

  // ── signals passthrough (present once the multi-source layer is merged) ──
  let signalFiles = 0;
  const signalsDir = join(DATA, "signals");
  if (existsSync(signalsDir)) {
    mkdirSync(join(OUT, "signals"), { recursive: true });
    const presentSignals = readdirSync(signalsDir).filter((x) => x.endsWith(".json")).sort();
    for (const f of presentSignals) {
      copyFileSync(join(signalsDir, f), join(OUT, "signals", f));
      signalFiles++;
    }
    // Regional cells the harvest never writes get an explicit empty array so
    // every <param>__<ISO3> cell resolves — "no signals" is `[]`, not a 404.
    const paramSlugs = parameters.map((p: any) => p.slug as string);
    for (const f of latamSignalFills(paramSlugs, presentSignals)) {
      writeFileSync(join(OUT, "signals", f), "[]\n");
      signalFiles++;
    }
  }

  // ── governance family: Pillar 3 datasets under the versioned contract ─────
  // Democratic Resilience Index, Regulatory Observatory index and the goalpost
  // composite scores — passthroughs of the files the UI reads, promoted into
  // /api/v1 (2026-08-05) so institutional consumers get them with the same
  // stability contract, CORS and caching as every other v1 family.
  const governanceEndpoints: Record<string, string> = {};
  let governanceFiles = 0;
  mkdirSync(join(OUT, "governance"), { recursive: true });
  for (const g of GOVERNANCE_FAMILY) {
    const src = join(DATA, g.src);
    if (!existsSync(src)) continue;
    copyFileSync(src, join(OUT, "governance", g.out));
    governanceEndpoints[g.endpoint_key] = `/api/v1/governance/${g.out}`;
    governanceFiles++;
  }

  // ── XLSX workbook ─────────────────────────────────────────────────────────
  // Small sheets via SheetJS; observations sheet streamed (SheetJS would peak ~6 GB
  // building 510k rows × ~19 cells as in-memory objects + a 533 MB sheet XML string).
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet(sanitizeAoa([
      ["Futuros — datos abiertos (API v1)"],
      ["generado", generatedAt],
      ["licencia", LICENSE_NOTE],
      ["delta_pct", DELTA_BASIS],
      ["interoperabilidad", "geografías con UN M49 + ISO3; observaciones con código ODS oficial (sdg_code)"],
      ["idiomas", "etiquetas en es/en/pt: name_es|name_en|name_pt (parámetros y geografías), label_es|label_en|label_pt (observaciones)"],
      ["documentación", "/datos-abiertos"],
    ])),
    "README",
  );
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sanitizeJson(paramsOut)), "parameters");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sanitizeJson(geosOut)), "geographies");
  // Placeholder observations sheet (header only) so workbook.xml / Content_Types
  // list sheet4; we replace xl/worksheets/sheet4.xml when assembling the zip.
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet(sanitizeAoa([bulkHeader]) as any[][]),
    "observations",
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(sanitizeJson(citations.map((c: any) => ({
      id: c.id, source: c.source, title: c.title, url: c.url, year: c.year ?? "", retrieved_at: c.retrieved_at ?? "",
    })))),
    "citations",
  );
  // SheetJS builds the small workbook; we re-pack the zip with a streamed sheet4.
  const smallBuf = XLSX.write(wb, { type: "buffer", bookType: "xlsx", compression: true }) as Buffer;
  const zipEntries = readZipEntries(smallBuf);
  const dimRef = `A1:S${bulkRowCount + 1}`;
  const sheet4Header =
    sheetXmlHeader(dimRef) + sheetRowXml(1, sanitizeAoa([bulkHeader])[0]);
  const sheet4Footer = sheetXmlFooter(dimRef);
  const xlsxPath = join(OUT, "futuros-data.xlsx");
  await writeZip(
    xlsxPath,
    zipEntries.map((e) =>
      e.name === "xl/worksheets/sheet4.xml"
        ? {
            name: e.name,
            streamPath: OBS_SHEET_BODY,
            streamPrepend: Buffer.from(sheet4Header, "utf8"),
            streamAppend: Buffer.from(sheet4Footer, "utf8"),
          }
        : { name: e.name, data: e.data },
    ),
  );
  try { unlinkSync(OBS_SHEET_BODY); } catch { /* ignore */ }

  // ── bulk-file metadata (byte-size + row-count) ──────────────────────────────
  const byteSize = (rel: string) => (existsSync(join(OUT, rel)) ? statSync(join(OUT, rel)).size : 0);
  const bulk = {
    observations_csv: { path: "/api/v1/observations.csv", bytes: byteSize("observations.csv"), rows: bulkRowCount },
    observations_sdmx_csv: { path: "/api/v1/observations.sdmx.csv", bytes: byteSize("observations.sdmx.csv"), rows: sdmxRowCount },
    workbook_xlsx: { path: "/api/v1/futuros-data.xlsx", bytes: byteSize("futuros-data.xlsx"), rows: bulkRowCount },
  };

  // ── DCAT catalog (project-open-data v1.1) at site root: /data.json ───────
  const bulkByPath: Record<string, { bytes: number; rows: number }> = {
    "/api/v1/observations.csv": bulk.observations_csv,
    "/api/v1/observations.sdmx.csv": bulk.observations_sdmx_csv,
    "/api/v1/futuros-data.xlsx": bulk.workbook_xlsx,
  };
  const dist = (title: string, url: string, mediaType: string, format: string) => ({
    "@type": "dcat:Distribution", title, downloadURL: `${SITE_URL}${url}`, mediaType, format,
    ...(bulkByPath[url] ? { byteSize: bulkByPath[url].bytes, "futuros:rowCount": bulkByPath[url].rows } : {}),
  });
  const orgPublisher = { "@type": "org:Organization", name: "Futuros" };
  const dcat = {
    "@context": "https://project-open-data.cio.gov/v1.1/schema/catalog.jsonld",
    "@type": "dcat:Catalog",
    conformsTo: "https://project-open-data.cio.gov/v1.1/schema",
    describedBy: "https://project-open-data.cio.gov/v1.1/schema/catalog.json",
    dataset: [
      {
        "@type": "dcat:Dataset",
        identifier: `${SITE_URL}/api/v1/observations.csv`,
        title: "Futuros — observaciones (25 países LAC × 10 dimensiones)",
        description:
          "Serie temporal de indicadores socioeconómicos comparables para los 25 países de América Latina y el Caribe " +
          "en 10 dimensiones, con código ODS oficial, UN M49, fuente primaria y cita por valor. Nada imputado.",
        keyword: ["Latin America", "Caribbean", "SDG", "ODS", "AI readiness", "development", "open data", "SDMX", "M49"],
        modified: generatedAt,
        publisher: orgPublisher,
        contactPoint: { "@type": "vcard:Contact", fn: "Futuros", hasEmail: "mailto:hola@futuros.xyz" },
        accessLevel: "public",
        license: "https://creativecommons.org/licenses/by/4.0/",
        spatial: "Latin America and the Caribbean",
        theme: ["development", "technology", "governance"],
        distribution: [
          dist("Bulk CSV (one row per indicator-year)", "/api/v1/observations.csv", "text/csv", "CSV"),
          dist("SDMX-CSV (ISO 17369, REF_AREA = M49)", "/api/v1/observations.sdmx.csv", "text/csv", "SDMX-CSV"),
          dist("Excel workbook", "/api/v1/futuros-data.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "XLSX"),
          dist("Per-cell JSON (template)", "/api/v1/observations/{parameter}__{ISO3}.json", "application/json", "JSON"),
          dist("API manifest", "/api/v1/index.json", "application/json", "JSON"),
        ],
      },
      {
        "@type": "dcat:Dataset",
        identifier: `${SITE_URL}/api/v1/citations.csv`,
        title: "Futuros — registro de citas",
        description: "Registro completo de fuentes: nombre, título, deep-link al registro de origen, año y fecha de recuperación.",
        keyword: ["citations", "provenance", "sources", "open data"],
        modified: generatedAt,
        publisher: orgPublisher,
        accessLevel: "public",
        license: "https://creativecommons.org/licenses/by/4.0/",
        distribution: [
          dist("Citations CSV", "/api/v1/citations.csv", "text/csv", "CSV"),
          dist("Citations JSON", "/api/v1/citations.json", "application/json", "JSON"),
        ],
      },
      {
        "@type": "dcat:Dataset",
        identifier: `${SITE_URL}/api/v1/sdg-crosswalk.json`,
        title: "Futuros — crosswalk ODS (pilar e indicador → código ODS oficial)",
        description: "Mapeo verificado de las 10 dimensiones y los indicadores comparables a los códigos del marco mundial de indicadores ODS (UNSD).",
        keyword: ["SDG", "ODS", "crosswalk", "UNSD", "indicator framework"],
        modified: generatedAt,
        publisher: orgPublisher,
        accessLevel: "public",
        license: "https://creativecommons.org/licenses/by/4.0/",
        distribution: [dist("SDG crosswalk JSON", "/api/v1/sdg-crosswalk.json", "application/json", "JSON")],
      },
      {
        "@type": "dcat:Dataset",
        identifier: `${SITE_URL}/api/v1/freshness.json`,
        title: "Futuros — ledger de frescura de fuentes",
        description:
          "Dos granularidades: `indicators` rastrea por indicador el subconjunto Banco Mundial/WGI, " +
          "y `sources` cubre todo el corpus por fuente (cadencia observada o declarada por calendario oficial, " +
          "última corrida, próxima actualización prevista, vencimiento).",
        keyword: ["freshness", "data quality", "metadata"],
        modified: generatedAt,
        publisher: orgPublisher,
        accessLevel: "public",
        license: "https://creativecommons.org/licenses/by/4.0/",
        distribution: [dist("Freshness ledger JSON", "/api/v1/freshness.json", "application/json", "JSON")],
      },
    ],
  };
  writeFileSync(DATA_JSON, JSON.stringify(dcat, null, 2));

  // ── contributed data (license-gated) ───────────────────────────────────────
  const contribSeed = existsSync(join(DATA, "contributions.json")) ? readJson(join(DATA, "contributions.json")) : [];
  const contributionsArtifact = buildContributionsArtifact(contribSeed, generatedAt);
  writeFileSync(join(OUT, "contributions.json"), JSON.stringify(contributionsArtifact, null, 2));

  // ── JSON Schema (draft 2020-12) + OpenAPI 3.1 ───────────────────────────────
  const SCHEMA_DIALECT = "https://json-schema.org/draft/2020-12/schema";
  const schemasDir = join(OUT, "schemas");
  mkdirSync(schemasDir, { recursive: true });

  const seriesPointSchema = {
    type: "object",
    properties: { year: { type: "integer" }, value: { type: "number" } },
    required: ["year", "value"],
  };
  const indicatorSchema = {
    type: "object",
    properties: {
      indicator_id: { type: "string" },
      label_es: { type: "string" },
      label_en: {
        type: ["string", "null"],
        description: "English label from the metrics registry; null where the registry has no entry yet.",
      },
      label_pt: {
        type: ["string", "null"],
        description: "Portuguese label from the metrics registry; null where the registry has no entry yet.",
      },
      unit: { type: ["string", "null"] },
      latest: {
        type: "object",
        properties: { year: { type: ["integer", "null"] }, value: { type: ["number", "null"] } },
      },
      delta_pct: { type: ["number", "null"] },
      delta_basis: { type: "string" },
      good_direction: { type: ["string", "null"] },
      coverage: { type: ["string", "null"] },
      benchmark: { type: ["object", "null"] },
      sdg: {
        type: ["object", "null"],
        properties: {
          code: { type: "string" },
          level: { type: "string", enum: ["indicator", "target", "goal"] },
          indicator_name: { type: "string" },
          goal: { type: "integer" },
        },
      },
      source: {
        type: "object",
        properties: {
          name: { type: ["string", "null"] },
          url: { type: ["string", "null"] },
          citation_id: { type: ["string", "null"] },
        },
      },
      series: { type: "array", items: seriesPointSchema },
    },
    required: ["indicator_id", "label_es"],
  };
  const parameterSchema = {
    type: "object",
    description: "One row of /api/v1/parameters.json — a strategic dimension.",
    properties: {
      slug: { type: "string" },
      name_es: { type: "string" },
      name_en: { type: "string" },
      name_pt: { type: ["string", "null"] },
      display_order: { type: "integer" },
      sdg_primary: { type: "array", items: { type: "integer" } },
      sdg_secondary: { type: "array", items: { type: "integer" } },
    },
    required: ["slug", "name_es", "display_order"],
  };
  const geographySchema = {
    type: "object",
    description: "One row of /api/v1/geographies.json — a covered country or the LAC region.",
    properties: {
      iso3: { type: "string", description: "ISO 3166-1 alpha-3 (or 'LATAM' for the regional aggregate)." },
      m49: { type: ["string", "null"], description: "UN M49 numeric, zero-padded." },
      slug: { type: "string" },
      name_es: { type: "string" },
      name_en: { type: ["string", "null"] },
      name_pt: { type: ["string", "null"] },
      level: { type: "string", enum: ["country", "region"] },
      sub_region: { type: ["string", "null"] },
      population_2024: { type: ["number", "null"] },
    },
    required: ["iso3", "slug", "name_es", "level"],
  };
  const citationSchema = {
    type: "object",
    description: "One row of /api/v1/citations.json — a primary-source record.",
    properties: {
      id: { type: "string" },
      source: { type: "string" },
      title: { type: "string" },
      url: { type: "string", format: "uri" },
      year: { type: ["integer", "null"] },
      retrieved_at: { type: ["string", "null"], format: "date-time" },
    },
    required: ["id", "source", "title", "url"],
  };
  const observationCellSchema = {
    type: "object",
    description: "Response of /api/v1/observations/{parameter}__{ISO3}.json — one parameter×geography cell.",
    properties: {
      api_version: { type: "string" },
      generated_at: { type: "string", format: "date-time" },
      parameter: {
        type: "object",
        properties: {
          slug: { type: "string" },
          label_es: { type: ["string", "null"] },
          label_en: { type: ["string", "null"] },
          label_pt: { type: ["string", "null"] },
        },
        required: ["slug"],
      },
      geography: {
        type: "object",
        properties: {
          iso3: { type: "string" },
          m49: { type: ["string", "null"] },
          name_es: { type: ["string", "null"] },
          name_en: { type: ["string", "null"] },
          name_pt: { type: ["string", "null"] },
          level: { type: ["string", "null"] },
        },
        required: ["iso3"],
      },
      confidence: { type: ["string", "null"] },
      last_refreshed: { type: ["string", "null"] },
      indicators: { type: "array", items: indicatorSchema },
    },
    required: ["api_version", "generated_at", "parameter", "geography", "indicators"],
  };
  const manifestSchema = {
    type: "object",
    description: "Response of /api/v1/index.json — the API manifest.",
    properties: {
      name: { type: "string" },
      api_version: { type: "string" },
      generated_at: { type: "string", format: "date-time" },
      docs: { type: "string" },
      license: { type: "string" },
      license_url: { type: "string" },
      delta_basis: { type: "string" },
      stability: { type: "string" },
      languages: { type: "array", items: { type: "string" }, description: "Label languages shipped by v1 (es, en, pt)." },
      label_fields: { type: "object", description: "Which localized label fields each collection carries." },
      standards: { type: "object" },
      counts: { type: "object" },
      bulk: { type: "object" },
      endpoints: { type: "object" },
    },
    required: ["api_version", "generated_at", "counts", "endpoints"],
  };

  const writeSchema = (name: string, body: Record<string, unknown>) =>
    writeFileSync(
      join(schemasDir, `${name}.schema.json`),
      JSON.stringify({ $schema: SCHEMA_DIALECT, $id: `${SITE_URL}/api/v1/schemas/${name}.schema.json`, ...body }, null, 2),
    );
  writeSchema("manifest", manifestSchema);
  writeSchema("parameter", parameterSchema);
  writeSchema("geography", geographySchema);
  writeSchema("observation-cell", observationCellSchema);
  writeSchema("citation", citationSchema);

  // OpenAPI 3.1 describing the static read endpoints.
  const jsonGet = (summary: string, schemaRef: string) => ({
    get: {
      summary,
      responses: {
        "200": {
          description: "OK",
          content: { "application/json": { schema: { $ref: schemaRef } } },
        },
      },
    },
  });
  const csvGet = (summary: string) => ({
    get: {
      summary,
      responses: {
        "200": { description: "OK", content: { "text/csv": { schema: { type: "string" } } } },
      },
    },
  });
  const openapi = {
    openapi: "3.1.0",
    info: {
      title: "Futuros — API de datos abiertos (v1)",
      version: "1.0.0",
      description:
        "API de lectura estática (JSON/CSV/SDMX-CSV/XLSX) horneada desde public/data. Contrato aditivo: los cambios rompientes van a /api/v2/. " +
        "Etiquetas en español, inglés y portugués: name_es/name_en/name_pt (parámetros y geografías) y label_es/label_en/label_pt (observaciones).",
      license: { name: "CC BY 4.0", url: "https://creativecommons.org/licenses/by/4.0/" },
      contact: { name: "Futuros", url: SITE_URL, email: "hola@futuros.xyz" },
    },
    servers: [{ url: `${SITE_URL}/api/v1`, description: "Producción" }],
    paths: {
      "/index.json": jsonGet("Manifest: datasets, counts, endpoints, standards.", "./schemas/manifest.schema.json"),
      "/parameters.json": {
        get: {
          summary: "Las 10 dimensiones estratégicas (con ODS primario/secundario).",
          responses: {
            "200": {
              description: "OK",
              content: { "application/json": { schema: { type: "array", items: { $ref: "./schemas/parameter.schema.json" } } } },
            },
          },
        },
      },
      "/geographies.json": {
        get: {
          summary: "25 países LAC + la región (ISO3 + UN M49).",
          responses: {
            "200": {
              description: "OK",
              content: { "application/json": { schema: { type: "array", items: { $ref: "./schemas/geography.schema.json" } } } },
            },
          },
        },
      },
      "/observations/{parameter}__{ISO3}.json": jsonGet(
        "Una celda parámetro×geografía: indicadores + series + citas + ODS.",
        "./schemas/observation-cell.schema.json",
      ),
      "/observations/{parameter}__{ISO3}.csv": csvGet("Misma celda, plana (una fila por observación año)."),
      "/observations.csv": csvGet("Bulk CSV: todas las celdas concatenadas (una fila por indicador-año)."),
      "/observations.sdmx.csv": csvGet("Bulk SDMX-CSV (ISO 17369), REF_AREA = UN M49."),
      "/citations.json": {
        get: {
          summary: "Registro completo de citas (fuente primaria por valor).",
          responses: {
            "200": {
              description: "OK",
              content: { "application/json": { schema: { type: "array", items: { $ref: "./schemas/citation.schema.json" } } } },
            },
          },
        },
      },
      "/freshness.json": jsonGet("Ledger de frescura: `indicators` (subconjunto Banco Mundial) + `sources` (todo el corpus, por fuente).", "#/components/schemas/FreshnessLedger"),
      "/signals/{parameter}__{ISO3}.json": jsonGet("Señales multi-fuente por celda ([] cuando la celda no tiene señales).", "#/components/schemas/Signals"),
      "/contributions.json": jsonGet("Datos contribuidos (con licencia).", "#/components/schemas/Contributions"),
      "/governance/resilience.json": jsonGet("Índice de Resiliencia Democrática: subíndices + compuesto, citado por país.", "#/components/schemas/GovernanceResilience"),
      "/governance/regulation-index.json": jsonGet("Observatorio Regulatorio: instrumentos por país y pilar.", "#/components/schemas/GovernanceRegulationIndex"),
      "/governance/scores.json": jsonGet("Índice compuesto goalpost por geografía (series 2010–2024).", "#/components/schemas/GovernanceScores"),
      "/futuros-data.xlsx": {
        get: {
          summary: "Workbook Excel (README/parameters/geographies/observations/citations).",
          responses: {
            "200": {
              description: "OK",
              content: { "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": { schema: { type: "string", format: "binary" } } },
            },
          },
        },
      },
    },
    components: {
      schemas: {
        Manifest: manifestSchema,
        Parameter: parameterSchema,
        Geography: geographySchema,
        ObservationCell: observationCellSchema,
        Citation: citationSchema,
        FreshnessLedger: { type: "object", description: "Passthrough de public/data/refresh-meta.json: `indicators` por código Banco Mundial + `sources` por fuente para todo el corpus." },
        Signals: { type: "array", description: "Passthrough de una celda de señales multi-fuente; [] cuando la celda no tiene señales." },
        Contributions: { type: "object", description: "Artefacto de datos contribuidos con licencia." },
        GovernanceResilience: { type: "object", description: "Passthrough de public/data/democracy/resilience.json (Índice de Resiliencia Democrática)." },
        GovernanceRegulationIndex: { type: "object", description: "Passthrough de public/data/regulation/_index.json (Observatorio Regulatorio)." },
        GovernanceScores: { type: "object", description: "Passthrough de public/data/scores.json (índice compuesto goalpost)." },
      },
    },
  };
  writeFileSync(join(OUT, "openapi.json"), JSON.stringify(openapi, null, 2));

  // ── manifest ──────────────────────────────────────────────────────────────
  const manifest = {
    name: "Futuros — API de datos abiertos",
    api_version: API_VERSION,
    generated_at: generatedAt,
    docs: "/datos-abiertos",
    license: LICENSE_NOTE,
    license_url: "https://creativecommons.org/licenses/by/4.0/",
    delta_basis: DELTA_BASIS,
    stability: "Shapes are additive-only within v1; breaking changes go to /api/v2/.",
    // Machine-readable replacement for the old prose "language_coverage" note:
    // ES/EN/PT labels ship on every parameter, geography and observation.
    languages: ["es", "en", "pt"],
    label_fields: {
      parameters: ["name_es", "name_en", "name_pt"],
      geographies: ["name_es", "name_en", "name_pt"],
      observations: ["label_es", "label_en", "label_pt"],
    },
    standards: {
      ref_area: "UN M49 numeric (REF_AREA) + ISO 3166-1 alpha-3",
      sdg: "UN SDG global indicator framework (A/RES/71/313); see /api/v1/sdg-crosswalk.json",
      sdmx: "SDMX-CSV (ISO 17369) at /api/v1/observations.sdmx.csv",
      catalog: "DCAT (project-open-data v1.1) at /data.json",
    },
    counts: {
      parameters: paramsOut.length,
      geographies: geosOut.length,
      cells: cellsWritten,
      observations: observationCount,
      sdg_tagged_indicator_instances: sdgTagged,
      citations: citations.length,
      signal_files: signalFiles,
      governance_datasets: governanceFiles,
      contributions: contributionsArtifact.count,
    },
    bulk,
    endpoints: {
      openapi: "/api/v1/openapi.json",
      schemas: "/api/v1/schemas/",
      parameters: "/api/v1/parameters.json",
      geographies: "/api/v1/geographies.json",
      observations_cell_json: "/api/v1/observations/{parameter}__{ISO3}.json",
      observations_cell_csv: "/api/v1/observations/{parameter}__{ISO3}.csv",
      observations_bulk_csv: "/api/v1/observations.csv",
      observations_sdmx_csv: "/api/v1/observations.sdmx.csv",
      sdg_crosswalk: "/api/v1/sdg-crosswalk.json",
      workbook_xlsx: "/api/v1/futuros-data.xlsx",
      citations_json: "/api/v1/citations.json",
      citations_csv: "/api/v1/citations.csv",
      contributions_json: "/api/v1/contributions.json",
      freshness: "/api/v1/freshness.json",
      catalog_dcat: "/data.json",
      ...(signalFiles ? { signals_cell_json: "/api/v1/signals/{parameter}__{ISO3}.json" } : {}),
      ...governanceEndpoints,
    },
  };
  writeFileSync(join(OUT, "index.json"), JSON.stringify(manifest, null, 2));

  // ── atomic promote: swap tmp over the live paths last ───────────────────────
  rmSync(OUT_FINAL, { recursive: true, force: true });
  renameSync(OUT, OUT_FINAL);
  renameSync(DATA_JSON, DATA_JSON_FINAL);

  const l10nPct = indicatorInstances ? ((100 * localizedInstances) / indicatorInstances).toFixed(1) : "0.0";
  console.log(
    `[bake-api] v1 written: ${cellsWritten} cells, ${observationCount} observation rows, ` +
    `${sdgTagged} SDG-tagged instances, ${citations.length} citations, ${signalFiles} signal files → public/api/v1/ ` +
    `(+ DCAT catalog at public/data.json)`,
  );
  console.log(
    `[bake-api] label i18n: ${localizedInstances}/${indicatorInstances} indicator instances carry label_en+label_pt (${l10nPct}%)` +
    (unlocalizedIds.size
      ? ` — ${unlocalizedIds.size} indicator id(s) missing from public/data/metrics/registry.json: ` +
        `${[...unlocalizedIds].slice(0, 8).join(", ")}${unlocalizedIds.size > 8 ? ", …" : ""}`
      : ""),
  );
}

// Import-safe for tests (latamSignalFills / GOVERNANCE_FAMILY): only bake when
// executed directly (`bun run scripts/bake-api.ts`), the same idiom as the
// other bake scripts.
if (import.meta.main) {
  // Vercel preview builders routinely OOM (exit 137) rebaking the full v1 tree
  // (tmp clone + bulkRows + XLSX peak). The committed public/api/v1 is already
  // in the deploy artifact for non-data PRs; check-api still gates the tree.
  // Production always rebakes. Override with FORCE_BAKE_API=1.
  if (
    process.env.VERCEL_ENV === "preview" &&
    process.env.FORCE_BAKE_API !== "1" &&
    existsSync(join(OUT_FINAL, "index.json"))
  ) {
    console.log(
      "[bake-api] Vercel preview: public/api/v1 already present — skipping rebake (OOM 137 mitigation). Set FORCE_BAKE_API=1 to override.",
    );
  } else {
    await main();
  }
}
