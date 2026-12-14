/**
 * Complejidad económica y estructura del comercio — OEC Tesseract API.
 *
 * Two facts Futuros has no other route to.
 *
 * 1. **The Economic Complexity Index (ECI).** THE structural-transformation
 *    metric — how diversified and how rarely-produced a country's export basket
 *    is — and nothing in the corpus approximates it (the closest wired series,
 *    WITS' `wits_market_concentration_hhi`, is a *product* HH index, and
 *    `wits_export_market_penetration` counts markets reached; neither is ECI).
 *    The OEC also publishes three non-trade complexity indices built the same
 *    way on other capability footprints — research publications, patents and
 *    open-source software — which are the only "capability" measures in the
 *    corpus that are not counts (OpenAlex, GitHub Innovation Graph) but
 *    structure.
 *
 * 2. **Who a country trades with.** The corpus already knows *how much* a
 *    country exports and imports (`wto_merchandise_exports` /
 *    `wto_merchandise_imports`, wired via DBnomics) — so those totals are
 *    deliberately NOT re-ingested here (see "Deliberate omissions"). What it has
 *    nowhere is the *destination structure*: partner concentration, dependence
 *    on China and on the United States, and the intra-regional share — the
 *    numbers behind every "diversify away from a single buyer" argument in LATAM
 *    policy. Those are computed here from the bilateral BACI cube.
 *
 * Transport (keyless, no account, verified live 2026-08-18):
 *   - ECI cubes live on api-v2.oec.world, the trade cube on api.oec.world. They
 *     are two deployments of the same Tesseract engine and the ECI cubes are NOT
 *     served by the v1 host — that is why this file uses two base URLs.
 *   - `…/tesseract/data.jsonrecords?cube=<c>&drilldowns=<dims>&measures=<m>`
 *     returns `{annotations, page:{total}, columns, data:[…]}` with one flat
 *     object per row. `page.limit` comes back 0, i.e. unpaginated: a single
 *     request returns the whole cube slice (BRA's full bilateral history is
 *     986 KB in 0.4 s), so nothing here pages.
 *   - Dimensions double as cut parameters: `&Exporter+Country=sabra,nacri`
 *     filters server-side and accepts a comma list. The whole trade side is
 *     therefore 10 requests (25 geos in groups of 5, exports and imports), not
 *     25×30 — and never a product-level drilldown, which would be millions of
 *     rows for the same aggregate.
 *
 * Shape gotchas, all found the hard way:
 *   - **`complexity_eci_multidimensional` has no measure called `ECI`.** Its
 *     measures are `ECI Research` and `ECI Technology`. Asking for
 *     `measures=ECI` does not error: it returns HTTP 200 with the drilldown
 *     columns and NO measure column at all (`["Country ID","Country","Year"]`),
 *     i.e. 3,913 rows of nothing. Any measure name typo fails exactly this
 *     silently, so every reader below checks the field is a finite number.
 *   - Country ids are continent-prefix + lowercase ISO3 (`sabra`, `nacri`,
 *     `natto`), always 5 chars; the last three are the ISO3. All 226 exporters
 *     and 230 importers in the cube follow it, so the mapping is exact — but the
 *     prefix is a *continent*, not a constant, hence the explicit table below.
 *   - `Trade Value` is current US$, from CEPII BACI (mirror-reconciled), goods
 *     only. Summing the bilateral rows reproduces the aggregate exactly
 *     (BRA 2023 = 358,866,405,646 both ways), which is what makes the derived
 *     shares safe.
 *   - Coverage is per-cube AND per-measure, not per-source. Measured on the
 *     published rows, counting only countries with ≥2 observations:
 *       ECI (HS92 hs4)   20/25, 1995-2024 — no BLZ GUY HTI SUR TTO
 *       ECI Research     21/25, 1999-2024 — no BLZ GUY SLV SUR
 *       ECI Technology   18/25, 1999-2021 — no BLZ GUY HND HTI NIC PRY SUR
 *       ECI Software     23/25, 2020-2025 — no SUR; GUY has one year only
 *       bilateral trade  25/25, 1995-2024
 *     So the two measures of `complexity_eci_multidimensional` do NOT share a
 *     panel: reading one and assuming the other is a bug waiting to happen.
 *   - `ECI Technology` stops at 2021 for every one of our geos — patent-office
 *     publication lag, not a truncation on our side. `complexity_eci_software`'s
 *     table label says "(2000 - 2025)" but no LATAM row exists before 2020.
 *   - Nothing here is a projection: BACI is a reconstruction of *reported*
 *     trade, and each ECI is computed on an observed year. The last actual year
 *     is therefore simply the last year each cube publishes.
 *
 * Deliberate omissions (a duplicate is worse than a gap):
 *   - Total merchandise exports / imports and the trade balance — already in the
 *     corpus as `wto_merchandise_exports` / `wto_merchandise_imports`.
 *   - `legacy_complexity_eci_a` (SITC, 1964-2017, 21/25). Deeper history but the
 *     same concept as `oec_eci` on a different classification; shipping both
 *     would put two "economic complexity" numbers on the same tile with
 *     different values. Kept out; noted here so a later wave can swap it in if
 *     pre-1995 history is wanted.
 *   - `complexity_eci_a_hs22_hs4` (2022-2024) — same concept, 3 years, 19 geos.
 *   - Product-level concentration (an HHI over HS4 lines) — that is
 *     `wits_market_concentration_hhi`, already wired from Data360.
 *
 * Citations: every indicator deep-links to the API query that returns the exact
 * rows the value came from, cut to that one country (e.g.
 * `…complexity_eci_a_hs92_hs4…&Country=sabra` → 2,857 bytes, 30 records, the
 * published series). Verified 200 and country-distinct. The oec.world profile
 * page also resolves per country, but it renders a JS shell whose ECI is not
 * in the bytes, so the API record is the honest target.
 *
 * Licence: OEC Terms & Conditions grant a limited licence to access and use the
 * site with attribution to the Observatory of Economic Complexity; there is no
 * explicit redistribution grant, and the underlying trade data is CEPII BACI.
 * Recorded as `cite-only`: Futuros publishes derived aggregates
 * (indices and shares) with attribution, never a copy of the bilateral matrix.
 */
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchJson, mapLimit, toSeries,
} from "../../lib";

