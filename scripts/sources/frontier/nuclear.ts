/**
 * Frontier corpus — NUCLEAR lane.
 *
 * Seven sources, all keyless, all re-probed live on 2026-08-23 before this file
 * was written (see `state/FRONTIER_SOURCES_2026-08.md` §3.3, §5, §7).
 *
 *   IAEA_CNPP                  power reactors + installed MWe per country
 *   IAEA_RRDB                  research reactors by status + thermal power
 *   IAEA_DIRAC                 radiotherapy centres (the applied-nuclear surface)
 *   IAEA_INIS                  nuclear-literature records per country of publication
 *   OPENALEX_NUCLEAR_FRONTIER  fission + fusion publications per country per year
 *   GEM_NUCLEAR_TRACKER        nuclear capacity ADDED per year (relabelled, §7.5)
 *   ONS_BR_NUCLEAR             Brazil: measured availability + measured output
 *
 * THE HONESTY CONTRACT AS IT APPLIES HERE
 * ---------------------------------------
 * The LATAM nuclear story is mostly zeros, and the zeros are the finding — but
 * only the ones a source actually reports. Three different absences are kept
 * apart on purpose:
 *
 *   (a) A REPORTED ZERO. The source enumerated the country and returned nothing
 *       for it. CNPP returns HTTP 200 `{"items":[]}` for Chile; RRDB's single
 *       global dump (867 rows, verified) contains no Honduran reactor; INIS
 *       answers `country_of_publication=pa` with `hits.total: 0`. These are
 *       VALUES and are published as 0.
 *   (b) A DECLARED ABSENCE. The source has no row for the country at all and
 *       never claimed to cover it. DIRAC has no Belize or Haiti row; GEM's sheet
 *       has no column for 20 of the 25. These are DROPPED, never zeroed.
 *   (c) A FETCH FAILURE. `fetchJson`/`fetchText` returned null, or the body did
 *       not have the shape we assert. The country is dropped from the output for
 *       that run. Never, under any circumstance, a zero.
 *
 * Every adapter additionally carries a LIVENESS GUARD: it refuses to emit at all
 * unless the payload proves the source really answered (a minimum row count, a
 * non-empty LATAM slice, an asserted `display_name`). Without it, an upstream
 * outage that answers 200-with-nothing would publish 25 fabricated zeros — the
 * exact failure `state/FRONTIER_SOURCES_2026-08.md` §7.1 exists to prevent.
 *
 * Silent-failure traps coded around (all re-confirmed by probe on 2026-08-23):
 *   - IAEA CNPP: `countryId` is the ISO2 code, NOT the lookup GUID (a GUID
 *     returns `{"items":[]}` — an invisible fake zero). Table ids are versioned
 *     per edition, so tables are matched ON THE TITLE and the newest `year` is
 *     chosen; nothing is hardcoded. The `year` query parameter does NOT select a
 *     historical vintage — 2018 and 2026 return byte-identical bodies — so this
 *     is a SNAPSHOT, stamped at the edition year, never a time series.
 *   - IAEA RRDB: any non-route path under /rrdb/ returns the 45,613-byte Angular
 *     index.html with HTTP 200, so the body is asserted to be JSON with a `data`
 *     array. Power is kW THERMAL, not MW (RA-4 = 0.001 kW = 1 watt).
 *   - IAEA DIRAC: every equipment column (LinearAccelerator, Co60, GammaKnife,
 *     CT, Simulators, TPS, all Brachy*) comes back 0 for EVERY LATAM row. That
 *     is a SUPPRESSED public-tier field, not a measurement. None of them is read
 *     here, and no adapter in this file may ever publish "Brazil has 0 linacs".
 *     `Population` is likewise 0 throughout — per-capita must be joined
 *     downstream, never derived from this payload.
 *   - IAEA INIS: facet aggregations are computed BEFORE the filter, so a
 *     filtered facet still shows global counts; and combining two filters
 *     returns HTTP 500. Only per-country CUMULATIVE totals are obtainable, so
 *     each country is queried on its own and no year series is promised. The
 *     Invenio `f=country_of_publication:ar` form is SILENTLY IGNORED (returns
 *     the global 5,248,826) — the working parameter is `country_of_publication=`.
 *   - OpenAlex: topic ids are not stable across re-clusterings, so
 *     `display_name` is asserted every run before a single count is read. Note
 *     also that a topic record's own `works_count` disagrees wildly with the
 *     real filter count (T10346 self-reports 8,222,591 against an actual
 *     259,533) — only the `/works` meta.count is trusted.
 *   - GEM: the summary sheet is a PIVOT TABLE with banner rows and countries in
 *     COLUMNS. The header is located by the first two cells being 'Year' and
 *     'Totals', never by a fixed offset. Numbers are quoted strings with
 *     thousands separators.
 *   - ONS: the hourly file is a WHOLE-GRID file whose first data row is a
 *     photovoltaic plant; `nom_tipousina === 'NUCLEAR'` is filtered at ingest.
 *
 * LICENCE. All seven are cc-by or CC0-equivalent with `redistribute: true`, so
 * every indicator here is bakeable. No cite-only source is touched by this file.
 *
 * Citation prefixes are the ones assigned in `state/FRONTIER_CITATION_PREFIXES.md`
 * (`iaea-cnpp-`, `iaea-rrdb-`, `iaea-dirac-`, `iaea-inis-`, `oa-nuclear-`,
 * `gemnuc-`, `onsbr-`); the ingest appends `-<iso3>-<year>`.
 */
import {
  ISO3_COUNTRIES,
  ISO3_TO_ISO2,
  type Adapter,
  type IndicatorData,
  type IndicatorSpec,
  type SeriesPoint,
  fetchJson,
  fetchText,
  mapLimit,
  sleep,
  toSeries,
} from "../lib";

// ─── Shared helpers ─────────────────────────────────────────────────────────

const NOW_YEAR = new Date().getUTCFullYear();

/** ISO2 (upper) → ISO3, restricted to the 25 Futuros countries. */
const ISO2_TO_ISO3_25: Record<string, string> = Object.fromEntries(
  (ISO3_COUNTRIES as readonly string[]).map((i3) => [ISO3_TO_ISO2[i3], i3]),
);

function iso3FromIso2(code: string | null | undefined): string | null {
  if (!code) return null;
  return ISO2_TO_ISO3_25[code.trim().toUpperCase()] ?? null;
}

