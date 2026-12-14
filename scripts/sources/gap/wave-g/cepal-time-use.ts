/**
 * CEPALSTAT time use and unpaid care work (OIG / BADEHOG), keyless JSON API.
 *
 * Verified live 2026-09-30 against api-cepalstat.cepal.org:
 *   5531 Población de 15 a 64 años fuera del mercado laboral con dedicación exclusiva
 *        al trabajo doméstico y de cuidado no remunerado (dims: Sexo 144,
 *        Área geográfica 326, Años 29117). Annual household surveys; 17 Futuros
 *        geos, 11 of them at 2024 (COL 70.1, MEX 71.8, HND 78.7, URY 40.1,
 *        BRA 42.9, PER 62.4 for women, national).
 *   3201 Proporción del tiempo dedicado al trabajo doméstico y de cuidado no
 *        remunerado (ODS 5.4.1; dims: Sexo 10295 Hombre/Mujer, Años 29117).
 *   2640 Tiempo total de trabajo no remunerado, horas semanales (dims: Sexo
 *        10463 Hombres/Mujeres/Total, Años 29117).
 *
 * Vintage floor. Time-use surveys (3201/2640) run every 3 to 8 years per
 * country; on 2026-09-30 only MEX and PER reach 2024. Every other geo would add
 * a stale cell and trip the check-vintage RATCHET, which has zero headroom.
 * A country is therefore kept only when its latest observation is no older than
 * `currentYear - 2` (the same rule check-vintage applies). Older series are
 * DROPPED, never rewound or extrapolated. The 8-country floor then decides:
 * today 5531 ships and 3201/2640 are skipped with a warning, and they switch on
 * by themselves as national surveys publish. `CEPAL_TIME_USE_ALLOW_STALE=1`
 * disables the vintage floor (only together with a justified RATCHET raise).
 *
 * The gender gap (2640) is DERIVED: women minus men, same country and survey
 * year, both values published by CEPALSTAT. No year is paired across surveys.
 *
 * No Caribbean coverage upstream (BHS BLZ BRB GUY HTI JAM SUR TTO absent).
 * Rows with null iso3 are CEPAL regional aggregates and are dropped; Futuros
 * computes its own LATAM mean.
 *
 * source_key ECLAC (already registered). Citation prefixes are new stems that
 * are not a leading segment of any existing cepal-* id.
 */
import {
  ISO3_COUNTRIES,
  type Adapter,
  type IndicatorData,
  type IndicatorSpec,
  type SeriesPoint,
  fetchJson,
  toSeries,
} from "../../lib";

export const CEPALSTAT_API = "https://api-cepalstat.cepal.org/cepalstat/api/v1";
const YEAR_FLOOR = 1990;
const COUNTRY_FLOOR = 8;
const STALE_AFTER_YEARS = 2;
const OUR = new Set(ISO3_COUNTRIES as readonly string[]);

export interface CepalDimension {
  id: number | string;
  name: string;
  members?: Array<{ id: number | string; name: string }>;
}
export type CepalRow = Record<string, unknown> & { value?: unknown; iso3?: unknown };

/** Per-indicator CEPALSTAT dashboard, strictly more specific than url_root. */
export function cepalTimeUseUrl(indicatorId: number): string {
  return `https://statistics.cepal.org/portal/cepalstat/dashboard.html?indicator_id=${indicatorId}&lang=es`;
}

/**
 * Rows -> per-country series for ONE slice. `pick` maps a dimension-name
 * substring (case-insensitive) to the exact member name to keep. Every
 * dimension other than country and year must be pinned by `pick`, or the
 * slice is ambiguous and an empty map is returned (never a mixed series).
 */
