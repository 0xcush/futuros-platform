/**
 * Development-finance operations — the multilateral commitment layer.
 *
 * Futuros had macro aggregates (WEO, WDI, debt ratios) but nothing at the level
 * a DFI or a finance ministry actually works at: how much a multilateral
 * committed to this country, in which year, across how many operations. This
 * module turns four project registers into that country-year series —
 * the World Bank (sovereign lending), IFC (private-sector investment), MIGA
 * (political-risk guarantees) and the Green Climate Fund (climate finance) —
 * so the same question can be asked of the whole multilateral stack.
 *
 * All four are annual FLOW series built from approval events, so all four stop
 * at the last COMPLETE calendar year: a partial current year at the end of a
 * flow series reads as a collapse in approvals once the cell computes its delta.
 *
 * Endpoint (keyless, verified live 2026-08-17 from this environment):
 *   https://search.worldbank.org/api/v3/projects?format=json
 *     &regionname_exact=Latin%20America%20and%20Caribbean&rows=500&os={offset}&fl={fields}
 *   → { total: "5246", projects: { P123456: {…}, … } }
 *
 * Verified shape and gotchas:
 *   - `countrycode_iso3` and `countrycode` are SILENTLY IGNORED (they return the
 *     unfiltered 28,080-project global set). The working filters are the
 *     `_exact` variants — `countrycode_exact=BR`, `regionname_exact=…`. One
 *     region query + client-side filtering is 11 calls instead of 25.
 *   - `countrycode` is an ARRAY, but every one of the 5,246 LAC rows carries
 *     exactly one code, so attributing a project to its country cannot
 *     double-count. (Re-checked each run: multi-country rows are dropped.)
 *   - `status` ∈ Closed | Dropped | Active | Pipeline. Only Closed + Active are
 *     approved operations; Dropped never reached the Board and Pipeline has not
 *     yet, so both are excluded — including 16 rows with a future
 *     `boardapprovaldate`.
 *   - `totalamt` (IBRD/IDA commitment, USD) is 0/absent on ~55% of rows, nearly
 *     all of them dropped or pre-2000. The count series therefore covers more
 *     operations than the commitment series; both labels say which population
 *     they describe rather than silently mixing them.
 *   - Cuba is absent by construction (not a World Bank member) — 24/25 geos.
 *
 * Licence: World Bank Open Data terms of use (CC BY 4.0).
 */
import {
  ISO2_TO_ISO3, ISO3_TO_ISO2, ISO3_COUNTRIES, type Adapter, type IndicatorData,
  type IndicatorSpec, type SeriesPoint, fetchJson, toSeries,
} from "../lib";

const API = "https://search.worldbank.org/api/v3/projects";
const FIELDS = [
  "id", "countrycode", "countryshortname", "boardapprovaldate", "totalamt",
  "curr_total_commitment", "status", "regionname",
].join(",");
const PAGE = 500;
const MAX_PAGES = 30;
const FIRST_YEAR = 2000;

interface WbProject {
  id?: string;
  countrycode?: string | string[];
  boardapprovaldate?: string;
  totalamt?: string | number;
  status?: string;
}

/** The human record surface: the Bank's own project list filtered to one country. */
export function wbProjectsUrl(iso3: string): string {
  const iso2 = ISO3_TO_ISO2[iso3] ?? "";
  return `https://projects.worldbank.org/en/projects-operations/projects-list?countrycode_exact=${iso2}`;
}

async function fetchLacProjects(): Promise<WbProject[]> {
  const out: WbProject[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const url =
      `${API}?format=json&regionname_exact=${encodeURIComponent("Latin America and Caribbean")}` +
      `&rows=${PAGE}&os=${page * PAGE}&fl=${FIELDS}`;
    const json = await fetchJson<{ total?: string; projects?: Record<string, WbProject> }>(url, {
      timeoutMs: 90_000,
    });
    const batch = Object.values(json?.projects ?? {});
    if (!batch.length) break;
    out.push(...batch);
    const total = Number(json?.total ?? 0);
    if (Number.isFinite(total) && total > 0 && out.length >= total) break;
  }
  return out;
}