/** Build a one-point series. Used by the four snapshot sources. */
function point(year: number, value: number): SeriesPoint[] {
  return toSeries([{ year, value }]);
}

/**
 * Portuguese labels. `IndicatorSpec` carries only ES and EN, so PT lives here,
 * keyed by indicator id, and the integrator merges it into the i18n bundle that
 * `scripts/check-i18n.mjs` gates.
 */
export const NUCLEAR_LABELS_PT: Record<string, string> = {
  iaea_cnpp_operable_power_reactors: "Reatores nucleares de potência operáveis",
  iaea_cnpp_installed_nuclear_capacity_mwe: "Capacidade nuclear instalada (MWe líquidos)",
  iaea_cnpp_power_reactors_under_construction: "Reatores de potência em construção",
  iaea_rrdb_research_reactors_operational: "Reatores de pesquisa em operação",
  iaea_rrdb_research_reactors_under_construction: "Reatores de pesquisa em construção",
  iaea_rrdb_research_reactors_ever_built: "Reatores de pesquisa registrados (todos os estados)",
  iaea_rrdb_research_reactor_thermal_power_kw:
    "Potência térmica dos reatores de pesquisa em operação (kW)",
  iaea_dirac_radiotherapy_centres: "Centros de radioterapia",
  iaea_dirac_radiotherapy_centres_active: "Centros de radioterapia com serviço ativo",
  iaea_inis_nuclear_literature_records:
    "Registros de literatura nuclear por país de publicação (acumulado)",
  openalex_nuclear_engineering_works: "Publicações em física e engenharia de reatores nucleares",
  openalex_fusion_works: "Publicações em fusão por confinamento magnético",
  gem_nuclear_capacity_added_mw: "Capacidade nuclear ADICIONADA no ano (MW)",
  ons_br_nuclear_availability_factor_pct:
    "Fator de disponibilidade das unidades nucleares (média ponderada pela potência)",
  ons_br_nuclear_measured_output_mw:
    "Geração nuclear média medida no último mês completo (MW)",
};

// ─── 1. IAEA_CNPP — power reactors and installed capacity ───────────────────
//
// https://cnpp.iaea.org/webapi/api/public/tables            → 19 tables, versioned
// https://cnpp.iaea.org/webapi/api/public/tables/{id}/data?year=&countryId=ISO2
//
// Probe 2026-08-23: tables 200 / 21,757 B. Newest edition year = 2025.
// TABLE 5B (in operation): AR → ATUCHA-1 335, EMBALSE 608, ATUCHA-2 688;
// BR → ANGRA-1 609, ANGRA-2 1275; MX → LAGUNA VERDE-1 777, -2 775.
// Every other one of the 25 returns HTTP 200 with `{"items":[]}`.
//
// The empty arrays were cross-checked two ways so they can be published as
// zeros rather than silence: (i) each of the 25 ISO2 codes is present in
// /public/lookups/countries (195 entries), so the API accepted a country it
// knows and answered with an empty reactor list; and (ii) /public/countries —
// the enumeration of states that HAVE a nuclear power profile — returns 39
// entries worldwide, of which exactly ARG, BRA and MEX are ours.

const CNPP_API = "https://cnpp.iaea.org/webapi/api/public";

interface CnppTable {
  id: string;
  title: string;
  year: number;
}
interface CnppUnit {
  reactorUnit?: string;
  type?: string;
  capacity?: string;
  status?: string;
}

/** Pick the newest edition of the table whose title starts with `prefix`. */
function pickCnppTable(tables: CnppTable[], prefix: string): CnppTable | null {
  const matches = tables
    .filter((t) => typeof t.title === "string" && t.title.trim().toUpperCase().startsWith(prefix))
    .filter((t) => Number.isFinite(t.year));
  if (!matches.length) return null;
  return matches.sort((a, b) => b.year - a.year)[0];
}

function cnppCapacityMwe(items: CnppUnit[]): number {
  let mwe = 0;
  for (const u of items) {
    const v = Number(String(u.capacity ?? "").trim());
    if (Number.isFinite(v)) mwe += v;
  }
  return mwe;
}

const cnppSpecBase = {
  source_key: "IAEA_CNPP",
  source_name: "IAEA · Country Nuclear Power Profiles",
  source_url: (iso3: string) =>
    `https://cnpp.iaea.org/public/countries/${ISO3_TO_ISO2[iso3] ?? ""}`,
};