const ECI_HOST = "https://api-v2.oec.world/tesseract/data.jsonrecords";
const TRADE_HOST = "https://api.oec.world/tesseract/data.jsonrecords";
const TRADE_CUBE = "trade_i_baci_a_92";

/**
 * ISO3 → OEC country id. The id is `<continent><iso3>` lowercased; the continent
 * prefix is why this cannot be computed. Read off the cube's own member list
 * (drilldown on Exporter Country, 226 members) on 2026-08-18 — all 25 present.
 */
const OEC_ID: Record<string, string> = {
  ARG: "saarg", BLZ: "nablz", BOL: "sabol", BRA: "sabra", CHL: "sachl",
  COL: "sacol", CRI: "nacri", CUB: "nacub", DOM: "nadom", ECU: "saecu",
  GTM: "nagtm", GUY: "saguy", HND: "nahnd", HTI: "nahti", JAM: "najam",
  MEX: "namex", NIC: "nanic", PAN: "napan", PER: "saper", PRY: "sapry",
  SLV: "naslv", SUR: "sasur", TTO: "natto", URY: "saury", VEN: "saven",
};

/** The two partners every LATAM trade-dependence argument is about. */
const CHINA_ID = "aschn";
const USA_ID = "nausa";
/** The other 24 Futuros geos, for the intra-regional share. */
const FUTUROS_IDS = new Set(Object.values(OEC_ID));

interface Row { [k: string]: string | number | null | undefined }