const SPECS: Array<Omit<IndicatorSpec, "source_url">> = [
  {
    id: "wbproj_approved_commitments_usd_m",
    label_es: "Compromisos aprobados por el Banco Mundial",
    label_en: "World Bank approved commitments",
    unit: "US$ millones",
    good_direction: "neutral",
    pillars: ["trabajo-economia"],
    source_key: "WB_PROJECTS",
    source_name: "Banco Mundial · Proyectos y Operaciones",
    citation_prefix: "wbproj-commitments",
  },
  {
    id: "wbproj_approved_operations",
    label_es: "Operaciones aprobadas por el Banco Mundial",
    label_en: "World Bank approved operations",
    unit: "operaciones/año",
    good_direction: "neutral",
    pillars: ["trabajo-economia"],
    source_key: "WB_PROJECTS",
    source_name: "Banco Mundial · Proyectos y Operaciones",
    citation_prefix: "wbproj-operations",
  },
];

export const adapterWorldBankProjects: Adapter = {
  name: "World Bank Projects & Operations",
  run: async () => {
    const projects = await fetchLacProjects();
    if (!projects.length) return [];

    // Annual FLOW series: the running calendar year is always incomplete, and a
    // partial year at the end of the series reads as a collapse in approvals
    // (the cell's delta_pct compares the last point to the prior three). Stop at
    // the last complete calendar year instead of shipping that artifact.
    const lastCompleteYear = new Date().getUTCFullYear() - 1;
    const commitments = new Map<string, Map<number, number>>();
    const counts = new Map<string, Map<number, number>>();

    for (const p of projects) {
      if (p.status !== "Closed" && p.status !== "Active") continue;
      const codes = Array.isArray(p.countrycode) ? p.countrycode : p.countrycode ? [p.countrycode] : [];
      if (codes.length !== 1) continue;
      const iso3 = ISO2_TO_ISO3[codes[0]];
      if (!iso3 || !(ISO3_COUNTRIES as readonly string[]).includes(iso3)) continue;
      if (!p.boardapprovaldate) continue;
      const year = new Date(p.boardapprovaldate).getUTCFullYear();
      if (!Number.isFinite(year) || year < FIRST_YEAR || year > lastCompleteYear) continue;

      const c = counts.get(iso3) ?? new Map<number, number>();
      c.set(year, (c.get(year) ?? 0) + 1);
      counts.set(iso3, c);

      const amount = Number(p.totalamt ?? 0);
      if (Number.isFinite(amount) && amount > 0) {
        const a = commitments.get(iso3) ?? new Map<number, number>();
        a.set(year, (a.get(year) ?? 0) + amount / 1_000_000);
        commitments.set(iso3, a);
      }
    }

    const build = (src: Map<string, Map<number, number>>): Map<string, SeriesPoint[]> => {
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso3, byYear] of src) {
        const series = toSeries([...byYear].map(([year, value]) => ({ year, value })));
        if (series.length >= 2) byCountry.set(iso3, series);
      }
      return byCountry;
    };

    const out: IndicatorData[] = [];
    for (const [spec, byCountry] of [
      [SPECS[0], build(commitments)],
      [SPECS[1], build(counts)],
    ] as const) {
      if (byCountry.size < 8) {
        console.warn(`  [wb-projects] ${spec.id}: only ${byCountry.size} countries — skipped`);
        continue;
      }
      out.push({ spec: { ...spec, source_url: wbProjectsUrl }, byCountry });
    }
    return out;
  },
};