const adapterIaeaCnpp: Adapter = {
  name: "IAEA Country Nuclear Power Profiles",
  run: async () => {
    const tablesRes = await fetchJson<{ items?: CnppTable[] }>(`${CNPP_API}/tables`, {
      timeoutMs: 45_000,
    });
    const tables = Array.isArray(tablesRes?.items) ? tablesRes!.items! : [];
    if (tables.length < 5) {
      console.warn("  [IAEA_CNPP] table catalogue missing or truncated — emitting nothing");
      return [];
    }

    // Never hardcode ids: the 2024 edition uses stable ids ending 005a/005b and
    // the 2025 edition uses random GUIDs under the SAME titles.
    const inOperation = pickCnppTable(tables, "TABLE 5B");
    const underConstruction = pickCnppTable(tables, "TABLE 5A");
    if (!inOperation) {
      console.warn("  [IAEA_CNPP] no 'TABLE 5B' in catalogue — emitting nothing");
      return [];
    }

    // Only ask about a country the API itself recognises. A code it does not
    // know would answer with an empty items array that means nothing.
    const lookup = await fetchJson<{ items?: Array<{ isoCode?: string }> }>(
      `${CNPP_API}/lookups/countries`,
      { timeoutMs: 45_000 },
    );
    const known = new Set(
      (Array.isArray(lookup?.items) ? lookup!.items! : [])
        .map((c) => String(c.isoCode ?? "").trim().toUpperCase())
        .filter(Boolean),
    );
    if (known.size < 100) {
      console.warn("  [IAEA_CNPP] country lookup truncated — emitting nothing");
      return [];
    }

    const operable = new Map<string, number>();
    const capacity = new Map<string, number>();
    const building = new Map<string, number>();

    await mapLimit([...ISO3_COUNTRIES] as string[], 3, async (iso3) => {
      const iso2 = ISO3_TO_ISO2[iso3];
      if (!iso2 || !known.has(iso2)) return; // absence (b), not a zero

      const opUrl =
        `${CNPP_API}/tables/${inOperation.id}/data` +
        `?year=${inOperation.year}&countryId=${encodeURIComponent(iso2)}`;
      const op = await fetchJson<{ items?: CnppUnit[] }>(opUrl, { timeoutMs: 45_000 });
      // `items` MUST be an array. null (transport) or a shape we don't
      // recognise (SPA shell / error envelope) is a fetch failure, case (c).
      if (!op || !Array.isArray(op.items)) return;
      operable.set(iso3, op.items.length);
      capacity.set(iso3, cnppCapacityMwe(op.items));

      if (underConstruction) {
        await sleep(150);
        const ucUrl =
          `${CNPP_API}/tables/${underConstruction.id}/data` +
          `?year=${underConstruction.year}&countryId=${encodeURIComponent(iso2)}`;
        const uc = await fetchJson<{ items?: CnppUnit[] }>(ucUrl, { timeoutMs: 45_000 });
        if (uc && Array.isArray(uc.items)) building.set(iso3, uc.items.length);
      }
      await sleep(150);
    });

    // Liveness guard: if NOT ONE country came back with a reactor, the service
    // is answering but not serving. Publishing 25 zeros then would be fiction.
    const anyReactor = [...operable.values()].some((n) => n > 0);
    if (!anyReactor) {
      console.warn("  [IAEA_CNPP] zero reactors everywhere — treating as an outage, not a finding");
      return [];
    }

    const yr = inOperation.year;
    const out: IndicatorData[] = [];

    const mkSeries = (m: Map<string, number>, year: number) => {
      const by = new Map<string, SeriesPoint[]>();
      for (const [iso3, v] of m) by.set(iso3, point(year, v));
      return by;
    };

    out.push({
      spec: {
        ...cnppSpecBase,
        id: "iaea_cnpp_operable_power_reactors",
        snapshot: true, // one observation IS the series (see IndicatorSpec.snapshot)
        label_es: "Reactores nucleares de potencia operables",
        label_en: "Operable nuclear power reactors",
        unit: "reactores",
        good_direction: "neutral",
        pillars: ["infraestructura", "innovacion-soberania-tecnologica", "medio-ambiente-clima"],
        citation_prefix: "iaea-cnpp-operable-reactors",
      } satisfies IndicatorSpec,
      byCountry: mkSeries(operable, yr),
    });

    out.push({
      spec: {
        ...cnppSpecBase,
        id: "iaea_cnpp_installed_nuclear_capacity_mwe",
        snapshot: true, // one observation IS the series (see IndicatorSpec.snapshot)
        label_es: "Capacidad nuclear instalada (MWe netos)",
        label_en: "Installed nuclear capacity (net MWe)",
        unit: "MWe",
        good_direction: "neutral",
        pillars: ["infraestructura", "medio-ambiente-clima"],
        citation_prefix: "iaea-cnpp-capacity-mwe",
      } satisfies IndicatorSpec,
      byCountry: mkSeries(capacity, yr),
    });

    if (building.size) {
      out.push({
        spec: {
          ...cnppSpecBase,
          id: "iaea_cnpp_power_reactors_under_construction",
          snapshot: true, // one observation IS the series (see IndicatorSpec.snapshot)
          label_es: "Reactores de potencia en construcción",
          label_en: "Power reactors under construction",
          unit: "reactores",
          good_direction: "neutral",
          pillars: ["infraestructura", "innovacion-soberania-tecnologica"],
          citation_prefix: "iaea-cnpp-under-construction",
        } satisfies IndicatorSpec,
        byCountry: mkSeries(building, underConstruction!.year),
      });
    }

    return out;
  },
};

// ─── 2. IAEA_RRDB — research reactors ───────────────────────────────────────
//
// https://nucleus.iaea.org/rrdb/api/ReactorListSearch/getreactorlistdetails
// One keyless GET, 1,283,021 B, 867 rows × 68 fields (probe 2026-08-23).
// Fetched ONCE and filtered locally — never one call per country.
//
// Because the payload is the COMPLETE global register, a country with no row is
// a country that has never had a research reactor: a reported zero, case (a).
// LATAM = 27 records across exactly 10 countries (ARG 9, BRA 5, MEX 4, CHL 2,
// PER 2, BOL/COL/JAM/URY/VEN 1). Fifteen of the 25 have never operated one.
//
// `therPowSte` is kW THERMAL. RA-4 is 0.001 kW — one watt. Do not read it as MW.

const RRDB_URL = "https://nucleus.iaea.org/rrdb/api/ReactorListSearch/getreactorlistdetails";
const RRDB_PAGE = "https://nucleus.iaea.org/rrdb/";

interface RrdbRow {
  isoCode?: string;
  facName?: string;
  statusLngDesc?: string;
  therPowSte?: number | null;
  typeLngDesc?: string;
}

const rrdbSpecBase = {
  source_key: "IAEA_RRDB",
  source_name: "IAEA · Research Reactor Database",
  // The RRDB front end is an Angular SPA in which EVERY unrecognised path
  // returns the same 45,613-byte index.html, so no per-country route exists to
  // link to. The dataset page is the most specific human target available and
  // is not the provider root.
  source_url: () => RRDB_PAGE,
};