async function fetchRows(url: string): Promise<Row[]> {
  const payload = await fetchJson<{ data?: Row[] }>(url, { timeoutMs: 120_000 });
  if (!payload?.data?.length) {
    console.warn(`  [oec] no rows from ${url.slice(0, 120)}`);
    return [];
  }
  return payload.data;
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function iso3Of(oecId: unknown): string | null {
  const id = typeof oecId === "string" ? oecId.slice(-3).toUpperCase() : "";
  return (ISO3_COUNTRIES as readonly string[]).includes(id) ? id : null;
}

function round(series: SeriesPoint[], dp: number): SeriesPoint[] {
  const f = 10 ** dp;
  return series.map((p) => ({ year: p.year, value: Math.round(p.value * f) / f }));
}

/** Emit only what ingest will keep: ≥2 points per country, ≥8 countries. */
function emit(
  out: IndicatorData[],
  spec: IndicatorSpec,
  byCountry: Map<string, SeriesPoint[]>,
): void {
  for (const [iso3, s] of [...byCountry]) if (s.length < 2) byCountry.delete(iso3);
  if (byCountry.size < 8) {
    console.warn(`  [oec] ${spec.id}: only ${byCountry.size} geos — below the floor, dropped`);
    return;
  }
  out.push({ spec, byCountry });
}

// ─── ECI cubes ──────────────────────────────────────────────────────────────

interface EciPick {
  cube: string;
  /** Tesseract measure name, verbatim — a wrong one returns 200 with no column. */
  measure: string;
  id: string;
  label_es: string;
  label_en: string;
  citation_prefix: string;
  pillars: string[];
}

const ECI_PICKS: EciPick[] = [
  {
    cube: "complexity_eci_a_hs92_hs4", measure: "ECI",
    id: "oec_eci",
    label_es: "Índice de Complejidad Económica (ECI)",
    label_en: "Economic Complexity Index (ECI)",
    citation_prefix: "oec-eci",
    pillars: ["trabajo-economia", "innovacion-soberania-tecnologica"],
  },
  {
    cube: "complexity_eci_multidimensional", measure: "ECI Research",
    id: "oec_eci_research",
    label_es: "Índice de Complejidad en Investigación (ECI Research)",
    label_en: "Research Economic Complexity Index (ECI Research)",
    citation_prefix: "oec-eciresearch",
    pillars: ["innovacion-soberania-tecnologica", "educacion"],
  },
  {
    cube: "complexity_eci_multidimensional", measure: "ECI Technology",
    id: "oec_eci_technology",
    label_es: "Índice de Complejidad Tecnológica (ECI Technology)",
    label_en: "Technology Economic Complexity Index (ECI Technology)",
    citation_prefix: "oec-ecitech",
    pillars: ["innovacion-soberania-tecnologica"],
  },
  {
    cube: "complexity_eci_software", measure: "ECI Software",
    id: "oec_eci_software",
    label_es: "Índice de Complejidad en Software (ECI Software)",
    label_en: "Software Economic Complexity Index (ECI Software)",
    citation_prefix: "oec-ecisoftware",
    pillars: ["innovacion-soberania-tecnologica"],
  },
];

function eciUrl(cube: string, measure: string, countryId?: string): string {
  const q = new URLSearchParams({
    cube, drilldowns: "Year,Country", measures: measure,
  });
  if (countryId) q.set("Country", countryId);
  return `${ECI_HOST}?${q.toString()}`;
}

export const adapterOECComplexity: Adapter = {
  name: "OEC — índices de complejidad económica",
  run: async () => {
    const out: IndicatorData[] = [];
    // Two cubes, three of them share `complexity_eci_multidimensional`; one
    // request per (cube, measure) pair is still only four.
    for (const pick of ECI_PICKS) {
      const rows = await fetchRows(eciUrl(pick.cube, pick.measure));
      if (!rows.length) continue;
      if (!(pick.measure in rows[0])) {
        // The silent-failure mode documented in the header.
        console.warn(
          `  [oec] ${pick.id}: cube ${pick.cube} returned no "${pick.measure}" column ` +
          `(got ${Object.keys(rows[0]).join(", ")}) — dropped`,
        );
        continue;
      }
      const points = new Map<string, Array<{ year: number; value: number | null }>>();
      for (const r of rows) {
        const iso3 = iso3Of(r["Country ID"]);
        if (!iso3) continue;
        const year = num(r.Year);
        const value = num(r[pick.measure]);
        if (year == null || value == null) continue;
        (points.get(iso3) ?? points.set(iso3, []).get(iso3)!).push({ year, value });
      }
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso3, pts] of points) byCountry.set(iso3, round(toSeries(pts), 4));
      emit(out, {
        id: pick.id,
        label_es: pick.label_es,
        label_en: pick.label_en,
        unit: "índice (desviaciones estándar)",
        good_direction: "up",
        pillars: pick.pillars,
        source_key: "OEC",
        source_name: "Observatory of Economic Complexity (OEC)",
        citation_prefix: pick.citation_prefix,
        source_url: (iso3) => eciUrl(pick.cube, pick.measure, OEC_ID[iso3] ?? ""),
      }, byCountry);
    }
    return out;
  },
};