// ─── Green Climate Fund — approved climate finance ───────────────────────────
//
// Endpoint (keyless, verified live 2026-08-17): https://api.gcfund.org/v1/projects
// The whole global portfolio — 372 projects — arrives in one 385 KB call; there
// is no pagination. Two things make this cleaner than most project registers:
//   - the response is ALWAYS gzip-encoded regardless of Accept-Encoding, which
//     `fetch` handles but a naive byte reader does not;
//   - multi-country regional programmes carry a per-country `Financing` array,
//     so a country's share is published rather than having to be apportioned —
//     no split heuristic, no double counting.
// `api.greenclimate.fund` does not resolve; `api.gcfund.org` is the live host.

interface GcfFinancing { GCF?: number | string | null }
interface GcfCountry { ISO3?: string; Financing?: GcfFinancing[] }
interface GcfProject { ApprovalDate?: string; Countries?: GcfCountry[] }

export const adapterGreenClimateFund: Adapter = {
  name: "Green Climate Fund approvals",
  run: async () => {
    const projects = await fetchJson<GcfProject[]>("https://api.gcfund.org/v1/projects", {
      timeoutMs: 90_000,
    });
    if (!Array.isArray(projects) || !projects.length) return [];

    const lastCompleteYear = new Date().getUTCFullYear() - 1;
    const funding = new Map<string, Map<number, number>>();
    const counts = new Map<string, Map<number, number>>();
    for (const p of projects) {
      if (!p.ApprovalDate) continue;
      const year = new Date(p.ApprovalDate).getUTCFullYear();
      if (!Number.isFinite(year) || year > lastCompleteYear) continue;
      for (const c of p.Countries ?? []) {
        const iso3 = String(c.ISO3 ?? "");
        if (!(ISO3_COUNTRIES as readonly string[]).includes(iso3)) continue;
        const gcf = (c.Financing ?? []).reduce((acc, f) => acc + (Number(f.GCF) || 0), 0);
        const n = counts.get(iso3) ?? new Map<number, number>();
        n.set(year, (n.get(year) ?? 0) + 1);
        counts.set(iso3, n);
        if (gcf > 0) {
          const m = funding.get(iso3) ?? new Map<number, number>();
          m.set(year, (m.get(year) ?? 0) + gcf / 1_000_000);
          funding.set(iso3, m);
        }
      }
    }

    const out: IndicatorData[] = [];
    const build = (
      src: Map<string, Map<number, number>>,
      spec: Omit<IndicatorSpec, "source_url">,
    ) => {
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso3, byYear] of src) {
        const series = toSeries([...byYear].map(([year, value]) => ({ year, value })));
        if (series.length >= 2) byCountry.set(iso3, series);
      }
      if (byCountry.size < 8) {
        console.warn(`  [gcf] ${spec.id}: only ${byCountry.size} countries — skipped`);
        return;
      }
      out.push({
        spec: { ...spec, source_url: () => "https://www.greenclimate.fund/countries" },
        byCountry,
      });
    };

    build(funding, {
      id: "gcf_approved_funding_usd_m",
      label_es: "Financiamiento climático aprobado por el Fondo Verde del Clima",
      label_en: "Green Climate Fund approved financing",
      unit: "US$ millones", good_direction: "up",
      pillars: ["medio-ambiente-clima", "trabajo-economia"],
      source_key: "GCF", source_name: "Fondo Verde del Clima (GCF)",
      citation_prefix: "gcf-funding",
    });
    build(counts, {
      id: "gcf_approved_projects",
      label_es: "Proyectos aprobados por el Fondo Verde del Clima",
      label_en: "Green Climate Fund approved projects",
      unit: "proyectos/año", good_direction: "up",
      pillars: ["medio-ambiente-clima"],
      source_key: "GCF", source_name: "Fondo Verde del Clima (GCF)",
      citation_prefix: "gcf-projects",
    });
    return out;
  },
};