const adapterIaeaRrdb: Adapter = {
  name: "IAEA Research Reactor Database",
  run: async () => {
    const res = await fetchJson<{ data?: RrdbRow[] }>(RRDB_URL, { timeoutMs: 120_000 });
    const rows = Array.isArray(res?.data) ? res!.data! : [];
    // Liveness guard + the SPA-shell trap in one assertion: the shell is HTML,
    // so it never parses; a partial dump never reaches 500 rows.
    if (rows.length < 500) {
      console.warn(`  [IAEA_RRDB] only ${rows.length} rows — refusing to publish zeros`);
      return [];
    }

    const operational = new Map<string, number>();
    const construction = new Map<string, number>();
    const everBuilt = new Map<string, number>();
    const thermalKw = new Map<string, number>();
    for (const iso3 of ISO3_COUNTRIES) {
      operational.set(iso3, 0);
      construction.set(iso3, 0);
      everBuilt.set(iso3, 0);
      thermalKw.set(iso3, 0);
    }

    let latamRows = 0;
    for (const r of rows) {
      const iso3 = iso3FromIso2(r.isoCode);
      if (!iso3) continue;
      latamRows++;
      const status = String(r.statusLngDesc ?? "").trim().toUpperCase();
      // CANCELLED and PLANNED units were never built; they must not inflate the
      // "ever built" count, which is the institutional-capability measure.
      if (status !== "CANCELLED" && status !== "PLANNED") {
        everBuilt.set(iso3, (everBuilt.get(iso3) ?? 0) + 1);
      }
      if (status === "OPERATIONAL") {
        operational.set(iso3, (operational.get(iso3) ?? 0) + 1);
        const kw = Number(r.therPowSte);
        if (Number.isFinite(kw)) thermalKw.set(iso3, (thermalKw.get(iso3) ?? 0) + kw);
      }
      if (status === "UNDER CONSTRUCTION") {
        construction.set(iso3, (construction.get(iso3) ?? 0) + 1);
      }
    }

    if (latamRows === 0) {
      console.warn("  [IAEA_RRDB] global dump held no LATAM row at all — not publishing 25 zeros");
      return [];
    }

    const mk = (m: Map<string, number>) => {
      const by = new Map<string, SeriesPoint[]>();
      for (const [iso3, v] of m) by.set(iso3, point(NOW_YEAR, v));
      return by;
    };

    return [
      {
        spec: {
          ...rrdbSpecBase,
          id: "iaea_rrdb_research_reactors_operational",
          snapshot: true, // one observation IS the series (see IndicatorSpec.snapshot)
          label_es: "Reactores de investigación en operación",
          label_en: "Research reactors in operation",
          unit: "reactores",
          good_direction: "up",
          pillars: ["innovacion-soberania-tecnologica", "salud", "infraestructura"],
          citation_prefix: "iaea-rrdb-operational",
        } satisfies IndicatorSpec,
        byCountry: mk(operational),
      },
      {
        spec: {
          ...rrdbSpecBase,
          id: "iaea_rrdb_research_reactors_under_construction",
          snapshot: true, // one observation IS the series (see IndicatorSpec.snapshot)
          label_es: "Reactores de investigación en construcción",
          label_en: "Research reactors under construction",
          unit: "reactores",
          good_direction: "up",
          pillars: ["innovacion-soberania-tecnologica", "infraestructura"],
          citation_prefix: "iaea-rrdb-under-construction",
        } satisfies IndicatorSpec,
        byCountry: mk(construction),
      },
      {
        spec: {
          ...rrdbSpecBase,
          id: "iaea_rrdb_research_reactors_ever_built",
          snapshot: true, // one observation IS the series (see IndicatorSpec.snapshot)
          label_es: "Reactores de investigación registrados (todos los estados)",
          label_en: "Research reactors on record (all statuses)",
          unit: "reactores",
          good_direction: "up",
          pillars: ["innovacion-soberania-tecnologica", "educacion"],
          citation_prefix: "iaea-rrdb-ever-built",
        } satisfies IndicatorSpec,
        byCountry: mk(everBuilt),
      },
      {
        spec: {
          ...rrdbSpecBase,
          id: "iaea_rrdb_research_reactor_thermal_power_kw",
          snapshot: true, // one observation IS the series (see IndicatorSpec.snapshot)
          label_es: "Potencia térmica de los reactores de investigación en operación",
          label_en: "Thermal power of research reactors in operation",
          unit: "kW térmicos",
          good_direction: "up",
          pillars: ["innovacion-soberania-tecnologica", "salud", "infraestructura"],
          citation_prefix: "iaea-rrdb-thermal-power-kw",
        } satisfies IndicatorSpec,
        byCountry: mk(thermalKw),
      },
    ];
  },
};

// ─── 3. IAEA_DIRAC — radiotherapy centres ───────────────────────────────────
//
// https://dirac.iaea.org/api/DataGridWebApi/GetCountriesAndRegions
// Probe 2026-08-23: 200 / 111,879 B, 155 country rows. 23 of the 25 present;
// BLZ and HTI have NO ROW and are therefore DROPPED, not zeroed — case (b).
// BRA 227 · MEX 124 · ARG 99 · COL 61 · VEN 50 … NIC 2 · GUY 1 · SUR 1.
//
// `LastUpdate` is a per-row vintage year (2024–2026) and is carried as the
// series year, so Honduras and Guyana are not silently dated 2026.
//
// The equipment columns are DELIBERATELY NOT READ. See the header note.

const DIRAC_URL = "https://dirac.iaea.org/api/DataGridWebApi/GetCountriesAndRegions";
const DIRAC_PAGE = "https://dirac.iaea.org/Data/CountriesLight";

interface DiracRow {
  CountryISO3?: string;
  RTCenters?: number;
  RTCentersWithRT?: number;
  LastUpdate?: number;
}

const diracSpecBase = {
  source_key: "IAEA_DIRAC",
  source_name: "IAEA · DIRAC Directory of Radiotherapy Centres",
  // DIRAC exposes no per-country route (/Query/Country 404s; ?country= is
  // ignored). /Data/CountriesLight is the per-country table page itself.
  source_url: () => DIRAC_PAGE,
};