export function seriesFromCepalRows(
  dims: CepalDimension[],
  rows: CepalRow[],
  pick: Record<string, string>,
  opts: { maxYear?: number } = {},
): Map<string, SeriesPoint[]> {
  const maxYear = opts.maxYear ?? new Date().getUTCFullYear();
  let yearKey: string | null = null;
  const yearById = new Map<number, number>();
  const filters: Array<{ key: string; memberId: number }> = [];
  for (const dim of dims) {
    const name = String(dim.name ?? "");
    if (/^años/i.test(name)) {
      yearKey = `dim_${dim.id}`;
      for (const m of dim.members ?? []) {
        const y = parseInt(String(m.name), 10);
        if (Number.isFinite(y)) yearById.set(Number(m.id), y);
      }
      continue;
    }
    if (/^país/i.test(name)) continue;
    const want = Object.entries(pick).find(([sub]) =>
      name.toLowerCase().includes(sub.toLowerCase()))?.[1];
    const member = want
      ? (dim.members ?? []).find((m) => String(m.name ?? "").trim() === want)
      : undefined;
    if (!member) return new Map();
    filters.push({ key: `dim_${dim.id}`, memberId: Number(member.id) });
  }
  if (!yearKey || !yearById.size) return new Map();

  const raw = new Map<string, Array<{ year: number; value: number | null }>>();
  for (const r of rows) {
    const iso = typeof r.iso3 === "string" ? r.iso3.toUpperCase() : "";
    if (!OUR.has(iso)) continue;
    if (filters.some((f) => Number(r[f.key]) !== f.memberId)) continue;
    const year = yearById.get(Number(r[yearKey]));
    if (year == null || year < YEAR_FLOOR || year > maxYear) continue;
    if (r.value == null || r.value === "") continue;
    const v = Number(r.value);
    if (!Number.isFinite(v)) continue;
    const arr = raw.get(iso) ?? [];
    // CEPALSTAT serialises float32 (42.900001525878906); 2 decimals is the
    // published precision, not a transformation of the figure.
    arr.push({ year, value: Math.round(v * 100) / 100 });
    raw.set(iso, arr);
  }
  const out = new Map<string, SeriesPoint[]>();
  for (const [iso, arr] of raw) {
    const s = toSeries(arr);
    if (s.length) out.set(iso, s);
  }
  return out;
}

/** Women minus men, only for years both publish in the same country. */
export function gapSeries(
  women: Map<string, SeriesPoint[]>,
  men: Map<string, SeriesPoint[]>,
): Map<string, SeriesPoint[]> {
  const out = new Map<string, SeriesPoint[]>();
  for (const [iso, ws] of women) {
    const mByYear = new Map((men.get(iso) ?? []).map((p) => [p.year, p.value]));
    const s: SeriesPoint[] = [];
    for (const p of ws) {
      const m = mByYear.get(p.year);
      if (m == null) continue;
      s.push({ year: p.year, value: Math.round((p.value - m) * 100) / 100 });
    }
    if (s.length) out.set(iso, s);
  }
  return out;
}

/**
 * Keep countries with >= minPoints points whose latest year is within the
 * vintage rule. Dropping, never filling.
 */
export function applyFloors(
  byCountry: Map<string, SeriesPoint[]>,
  opts: { currentYear: number; minPoints?: number; allowStale?: boolean },
): Map<string, SeriesPoint[]> {
  const minPoints = opts.minPoints ?? 2;
  const oldest = opts.currentYear - STALE_AFTER_YEARS;
  const out = new Map<string, SeriesPoint[]>();
  for (const [iso, s] of byCountry) {
    if (s.length < minPoints) continue;
    if (!opts.allowStale && s[s.length - 1].year < oldest) continue;
    out.set(iso, s);
  }
  return out;
}

type Kind =
  | { type: "slice"; pick: Record<string, string> }
  | { type: "gap"; women: Record<string, string>; men: Record<string, string> };

interface TimeUsePick {
  cepalId: number;
  kind: Kind;
  spec: Omit<IndicatorSpec, "source_url">;
}