// ─── Bilateral trade structure ──────────────────────────────────────────────

type Side = "Exporter" | "Importer";

function bilateralUrl(side: Side, countryIds: string[]): string {
  const q = new URLSearchParams({
    cube: TRADE_CUBE,
    drilldowns: "Year,Exporter Country,Importer Country",
    measures: "Trade Value",
  });
  q.set(`${side} Country`, countryIds.join(","));
  return `${TRADE_HOST}?${q.toString()}`;
}

/** iso3 → year → partnerOecId → US$ traded. */
type Panel = Map<string, Map<number, Map<string, number>>>;

/**
 * One request per group of five geos (five requests a side, ~18 MB, ~5 s). The
 * `side` cut selects OUR country; the opposite column is the partner.
 */
async function loadPanel(side: Side): Promise<Panel> {
  const groups: string[][] = [];
  const ids = ISO3_COUNTRIES.map((c) => OEC_ID[c]);
  for (let i = 0; i < ids.length; i += 5) groups.push(ids.slice(i, i + 5));

  const selfCol = `${side} Country ID`;
  const partnerCol = side === "Exporter" ? "Importer Country ID" : "Exporter Country ID";
  const panel: Panel = new Map();

  await mapLimit(groups, 3, async (group) => {
    const rows = await fetchRows(bilateralUrl(side, group));
    for (const r of rows) {
      const iso3 = iso3Of(r[selfCol]);
      const partner = typeof r[partnerCol] === "string" ? (r[partnerCol] as string) : null;
      const year = num(r.Year);
      const value = num(r["Trade Value"]);
      if (!iso3 || !partner || year == null || value == null || value <= 0) continue;
      const byYear = panel.get(iso3) ?? panel.set(iso3, new Map()).get(iso3)!;
      const byPartner = byYear.get(year) ?? byYear.set(year, new Map()).get(year)!;
      byPartner.set(partner, (byPartner.get(partner) ?? 0) + value);
    }
  });
  return panel;
}

/**
 * A year is only usable if the partner list is real: BACI has thin early years
 * for a few reporters, and a share computed over two partners is noise, not a
 * concentration measure.
 */
const MIN_PARTNERS = 5;

type Derive = (partners: Map<string, number>, total: number) => number;

const shareOf = (id: string): Derive => (p, total) => ((p.get(id) ?? 0) / total) * 100;

const hhi: Derive = (p, total) => {
  let s = 0;
  for (const v of p.values()) s += (v / total) ** 2;
  return s;
};

const topShare: Derive = (p, total) => (Math.max(...p.values()) / total) * 100;

const regionShare: Derive = (p, total) => {
  let s = 0;
  for (const [id, v] of p) if (FUTUROS_IDS.has(id)) s += v;
  return (s / total) * 100;
};

interface TradePick {
  side: Side;
  id: string;
  label_es: string;
  label_en: string;
  unit: string;
  good_direction: "up" | "down" | "neutral";
  pillars: string[];
  citation_prefix: string;
  derive: Derive;
  dp: number;
}