const adapterIaeaDirac: Adapter = {
  name: "IAEA DIRAC radiotherapy centres",
  run: async () => {
    const res = await fetchJson<{ data?: DiracRow[] }>(DIRAC_URL, { timeoutMs: 60_000 });
    const rows = Array.isArray(res?.data) ? res!.data! : [];
    if (rows.length < 100) {
      console.warn(`  [IAEA_DIRAC] only ${rows.length} rows — emitting nothing`);
      return [];
    }

    const centres = new Map<string, SeriesPoint[]>();
    const active = new Map<string, SeriesPoint[]>();
    for (const r of rows) {
      const iso3 = String(r.CountryISO3 ?? "").trim().toUpperCase();
      if (!(ISO3_COUNTRIES as readonly string[]).includes(iso3)) continue;
      const year = Number(r.LastUpdate);
      if (!Number.isFinite(year) || year < 1990 || year > NOW_YEAR + 1) continue;
      const total = Number(r.RTCenters);
      const withRt = Number(r.RTCentersWithRT);
      if (Number.isFinite(total)) centres.set(iso3, point(year, total));
      if (Number.isFinite(withRt)) active.set(iso3, point(year, withRt));
    }

    if (centres.size < 5) {
      console.warn(`  [IAEA_DIRAC] only ${centres.size} LATAM rows — emitting nothing`);
      return [];
    }

    return [
      {
        spec: {
          ...diracSpecBase,
          id: "iaea_dirac_radiotherapy_centres",
          snapshot: true, // one observation IS the series (see IndicatorSpec.snapshot)
          label_es: "Centros de radioterapia",
          label_en: "Radiotherapy centres",
          unit: "centros",
          good_direction: "up",
          pillars: ["salud", "cohesion-social-inclusion", "infraestructura"],
          citation_prefix: "iaea-dirac-rt-centres",
        } satisfies IndicatorSpec,
        byCountry: centres,
      },
      {
        spec: {
          ...diracSpecBase,
          id: "iaea_dirac_radiotherapy_centres_active",
          snapshot: true, // one observation IS the series (see IndicatorSpec.snapshot)
          label_es: "Centros de radioterapia con servicio activo",
          label_en: "Radiotherapy centres with an active service",
          unit: "centros",
          good_direction: "up",
          pillars: ["salud", "cohesion-social-inclusion"],
          citation_prefix: "iaea-dirac-rt-centres-active",
        } satisfies IndicatorSpec,
        byCountry: active,
      },
    ];
  },
};

// ─── 4. IAEA_INIS — nuclear literature per country of publication ───────────
//
// https://inis.iaea.org/api/records?q=&size=1&country_of_publication={iso2lower}
// Probe 2026-08-23: unfiltered hits.total 5,248,826; the facet lists 146
// country buckets (br 112,623 · mx 9,016 · ar 7,643 · cu 4,189 … do 1 · tt 1).
//
// Each of the 25 is queried on its own, so every published number — including
// every zero — is an answer the service gave for that country. The seven with
// no facet bucket (pa, sv, gy, bz, ht, sr, hn) were each verified live to
// return HTTP 200 with `hits.total: 0`: reported zeros, case (a).
//
// No time series is offered: combining country_of_publication with
// publication_year returns HTTP 500, so only the cumulative total is real. It
// is stamped at the snapshot year.

const INIS_API = "https://inis.iaea.org/api/records";

const inisSpecBase = {
  source_key: "IAEA_INIS",
  source_name: "IAEA · International Nuclear Information System (INIS)",
  source_url: (iso3: string) =>
    `https://inis.iaea.org/search?q=&country_of_publication=` +
    `${(ISO3_TO_ISO2[iso3] ?? "").toLowerCase()}`,
};

const adapterIaeaInis: Adapter = {
  name: "IAEA INIS nuclear literature",
  run: async () => {
    // Baseline call proves the service is answering with a real corpus before a
    // single zero is trusted.
    const base = await fetchJson<{ hits?: { total?: number } }>(
      `${INIS_API}?q=&size=1`,
      { timeoutMs: 60_000 },
    );
    const baseTotal = Number(base?.hits?.total);
    if (!Number.isFinite(baseTotal) || baseTotal < 1_000_000) {
      console.warn("  [IAEA_INIS] baseline corpus missing — emitting nothing");
      return [];
    }

    const byCountry = new Map<string, SeriesPoint[]>();
    await mapLimit([...ISO3_COUNTRIES] as string[], 3, async (iso3) => {
      const iso2 = (ISO3_TO_ISO2[iso3] ?? "").toLowerCase();
      if (!iso2) return;
      const res = await fetchJson<{ hits?: { total?: number } }>(
        `${INIS_API}?q=&size=1&country_of_publication=${iso2}`,
        { timeoutMs: 60_000 },
      );
      const total = Number(res?.hits?.total);
      // A filter that was silently ignored returns the GLOBAL total. Treat that
      // as a failure, never as a country value.
      if (!Number.isFinite(total) || total === baseTotal) return;
      byCountry.set(iso3, point(NOW_YEAR, total));
      await sleep(200);
    });

    if (![...byCountry.values()].some((s) => s[0] && s[0].value > 0)) {
      console.warn("  [IAEA_INIS] every country returned 0 — treating as an outage");
      return [];
    }

    return [
      {
        spec: {
          ...inisSpecBase,
          id: "iaea_inis_nuclear_literature_records",
          snapshot: true, // one observation IS the series (see IndicatorSpec.snapshot)
          label_es: "Registros de literatura nuclear por país de publicación (acumulado)",
          label_en: "Nuclear-literature records by country of publication (cumulative)",
          unit: "registros",
          good_direction: "up",
          pillars: ["innovacion-soberania-tecnologica", "educacion"],
          citation_prefix: "iaea-inis-records",
        } satisfies IndicatorSpec,
        byCountry,
      },
    ];
  },
};

// ─── 5. OPENALEX_NUCLEAR_FRONTIER — fission and fusion publications ─────────
//
// https://api.openalex.org/works?filter=topics.id:{T},publication_year:{y}
//   &group_by=authorships.institutions.country_code
//
// Topic ids re-resolved and asserted 2026-08-23:
//   T10597 = "Nuclear reactor physics and engineering"  (319,450 works)
//   T10346 = "Magnetic confinement fusion research"     (259,533 works)
// Both `display_name`s are asserted on every run before any count is read; a
// re-clustering that moves an id would otherwise return plausible counts for
// the wrong subject (T10321 is Quantum Dots, T10362 is Biblical Studies).
//
// `group_by` enumerates the whole corpus for the filter, so a country absent
// from the groups published zero works that year: a reported zero, case (a) —
// but only once `meta.count > 0` proves the year's query really ran.

const OA_MAILTO = "hola@futuros.xyz";
const OA_FIRST_YEAR = 2010;

interface OaTopic {
  display_name?: string;
}
interface OaGroupBy {
  meta?: { count?: number };
  group_by?: Array<{ key?: string; key_display_name?: string; count?: number }>;
}