export const TIME_USE_PICKS: TimeUsePick[] = [
  {
    cepalId: 5531,
    kind: { type: "slice", pick: { sexo: "Mujeres", "área geográfica": "Nacional" } },
    spec: {
      id: "cepal_inactivas_cuidado_mujeres",
      label_es:
        "Mujeres de 15 a 64 años fuera del mercado laboral con dedicación exclusiva al trabajo doméstico y de cuidado no remunerado",
      label_en:
        "Women aged 15 to 64 outside the labour market due to exclusive dedication to unpaid domestic and care work",
      unit: "% de mujeres de 15 a 64 años fuera de la fuerza laboral",
      good_direction: "down",
      pillars: ["cohesion-social-inclusion", "trabajo-economia"],
      source_key: "ECLAC",
      source_name: "CEPALSTAT · OIG, encuestas de hogares (BADEHOG)",
      citation_prefix: "cepal-inactcuidado",
    },
  },
  {
    cepalId: 3201,
    kind: { type: "slice", pick: { sexo: "Mujer" } },
    spec: {
      id: "cepal_tiempo_no_remunerado_mujeres_pct",
      label_es:
        "Proporción del tiempo diario de las mujeres dedicado al trabajo doméstico y de cuidado no remunerado (ODS 5.4.1)",
      label_en:
        "Share of women's daily time spent on unpaid domestic and care work (SDG 5.4.1)",
      unit: "% del día (24 h)",
      good_direction: "down",
      pillars: ["cohesion-social-inclusion"],
      source_key: "ECLAC",
      source_name: "CEPALSTAT · OIG, encuestas de uso del tiempo",
      citation_prefix: "cepal-tnrprop",
    },
  },
  {
    cepalId: 2640,
    kind: { type: "gap", women: { sexo: "Mujeres" }, men: { sexo: "Hombres" } },
    spec: {
      id: "cepal_brecha_tiempo_no_remunerado",
      label_es:
        "Brecha de género en trabajo no remunerado, horas semanales de mujeres menos hombres (derivada)",
      label_en:
        "Gender gap in unpaid work, weekly hours women minus men (derived)",
      unit: "horas semanales",
      good_direction: "down",
      pillars: ["cohesion-social-inclusion"],
      source_key: "ECLAC",
      source_name: "CEPALSTAT · OIG, encuestas de uso del tiempo",
      citation_prefix: "cepal-tnrbrecha",
    },
  },
];

/** Pure: one indicator's dims+rows -> country series after both floors. */
export function buildTimeUseSeries(
  pick: TimeUsePick,
  dims: CepalDimension[],
  rows: CepalRow[],
  opts: { currentYear: number; allowStale?: boolean },
): Map<string, SeriesPoint[]> {
  const base = { maxYear: opts.currentYear };
  const series = pick.kind.type === "slice"
    ? seriesFromCepalRows(dims, rows, pick.kind.pick, base)
    : gapSeries(
      seriesFromCepalRows(dims, rows, pick.kind.women, base),
      seriesFromCepalRows(dims, rows, pick.kind.men, base),
    );
  return applyFloors(series, {
    currentYear: opts.currentYear,
    minPoints: pick.spec.minPoints ?? 2,
    allowStale: opts.allowStale,
  });
}

export const adapterCepalTimeUse: Adapter = {
  name: "CEPALSTAT time use and unpaid care (OIG)",
  run: async () => {
    const out: IndicatorData[] = [];
    const currentYear = new Date().getUTCFullYear();
    const allowStale = process.env.CEPAL_TIME_USE_ALLOW_STALE === "1";
    for (const pick of TIME_USE_PICKS) {
      const dims = await fetchJson<{ body?: { dimensions?: CepalDimension[] } }>(
        `${CEPALSTAT_API}/indicator/${pick.cepalId}/dimensions?lang=es&format=json`,
        { timeoutMs: 45_000 },
      );
      const dimList = dims?.body?.dimensions;
      if (!dimList?.length) {
        console.warn(`  [CEPAL time-use] ${pick.cepalId}: no dimensions · skipped`);
        continue;
      }
      const data = await fetchJson<{ body?: { data?: CepalRow[] } }>(
        `${CEPALSTAT_API}/indicator/${pick.cepalId}/data?lang=es&format=json`,
        { timeoutMs: 90_000 },
      );
      const rows = data?.body?.data;
      if (!rows?.length) {
        console.warn(`  [CEPAL time-use] ${pick.cepalId}: no data rows · skipped`);
        continue;
      }
      const byCountry = buildTimeUseSeries(pick, dimList, rows, { currentYear, allowStale });
      if (byCountry.size < COUNTRY_FLOOR) {
        console.warn(
          `  [CEPAL time-use] ${pick.cepalId} ${pick.spec.id}: ${byCountry.size} geos within the vintage rule (< ${COUNTRY_FLOOR}) · skipped`,
        );
        continue;
      }
      out.push({
        spec: { ...pick.spec, source_url: () => cepalTimeUseUrl(pick.cepalId) },
        byCountry,
      });
    }
    return out;
  },
};