const TRADE_PICKS: TradePick[] = [
  {
    side: "Exporter", id: "oec_export_partner_hhi",
    label_es: "Concentración de destinos de exportación (índice HH)",
    label_en: "Export destination concentration (HH index)",
    unit: "índice 0-1", good_direction: "down", dp: 4,
    pillars: ["trabajo-economia"], citation_prefix: "oec-xhhi", derive: hhi,
  },
  {
    side: "Exporter", id: "oec_export_top_partner_share",
    label_es: "Exportaciones al principal destino",
    label_en: "Exports to the largest destination",
    unit: "% de las exportaciones de bienes", good_direction: "down", dp: 2,
    pillars: ["trabajo-economia"], citation_prefix: "oec-xtop", derive: topShare,
  },
  {
    side: "Exporter", id: "oec_export_share_china",
    label_es: "Exportaciones destinadas a China",
    label_en: "Exports going to China",
    unit: "% de las exportaciones de bienes", good_direction: "neutral", dp: 2,
    pillars: ["trabajo-economia"], citation_prefix: "oec-xchn", derive: shareOf(CHINA_ID),
  },
  {
    side: "Exporter", id: "oec_export_share_usa",
    label_es: "Exportaciones destinadas a Estados Unidos",
    label_en: "Exports going to the United States",
    unit: "% de las exportaciones de bienes", good_direction: "neutral", dp: 2,
    pillars: ["trabajo-economia"], citation_prefix: "oec-xusa", derive: shareOf(USA_ID),
  },
  {
    side: "Exporter", id: "oec_export_share_latam",
    label_es: "Exportaciones destinadas a la región (25 países Futuros)",
    label_en: "Exports going to the region (the 25 Futuros countries)",
    unit: "% de las exportaciones de bienes", good_direction: "up", dp: 2,
    pillars: ["trabajo-economia"], citation_prefix: "oec-xlatam", derive: regionShare,
  },
  {
    side: "Importer", id: "oec_import_share_china",
    label_es: "Importaciones provenientes de China",
    label_en: "Imports coming from China",
    unit: "% de las importaciones de bienes", good_direction: "neutral", dp: 2,
    pillars: ["trabajo-economia"], citation_prefix: "oec-mchn", derive: shareOf(CHINA_ID),
  },
  {
    side: "Importer", id: "oec_import_share_latam",
    label_es: "Importaciones provenientes de la región (25 países Futuros)",
    label_en: "Imports coming from the region (the 25 Futuros countries)",
    unit: "% de las importaciones de bienes", good_direction: "up", dp: 2,
    pillars: ["trabajo-economia"], citation_prefix: "oec-mlatam", derive: regionShare,
  },
];

export const adapterOECTradeStructure: Adapter = {
  name: "OEC / BACI — estructura de socios comerciales",
  run: async () => {
    const out: IndicatorData[] = [];
    const sides = [...new Set(TRADE_PICKS.map((p) => p.side))];
    const panels = new Map<Side, Panel>();
    for (const side of sides) {
      const panel = await loadPanel(side);
      if (!panel.size) {
        console.warn(`  [oec] bilateral ${side} panel empty — indicators on that side dropped`);
      }
      panels.set(side, panel);
    }

    for (const pick of TRADE_PICKS) {
      const panel = panels.get(pick.side);
      if (!panel?.size) continue;
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso3, byYear] of panel) {
        const pts: Array<{ year: number; value: number | null }> = [];
        for (const [year, partners] of byYear) {
          if (partners.size < MIN_PARTNERS) continue;
          let total = 0;
          for (const v of partners.values()) total += v;
          if (total <= 0) continue;
          pts.push({ year, value: pick.derive(partners, total) });
        }
        const series = round(toSeries(pts), pick.dp);
        if (series.length >= 2) byCountry.set(iso3, series);
      }
      emit(out, {
        id: pick.id,
        label_es: pick.label_es,
        label_en: pick.label_en,
        unit: pick.unit,
        good_direction: pick.good_direction,
        pillars: pick.pillars,
        source_key: "OEC",
        source_name: "Observatory of Economic Complexity (OEC) · CEPII BACI",
        citation_prefix: pick.citation_prefix,
        source_url: (iso3) => bilateralUrl(pick.side, [OEC_ID[iso3] ?? ""]),
      }, byCountry);
    }
    return out;
  },
};