async function openAlexTopicSeries(
  topicId: string,
  expectedName: string,
): Promise<Map<string, SeriesPoint[]> | null> {
  const topic = await fetchJson<OaTopic>(
    `https://api.openalex.org/topics/${topicId}?mailto=${OA_MAILTO}`,
    { timeoutMs: 45_000 },
  );
  const name = String(topic?.display_name ?? "");
  if (name.trim().toLowerCase() !== expectedName.trim().toLowerCase()) {
    console.warn(
      `  [OPENALEX_NUCLEAR] ${topicId} is "${name}", expected "${expectedName}" — refusing`,
    );
    return null;
  }

  const raw = new Map<string, Array<{ year: number; value: number | null }>>();
  // Stop at the last COMPLETE calendar year. The running year is only partially
  // published, so including it renders a real series as a collapse: in August
  // 2026 Brazil showed 59 fission works against a full prior year several times
  // that. The lag is a property of publishing, not of the country.
  const lastYear = NOW_YEAR - 1;
  for (let year = OA_FIRST_YEAR; year <= lastYear; year++) {
    const url =
      `https://api.openalex.org/works?filter=topics.id:${topicId},publication_year:${year}` +
      `&group_by=authorships.institutions.country_code&mailto=${OA_MAILTO}`;
    const res = await fetchJson<OaGroupBy>(url, { timeoutMs: 60_000 });
    const total = Number(res?.meta?.count);
    const groups = Array.isArray(res?.group_by) ? res!.group_by! : [];
    // A failed or empty year is dropped for EVERY country. It is never a row of
    // zeros.
    if (!Number.isFinite(total) || total <= 0 || groups.length === 0) {
      await sleep(250);
      continue;
    }
    const counts = new Map<string, number>();
    for (const g of groups) {
      // group_by keys arrive either bare ("BR") or as full URIs — split on '/'.
      const key = String(g.key ?? "").split("/").pop() ?? "";
      const iso3 = iso3FromIso2(key);
      if (!iso3) continue;
      const n = Number(g.count);
      if (Number.isFinite(n)) counts.set(iso3, n);
    }
    for (const iso3 of ISO3_COUNTRIES) {
      const arr = raw.get(iso3) ?? [];
      arr.push({ year, value: counts.get(iso3) ?? 0 });
      raw.set(iso3, arr);
    }
    await sleep(250);
  }

  const byCountry = new Map<string, SeriesPoint[]>();
  for (const [iso3, pts] of raw) {
    const s = toSeries(pts);
    if (s.length) byCountry.set(iso3, s);
  }
  return byCountry.size ? byCountry : null;
}

const oaSpecBase = (topicId: string) => ({
  source_key: "OPENALEX_NUCLEAR_FRONTIER",
  source_name: "OpenAlex · nuclear research slice",
  source_url: (iso3: string, year?: number) =>
    `https://openalex.org/works?filter=topics.id:${topicId},` +
    `authorships.institutions.country_code:${ISO3_TO_ISO2[iso3] ?? ""}` +
    (year ? `,publication_year:${year}` : ""),
});

const adapterOpenAlexNuclear: Adapter = {
  name: "OpenAlex nuclear fission & fusion",
  run: async () => {
    const out: IndicatorData[] = [];

    const fission = await openAlexTopicSeries("T10597", "Nuclear reactor physics and engineering");
    if (fission) {
      out.push({
        spec: {
          ...oaSpecBase("T10597"),
          id: "openalex_nuclear_engineering_works",
          label_es: "Publicaciones en física e ingeniería de reactores nucleares",
          label_en: "Nuclear reactor physics and engineering publications",
          unit: "publicaciones/año",
          good_direction: "up",
          pillars: ["innovacion-soberania-tecnologica", "educacion", "infraestructura"],
          citation_prefix: "oa-nuclear-engineering-works",
        } satisfies IndicatorSpec,
        byCountry: fission,
      });
    }

    const fusion = await openAlexTopicSeries("T10346", "Magnetic confinement fusion research");
    if (fusion) {
      out.push({
        spec: {
          ...oaSpecBase("T10346"),
          id: "openalex_fusion_works",
          label_es: "Publicaciones en fusión por confinamiento magnético",
          label_en: "Magnetic confinement fusion publications",
          unit: "publicaciones/año",
          good_direction: "up",
          pillars: ["innovacion-soberania-tecnologica", "educacion"],
          citation_prefix: "oa-nuclear-fusion-works",
        } satisfies IndicatorSpec,
        byCountry: fusion,
      });
    }

    return out;
  },
};

// ─── 6. GEM_NUCLEAR_TRACKER — capacity ADDED per year ───────────────────────
//
// Published Google Sheet, gid=0 only (gid 1..3 return HTTP 400).
// Probe 2026-08-23: 200 / 13,330 B, "Nuclear Power Capacity Added by Year &
// Country/Area (MW)", "Global Nuclear Power Tracker … updated August 2026".
//
// RELABEL, per §7.5 and the record's own note: this is capacity ADDED in a
// year, NOT operating capacity. Argentina's cumulative 1,763 MW here EXCEEDS
// the 1,631 MW actually operable per IAEA_CNPP (335+608+688), and Panama's
// single 10 MW row in 1968 is not power capacity at all. The label says
// "añadida"; the operating figure comes from IAEA_CNPP and nowhere else.
//
// Only five of the 25 have a COLUMN (ARG, BRA, CUB, MEX, PAN). The other twenty
// are absent from the sheet entirely — a declared absence, case (b) — and are
// dropped. Cuba's column exists and is all zeros: that IS a reported zero, and
// it is the Juragua story.

const GEM_CSV =
  "https://docs.google.com/spreadsheets/d/" +
  "1E7fruhqsUWjVR5glm1EQ3oBx6IUyIstxYlcZaDLnOWw/export?format=csv&gid=0";
const GEM_PAGE =
  "https://globalenergymonitor.org/projects/global-nuclear-power-tracker/tracker-map/";

/** The sheet's country headers → ISO3, restricted to the 25. */
const GEM_NAME_TO_ISO3: Record<string, string> = {
  Argentina: "ARG",
  Brazil: "BRA",
  Chile: "CHL",
  Colombia: "COL",
  Cuba: "CUB",
  Mexico: "MEX",
  Panama: "PAN",
  Peru: "PER",
  Uruguay: "URY",
  Venezuela: "VEN",
};