// ─── IFC and MIGA — the World Bank Group's private-sector arms ───────────────
//
// Both come from the same Finances One gateway
// (datacatalogapi.worldbank.org/dexapps/fone/api/apiservice), verified keyless
// on 2026-08-17. Gateway quirks, both hit for real:
//   - it IGNORES every filter parameter (`country=`, `$filter=`) and silently
//     returns page 1, so the whole dataset must be pulled and filtered here;
//   - it needs a browser User-Agent;
//   - `top`/`skip` DO page (IFC is 7,085 rows over 8 calls; MIGA is 715 in one).
// Country keys are ISO2 in `wb_country_code` / `host_country_code`.

const FONE = "https://datacatalogapi.worldbank.org/dexapps/fone/api/apiservice";

async function fetchFoneRows<T>(datasetId: string, pageSize = 1000, maxPages = 12): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 0; page < maxPages; page++) {
    const url =
      `${FONE}?datasetId=${datasetId}&resourceId=RS00905&type=json` +
      `&top=${pageSize}&skip=${page * pageSize}`;
    const json = await fetchJson<{ count?: number; data?: T[] }>(url, { timeoutMs: 90_000 });
    const batch = json?.data ?? [];
    if (!batch.length) break;
    rows.push(...batch);
    if (Number(json?.count ?? 0) > 0 && rows.length >= Number(json?.count)) break;
  }
  return rows;
}

interface IfcRow {
  wb_country_code?: string;
  board_approval___calendar_year?: number | string;
  total_ifc_investment_as_approved_by_boardmillion__usd?: number | string | null;
}

/** Country_Description values from the IFC disclosure search facet (2026-10-16). */
const IFC_COUNTRY: Record<string, string> = {
  ARG: "Argentina", BOL: "Bolivia", BRA: "Brazil", CHL: "Chile", COL: "Colombia",
  CRI: "Costa Rica", DOM: "Dominican Republic", ECU: "Ecuador", GTM: "Guatemala",
  GUY: "Guyana", HND: "Honduras", HTI: "Haiti", JAM: "Jamaica", MEX: "Mexico",
  NIC: "Nicaragua", PAN: "Panama", PER: "Peru", PRY: "Paraguay", SLV: "El Salvador",
  TTO: "Trinidad and Tobago", URY: "Uruguay", VEN: "Venezuela, Republica Bolivariana de",
};

function ifcCountryUrl(iso3: string): string {
  const name = IFC_COUNTRY[iso3];
  return name
    ? `https://disclosures.ifc.org/search?Country=${encodeURIComponent(name)}`
    : "https://disclosures.ifc.org/search";
}

export const adapterIFCInvestments: Adapter = {
  name: "IFC investment approvals",
  run: async () => {
    const rows = await fetchFoneRows<IfcRow>("DS00499");
    if (!rows.length) return [];
    const lastCompleteYear = new Date().getUTCFullYear() - 1;
    const amounts = new Map<string, Map<number, number>>();
    const counts = new Map<string, Map<number, number>>();
    for (const r of rows) {
      const iso3 = ISO2_TO_ISO3[String(r.wb_country_code ?? "")];
      if (!iso3 || !(ISO3_COUNTRIES as readonly string[]).includes(iso3)) continue;
      const year = Number(r.board_approval___calendar_year);
      if (!Number.isFinite(year) || year < FIRST_YEAR || year > lastCompleteYear) continue;
      const n = counts.get(iso3) ?? new Map<number, number>();
      n.set(year, (n.get(year) ?? 0) + 1);
      counts.set(iso3, n);
      // Already reported in USD millions by the publisher.
      const amt = Number(r.total_ifc_investment_as_approved_by_boardmillion__usd ?? 0);
      if (Number.isFinite(amt) && amt > 0) {
        const m = amounts.get(iso3) ?? new Map<number, number>();
        m.set(year, (m.get(year) ?? 0) + amt);
        amounts.set(iso3, m);
      }
    }
    const out: IndicatorData[] = [];
    const push = (src: Map<string, Map<number, number>>, spec: Omit<IndicatorSpec, "source_url">) => {
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso3, byYear] of src) {
        const series = toSeries([...byYear].map(([year, value]) => ({ year, value })));
        if (series.length >= 2) byCountry.set(iso3, series);
      }
      if (byCountry.size < 8) {
        console.warn(`  [ifc] ${spec.id}: only ${byCountry.size} countries — skipped`);
        return;
      }
      out.push({
        spec: {
          ...spec,
          // enterprise-search-results-home 404s (confirmed 2026-10-16). The
          // disclosure portal's own search form navigates to /search?Country=
          // with the facet value Country_Description (verified against the
          // live facet list, including "Venezuela, Republica Bolivariana de").
          source_url: ifcCountryUrl,
        },
        byCountry,
      });
    };
    push(amounts, {
      id: "ifc_approved_investment_usd_m",
      label_es: "Inversión aprobada por la CFI (sector privado)",
      label_en: "IFC investment approved by the Board",
      unit: "US$ millones", good_direction: "neutral", pillars: ["trabajo-economia"],
      source_key: "IFC", source_name: "Corporación Financiera Internacional (CFI/IFC)",
      citation_prefix: "ifc-investment",
    });
    push(counts, {
      id: "ifc_approved_operations",
      label_es: "Operaciones aprobadas por la CFI",
      label_en: "IFC approved operations", unit: "operaciones/año",
      good_direction: "neutral", pillars: ["trabajo-economia"],
      source_key: "IFC", source_name: "Corporación Financiera Internacional (CFI/IFC)",
      citation_prefix: "ifc-operations",
    });
    return out;
  },
};