/** Split one CSV line honouring quoted fields (the sheet quotes "1,763"). */
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQuotes) {
      if (c === '"') {
        if (line[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") { out.push(field); field = ""; }
    else field += c;
  }
  out.push(field);
  return out;
}

function gemNumber(cell: string): number | null {
  const s = (cell ?? "").replace(/,/g, "").trim();
  if (!s) return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}

const adapterGemNuclear: Adapter = {
  name: "Global Energy Monitor nuclear tracker",
  run: async () => {
    const text = await fetchText(GEM_CSV, { timeoutMs: 90_000 });
    if (!text || text.trimStart().startsWith("<")) {
      console.warn("  [GEM_NUCLEAR] no CSV body (HTML interstitial or transport failure)");
      return [];
    }
    const lines = text.split("\n").map((l) => l.replace(/\r$/, ""));

    // The banner is 4–6 rows deep and moves between releases. Locate the header
    // by its first two cells being 'Year' and 'Totals'; never a fixed offset.
    let hdrIdx = -1;
    for (let i = 0; i < Math.min(lines.length, 30); i++) {
      const f = splitCsvLine(lines[i]);
      if ((f[0] ?? "").trim() === "Year" && (f[1] ?? "").trim() === "Totals") { hdrIdx = i; break; }
    }
    if (hdrIdx < 1) {
      console.warn("  [GEM_NUCLEAR] 'Year','Totals' header row not found — emitting nothing");
      return [];
    }

    // Country names sit on the row ABOVE the Year/Totals row; the table is a
    // pivot with countries in COLUMNS, so it must be transposed.
    const names = splitCsvLine(lines[hdrIdx - 1]);
    const colToIso3 = new Map<number, string>();
    for (let c = 0; c < names.length; c++) {
      const iso3 = GEM_NAME_TO_ISO3[(names[c] ?? "").trim()];
      if (iso3) colToIso3.set(c, iso3);
    }
    if (colToIso3.size === 0) {
      console.warn("  [GEM_NUCLEAR] no recognised LATAM column — emitting nothing");
      return [];
    }

    const raw = new Map<string, Array<{ year: number; value: number | null }>>();
    for (let i = hdrIdx + 1; i < lines.length; i++) {
      const f = splitCsvLine(lines[i]);
      const year = parseInt((f[0] ?? "").trim(), 10);
      if (!Number.isFinite(year) || year < 1950 || year > NOW_YEAR + 1) continue;
      for (const [col, iso3] of colToIso3) {
        const v = gemNumber(f[col] ?? "");
        if (v == null) continue;
        const arr = raw.get(iso3) ?? [];
        arr.push({ year, value: v });
        raw.set(iso3, arr);
      }
    }

    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso3, pts] of raw) {
      const s = toSeries(pts);
      if (s.length >= 5) byCountry.set(iso3, s);
    }
    if (!byCountry.size) return [];

    return [
      {
        spec: {
          id: "gem_nuclear_capacity_added_mw",
          // The word "añadida"/"added" is load-bearing — see the block comment.
          label_es: "Capacidad nuclear AÑADIDA en el año (MW)",
          label_en: "Nuclear capacity ADDED in the year (MW)",
          unit: "MW añadidos",
          good_direction: "neutral",
          pillars: ["infraestructura", "medio-ambiente-clima"],
          source_key: "GEM_NUCLEAR_TRACKER",
          source_name: "Global Energy Monitor · Global Nuclear Power Tracker",
          citation_prefix: "gemnuc-capacity-added-mw",
          source_url: () => GEM_PAGE,
        } satisfies IndicatorSpec,
        byCountry,
      },
    ];
  },
};

// ─── 7. ONS_BR_NUCLEAR — Brazil, measured not designed ──────────────────────
//
// Two products, both CC BY on the same ONS open-data portal.
//
// (a) IND_DISPONIBILIDADE_FCGERACAO_UGE_ANUAL.csv — 3,981,977 B, semicolon
//     delimited. Annual availability factor (`val_dispf`, %) per generating
//     unit. Filtering `id_tipousina == 'UTN'` yields exactly Angra I and Angra
//     II, 2011→present (32 rows, probe 2026-08-23). The two units are combined
//     as a capacity-weighted mean using the file's own `val_potencia`
//     (640 / 1350 MW). The in-progress calendar year is DROPPED: ONS publishes
//     a running partial for it and a part-year availability figure would read
//     as a full-year one.
//
//     Note this is the ONS *availability* factor, not a capacity factor. They
//     are different quantities and the label says which one it is.
//
// (b) GERACAO_USINA-2_{yyyy}_{mm}.csv — the hourly whole-grid file named in the
//     source record. ~69 MB per month, so exactly ONE month is fetched: the
//     latest complete one. `nom_tipousina == 'NUCLEAR'` is filtered at ingest —
//     the file's first data row is a photovoltaic plant. Probe for 2026-07:
//     744 hours per unit, ANGRA 1 mean 645.5 MW, ANGRA 2 mean 1,361.2 MW. That
//     is the measured cross-check on the CNPP nameplates (609 / 1,275 MWe) and
//     the reason this file exists at all.
//
//     A full multi-year hourly series is deliberately not attempted: the annual
//     files are 134–636 MB each and the monthly ones 56–70 MB, which is roughly
//     10 GB for the whole history — a cost the one derived number does not
//     justify. (a) carries the trend; (b) carries the level.

const ONS_ANNUAL_CSV =
  "https://ons-aws-prod-opendata.s3.amazonaws.com/dataset/" +
  "ind_disponibilidade_fgeracao_uge_an/IND_DISPONIBILIDADE_FCGERACAO_UGE_ANUAL.csv";
const ONS_ANNUAL_PAGE = "https://dados.ons.org.br/dataset/ind_disponibilidade_fgeracao_uge_anual";
const ONS_HOURLY_PAGE = "https://dados.ons.org.br/dataset/geracao-usina-2";
const ONS_HOURLY_CSV = (yyyy: number, mm: number) =>
  `https://ons-aws-prod-opendata.s3.amazonaws.com/dataset/geracao_usina_2_ho/` +
  `GERACAO_USINA-2_${yyyy}_${String(mm).padStart(2, "0")}.csv`;

/** Parse a semicolon-delimited ONS file into header-indexed rows. */
function parseSemicolon(text: string): { head: Record<string, number>; rows: string[][] } {
  const lines = text.split("\n");
  const head: Record<string, number> = {};
  const first = (lines[0] ?? "").replace(/\r$/, "").split(";");
  first.forEach((k, i) => { head[k.trim()] = i; });
  const rows: string[][] = [];
  for (let i = 1; i < lines.length; i++) {
    const l = lines[i].replace(/\r$/, "");
    if (!l) continue;
    rows.push(l.split(";"));
  }
  return { head, rows };
}

async function onsAvailability(): Promise<IndicatorData | null> {
  const text = await fetchText(ONS_ANNUAL_CSV, { timeoutMs: 180_000 });
  if (!text || !text.includes("val_dispf")) {
    console.warn("  [ONS_BR_NUCLEAR] annual availability file missing its header");
    return null;
  }
  const { head, rows } = parseSemicolon(text);
  for (const col of ["id_tipousina", "val_potencia", "din_ano", "val_dispf"]) {
    if (head[col] === undefined) {
      console.warn(`  [ONS_BR_NUCLEAR] column ${col} absent — emitting nothing`);
      return null;
    }
  }

  // year → [{ mw, dispf }]
  const byYear = new Map<number, Array<{ mw: number; f: number }>>();
  for (const r of rows) {
    if ((r[head["id_tipousina"]] ?? "").trim().toUpperCase() !== "UTN") continue;
    const year = parseInt((r[head["din_ano"]] ?? "").trim(), 10);
    const mw = Number((r[head["val_potencia"]] ?? "").trim());
    const f = Number((r[head["val_dispf"]] ?? "").trim());
    if (!Number.isFinite(year) || !Number.isFinite(mw) || !Number.isFinite(f)) continue;
    if (mw <= 0 || f < 0 || f > 100) continue;
    if (year >= NOW_YEAR) continue; // the running year is partial — drop it
    const arr = byYear.get(year) ?? [];
    arr.push({ mw, f });
    byYear.set(year, arr);
  }
  if (byYear.size < 3) {
    console.warn(`  [ONS_BR_NUCLEAR] only ${byYear.size} complete years — emitting nothing`);
    return null;
  }

  const pts = [...byYear.entries()].map(([year, units]) => {
    const denom = units.reduce((a, u) => a + u.mw, 0);
    const num = units.reduce((a, u) => a + u.mw * u.f, 0);
    return { year, value: denom > 0 ? num / denom : null };
  });

  return {
    spec: {
      id: "ons_br_nuclear_availability_factor_pct",
      label_es:
        "Factor de disponibilidad de las unidades nucleares (media ponderada por potencia)",
      label_en: "Availability factor of the nuclear units (capacity-weighted mean)",
      unit: "% del tiempo",
      good_direction: "up",
      pillars: ["infraestructura", "medio-ambiente-clima"],
      source_key: "ONS_BR_NUCLEAR",
      source_name: "ONS Brasil · indicadores de desempeño por unidad generadora",
      citation_prefix: "onsbr-nuclear-availability",
      source_url: () => ONS_ANNUAL_PAGE,
    } satisfies IndicatorSpec,
    byCountry: new Map([["BRA", toSeries(pts)]]),
  };
}

async function onsMeasuredOutput(): Promise<IndicatorData | null> {
  // Walk back from last month until a month's file exists. The current month is
  // never used: it is incomplete by construction.
  const now = new Date();
  let y = now.getUTCFullYear();
  let m = now.getUTCMonth(); // 0-indexed "now" ⇒ this IS last month, 1-indexed
  if (m === 0) { m = 12; y -= 1; }

  for (let back = 0; back < 4; back++) {
    const text = await fetchText(ONS_HOURLY_CSV(y, m), { timeoutMs: 300_000 });
    if (text && text.includes("nom_tipousina")) {
      const { head, rows } = parseSemicolon(text);
      if (
        head["nom_tipousina"] === undefined ||
        head["val_geracao"] === undefined ||
        head["din_instante"] === undefined
      ) return null;
      // The FLEET figure is the sum of the units at each hour, averaged over the
      // hours — NOT the mean of the unit rows. Averaging the rows would return
      // ~1,003 MW (the midpoint of Angra 1 and Angra 2) instead of the ~2,007 MW
      // the two reactors actually put on the grid together.
      let sum = 0;
      let n = 0;
      const hours = new Set<string>();
      for (const r of rows) {
        if ((r[head["nom_tipousina"]] ?? "").trim().toUpperCase() !== "NUCLEAR") continue;
        const v = Number((r[head["val_geracao"]] ?? "").trim());
        if (!Number.isFinite(v)) continue;
        sum += v;
        n++;
        hours.add((r[head["din_instante"]] ?? "").trim());
      }
      // A complete month is ~672–744 hours × 2 units. Anything far short of that
      // is a truncated download, not a shut-down fleet.
      if (n < 1000 || hours.size < 600) {
        console.warn(
          `  [ONS_BR_NUCLEAR] only ${n} rows / ${hours.size} hours for ${y}-${m} — skipping`,
        );
        return null;
      }
      return {
        spec: {
          id: "ons_br_nuclear_measured_output_mw",
          snapshot: true, // one observation IS the series (see IndicatorSpec.snapshot)
          label_es: "Generación nuclear media medida (último mes completo)",
          label_en: "Measured mean nuclear output (latest complete month)",
          unit: "MW medios",
          good_direction: "up",
          pillars: ["infraestructura", "medio-ambiente-clima"],
          source_key: "ONS_BR_NUCLEAR",
          source_name: "ONS Brasil · generación horaria por usina (corte nuclear)",
          citation_prefix: "onsbr-nuclear-measured-mw",
          source_url: () => ONS_HOURLY_PAGE,
        } satisfies IndicatorSpec,
        byCountry: new Map([["BRA", point(y, sum / hours.size)]]),
      };
    }
    m -= 1;
    if (m === 0) { m = 12; y -= 1; }
    await sleep(500);
  }
  console.warn("  [ONS_BR_NUCLEAR] no complete hourly month found in the last 4 tries");
  return null;
}

const adapterOnsBrNuclear: Adapter = {
  name: "ONS Brazil nuclear slice",
  run: async () => {
    const out: IndicatorData[] = [];
    const avail = await onsAvailability();
    if (avail) out.push(avail);
    const measured = await onsMeasuredOutput();
    if (measured) out.push(measured);
    return out;
  },
};

// ─── Export ─────────────────────────────────────────────────────────────────

export const NUCLEAR_ADAPTERS: Adapter[] = [
  adapterIaeaCnpp,
  adapterIaeaRrdb,
  adapterIaeaDirac,
  adapterIaeaInis,
  adapterOpenAlexNuclear,
  adapterGemNuclear,
  adapterOnsBrNuclear,
];