interface MigaRow {
  host_country_code?: string;
  issued_fy?: number | string;
  gross_issued_amount?: number | string | null;
}

export const adapterMIGAGuarantees: Adapter = {
  name: "MIGA issued guarantees",
  run: async () => {
    const rows = await fetchFoneRows<MigaRow>("DS00988");
    if (!rows.length) return [];
    // FY label N closes on 30 June of calendar year N. From July the current
    // FY has closed; before July it is still partial. A calendar `year - 1`
    // on 30 Sep 2026 would still be reporting FY2025.
    const now = new Date();
    const utcYear = now.getUTCFullYear();
    const lastCompleteYear = now.getUTCMonth() >= 6 ? utcYear : utcYear - 1;
    const amounts = new Map<string, Map<number, number>>();
    for (const r of rows) {
      const iso3 = ISO2_TO_ISO3[String(r.host_country_code ?? "")];
      if (!iso3 || !(ISO3_COUNTRIES as readonly string[]).includes(iso3)) continue;
      // MIGA reports by FISCAL year (July-June); the field is the FY label, and
      // it is kept as published rather than being re-dated to a calendar year.
      const year = Number(r.issued_fy);
      if (!Number.isFinite(year) || year < FIRST_YEAR || year > lastCompleteYear) continue;
      const amt = Number(r.gross_issued_amount ?? 0);
      if (!Number.isFinite(amt) || amt <= 0) continue;
      const m = amounts.get(iso3) ?? new Map<number, number>();
      m.set(year, (m.get(year) ?? 0) + amt / 1_000_000);
      amounts.set(iso3, m);
    }
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso3, byYear] of amounts) {
      const series = toSeries([...byYear].map(([year, value]) => ({ year, value })));
      if (series.length >= 2) byCountry.set(iso3, series);
    }
    if (byCountry.size < 8) {
      console.warn(`  [miga] only ${byCountry.size} countries — skipped`);
      return [];
    }
    return [{
      spec: {
        id: "miga_issued_guarantees_usd_m",
        label_es: "Garantías emitidas por MIGA (riesgo político)",
        label_en: "MIGA gross guarantees issued",
        unit: "US$ millones", good_direction: "neutral", pillars: ["trabajo-economia"],
        source_key: "MIGA", source_name: "Organismo Multilateral de Garantía de Inversiones (MIGA)",
        citation_prefix: "miga-guarantees",
        source_url: () => "https://www.miga.org/projects",
      },
      byCountry,
    }];
  },
};
