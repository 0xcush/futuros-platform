import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { COUNTRIES, type Geography } from "@/data/geographies";
import { CountryChipPicker } from "@/components/compare/CountryChipPicker";
import { CompareTable } from "@/components/compare/CompareTable";
import { CompareRadar } from "@/components/compare/CompareRadar";
import { ComparisonExportButton } from "@/components/export/ComparisonExportButton";
import {
  medianOf,
  rankRow,
  type CompareGrid,
  type CompareScale,
  type Direction,
  type MedianCell,
  type RankGrid,
} from "@/components/compare/compare-model";
import {
  loadTrendsBundle,
  latestPoint,
  TREND_ISO_ROSTER,
  TREND_PARAM_SLUGS,
  type TrendBundle,
} from "@/lib/trends-bundle";
import { getPillar } from "@/lib/scores-data";
import { useT } from "@/i18n/I18nProvider";

// The 10 ejes and the 25 economies come from the canonical registries via
// trends-bundle — this route used to hardcode both lists, which
// is how it ended up with its own English labels for them.
const PARAM_SLUGS = TREND_PARAM_SLUGS;
const ALL_ISO = TREND_ISO_ROSTER;

type View = "table" | "radar";

interface Search {
  countries?: string;
  view?: View;
  scale?: CompareScale;
  region?: string;
  size?: "all" | "top5" | "small";
  regime?: "all" | "liberal" | "electoral" | "hybrid" | "autocratic";
  median?: "1" | "0";
}

const SIZE_FILTERS: Record<NonNullable<Search["size"]>, (c: Geography) => boolean> = {
  all: () => true,
  top5: (c) => ["BRA", "MEX", "ARG", "COL", "CHL"].includes(c.iso3),
  small: (c) => c.population < 5_000_000,
};

// V-Dem regime classification — coarse, hand-curated from Regimes of the World v15.
// Used purely as a filter convenience; ground truth lives in /governance corpus.
const REGIME: Record<string, "liberal" | "electoral" | "hybrid" | "autocratic"> = {
  CHL: "liberal", URY: "liberal", CRI: "liberal", JAM: "liberal",
  BRA: "electoral", ARG: "electoral", COL: "electoral", DOM: "electoral",
  PAN: "electoral", PER: "electoral", PRY: "electoral", ECU: "electoral",
  MEX: "electoral", BLZ: "electoral", GUY: "electoral", SUR: "electoral",
  TTO: "electoral",
  BOL: "hybrid", HND: "hybrid", GTM: "hybrid", SLV: "hybrid", HTI: "hybrid",
  CUB: "autocratic", VEN: "autocratic", NIC: "autocratic",
};

/** Good direction as the ingested series declares it — not a second hand-kept copy. */
function directionOf(bundle: TrendBundle | null, param: string): Direction {
  if (!bundle) return "up";
  for (const iso of ALL_ISO) {
    const d = bundle[param]?.[iso]?.good_direction;
    if (d) return d;
  }
  return "up";
}

export function CompararPage() {
  const t = useT();
  const search = useSearch({ strict: false }) as Search;
  const navigate = useNavigate();

  const PARAM_UNITS = useMemo<Record<string, string>>(() => ({
    salud: t("routes-comparar.unit_years"),
    educacion: t("routes-comparar.unit_pct_gdp"),
    "trabajo-economia": "USD",
    seguridad: "/100k",
    "justicia-estado-derecho": "z-score",
    "medio-ambiente-clima": "tCO2e p.c.",
    infraestructura: "%",
    "innovacion-soberania-tecnologica": t("routes-comparar.unit_pct_gdp"),
    "cohesion-social-inclusion": "Gini",
    "gobernanza-democratica": "z-score",
  }), [t]);

  const setSearch = (patch: Partial<Search>) => {
    navigate({
      to: "/comparar",
      search: { ...search, ...patch },
      replace: true,
    });
  };

  const selected = useMemo(() => {
    const raw = (search.countries ?? "cl,ar,uy").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
    // Accept iso2 OR iso3, normalize to iso3.
    return Array.from(new Set(raw.map((code) => {
      const found = COUNTRIES.find((c) => c.iso2 === code || c.iso3 === code);
      return found?.iso3 ?? null;
    }).filter((x): x is string => !!x))).slice(0, 8);
  }, [search.countries]);

  const view: View = search.view === "radar" ? "radar" : "table";
  // The índice is the default scale: it is the only one on which a country can be
  // read across ejes, which is the comparison the platform is for. The
  // primary observation stays one click — and one hover — away.
  const scale: CompareScale = search.scale === "value" ? "value" : "index";
  const region = search.region ?? "all";
  const size = search.size ?? "all";
  const regime = search.regime ?? "all";
  // A single country is a legitimate comparison — against the region — so the
  // regional row is not optional there.
  const showMedian = search.median !== "0" || selected.length < 2;

  // Apply filters to the chip picker pool. Filters narrow what the user can
  // select; they don't drop already-selected countries to avoid surprise.
  const filteredCountries = useMemo(() => {
    return COUNTRIES.filter((c) => {
      if (region !== "all" && c.region !== region) return false;
      if (!SIZE_FILTERS[size]?.(c)) return false;
      if (regime !== "all" && REGIME[c.iso3] !== regime) return false;
      return true;
    });
  }, [region, size, regime]);

  const setSelected = (next: string[]) => {
    const codes = next.map((iso) => iso.toLowerCase()).join(",");
    setSearch({ countries: codes });
  };

  const [bundle, setBundle] = useState<TrendBundle | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadTrendsBundle().then((b) => { if (!cancelled) setBundle(b); });
    return () => { cancelled = true; };
  }, []);

  // The índice comes from the score index already in memory at bootstrap, so the
  // default view paints immediately; only the raw-value scale waits on the 239
  // series files.
  const ready = scale === "index" || bundle != null;

  const directions = useMemo<Record<string, Direction>>(() => {
    const out: Record<string, Direction> = {};
    for (const p of PARAM_SLUGS) out[p] = directionOf(bundle, p);
    return out;
  }, [bundle]);

  // The latest observation per (eje, country), with the year it refers to.
  const values = useMemo<CompareGrid>(() => {
    const out: CompareGrid = {};
    for (const p of PARAM_SLUGS) {
      out[p] = {};
      for (const iso of ALL_ISO) {
        const pt = latestPoint(bundle?.[p]?.[iso]);
        out[p][iso] = { value: pt ? pt.value : null, year: pt ? pt.year : null };
      }
    }
    return out;
  }, [bundle]);

  // The same tuples on the platform's 0–100 goalpost index (public/data/scores.json).
  // Direction-aware by construction, so every row reads "higher is better".
  const scores = useMemo<CompareGrid>(() => {
    const out: CompareGrid = {};
    for (const p of PARAM_SLUGS) {
      out[p] = {};
      for (const iso of ALL_ISO) {
        const pillar = getPillar(iso, p);
        const last = pillar?.series?.[pillar.series.length - 1];
        out[p][iso] = { value: pillar ? pillar.latest : null, year: last ? last.year : null };
      }
    }
    return out;
  }, []);

  const active = scale === "index" ? scores : values;

  const medians = useMemo<Record<string, MedianCell>>(() => {
    const out: Record<string, MedianCell> = {};
    for (const p of PARAM_SLUGS) out[p] = medianOf(active[p], ALL_ISO);
    return out;
  }, [active]);

  const ranks = useMemo<RankGrid>(() => {
    const out: RankGrid = {};
    // On the índice the direction is already baked in (higher = better).
    for (const p of PARAM_SLUGS) {
      out[p] = rankRow(active[p], ALL_ISO, scale === "index" ? "up" : directions[p]);
    }
    return out;
  }, [active, scale, directions]);

  // Radar geometry, 0..1 per axis. On the índice that is simply score/100 — a
  // published scale with a fixed meaning. On raw values it can only be a min–max
  // stretch across the roster, which pins the regional worst at 0; the radar says
  // so rather than letting the shape imply an absolute reading.
  const normalized = useMemo(() => {
    const perIso: Record<string, Record<string, number | null>> = {};
    const med: Record<string, number | null> = {};
    for (const p of PARAM_SLUGS) {
      perIso[p] = {};
      if (scale === "index") {
        for (const iso of ALL_ISO) {
          const v = scores[p]?.[iso]?.value;
          perIso[p][iso] = v == null ? null : v / 100;
        }
        const m = medians[p]?.value;
        med[p] = m == null ? null : m / 100;
        continue;
      }
      const vs = ALL_ISO
        .map((iso) => values[p]?.[iso]?.value)
        .filter((v): v is number => v != null && Number.isFinite(v));
      const min = Math.min(...vs);
      const max = Math.max(...vs);
      const gd = directions[p];
      for (const iso of ALL_ISO) {
        const v = values[p]?.[iso]?.value;
        if (v == null || !vs.length || max === min) { perIso[p][iso] = null; continue; }
        const t01 = (v - min) / (max - min);
        perIso[p][iso] = gd === "down" ? 1 - t01 : t01;
      }
      const m = medians[p]?.value;
      med[p] = m == null || !vs.length || max === min
        ? null
        : gd === "down" ? 1 - (m - min) / (max - min) : (m - min) / (max - min);
    }
    return { perIso, median: med };
  }, [scale, values, scores, medians, directions]);

  return (
    <PageShell crumb={t("nav.comparar")} title={t("routes-comparar.page_title")} width="wide">
      <p className="text-[var(--ink-3)] text-sm mb-6 max-w-[720px]">
        {t("routes-comparar.intro")}
      </p>

      {/* Mobile: one label/select grid so every select starts at the same x;
          sm+: the original inline row (FilterChip and the toggle group are
          `contents` on mobile / `sm:flex` above it). */}
      <div className="grid grid-cols-[max-content_minmax(0,1fr)] items-center gap-x-3 gap-y-2 sm:flex sm:flex-wrap sm:items-start sm:gap-3 mb-6">
        <FilterChip label={t("routes-comparar.filter_region_label")} value={region} onChange={(v) => setSearch({ region: v })} options={[
          { value: "all", label: t("routes-comparar.opt_all_fem") },
          { value: "andina", label: t("routes-comparar.region_andina") },
          { value: "brasil", label: t("routes-comparar.region_brasil") },
          { value: "caribe", label: t("routes-comparar.region_caribe") },
          { value: "centroamerica", label: t("routes-comparar.region_centroamerica") },
          { value: "cono-sur", label: t("routes-comparar.region_cono_sur") },
          { value: "mexico", label: t("routes-comparar.region_mexico") },
        ]} />
        <FilterChip label={t("routes-comparar.filter_size_label")} value={size} onChange={(v) => setSearch({ size: v as Search["size"] })} options={[
          { value: "all", label: t("routes-comparar.opt_all_masc") },
          { value: "top5", label: t("routes-comparar.size_top5") },
          { value: "small", label: t("routes-comparar.size_small") },
        ]} />
        <FilterChip label={t("routes-comparar.filter_regime_label")} value={regime} onChange={(v) => setSearch({ regime: v as Search["regime"] })} options={[
          { value: "all", label: t("routes-comparar.opt_all_masc") },
          { value: "liberal", label: t("routes-comparar.regime_liberal") },
          { value: "electoral", label: t("routes-comparar.regime_electoral") },
          { value: "hybrid", label: t("routes-comparar.regime_hybrid") },
          { value: "autocratic", label: t("routes-comparar.regime_autocratic") },
        ]} />
        <div className="col-span-2 flex flex-wrap items-start gap-3 pt-1 sm:contents">
          <ScaleToggle scale={scale} onChange={(s) => setSearch({ scale: s })} />
          <ViewToggle view={view} onChange={(v) => setSearch({ view: v })} />
          <MedianToggle
            on={showMedian}
            locked={selected.length < 2}
            onChange={(v) => setSearch({ median: v ? "1" : "0" })}
          />
          {selected.length >= 1 && ready && (
            <ComparisonExportButton
              isoList={selected}
              paramSlugs={PARAM_SLUGS}
              scale={scale}
              paramUnits={PARAM_UNITS}
              directions={directions}
              values={values}
              scores={scores}
              includeMedian={showMedian}
              medians={medians}
            />
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-6 items-start">
        <CountryChipPicker
          selected={filteredCountries.length > 0 ? selected.filter((iso) => filteredCountries.some((c) => c.iso3 === iso)) : selected}
          onChange={setSelected}
          max={8}
        />

        <section>
          {selected.length < 1 ? (
            <div className="border-2 border-[var(--hairline)] bg-[var(--paper)] p-8 text-center">
              <p className="text-[var(--ink-3)] text-sm">{t("routes-comparar.empty_select_min")}</p>
            </div>
          ) : !ready ? (
            <div className="border-2 border-[var(--hairline)] bg-[var(--paper)] p-8 text-center text-xs font-mono text-[var(--ink-3)]">
              {t("routes-comparar.loading_series")}
            </div>
          ) : view === "table" ? (
            <CompareTable
              isoList={selected}
              paramSlugs={PARAM_SLUGS}
              scale={scale}
              paramUnits={PARAM_UNITS}
              directions={directions}
              values={values}
              scores={scores}
              ranks={ranks}
              includeMedian={showMedian}
              medians={medians}
            />
          ) : (
            <CompareRadar
              isoList={selected}
              paramSlugs={PARAM_SLUGS}
              scale={scale}
              normalized={normalized.perIso}
              includeMedian={showMedian}
              latamMedianNormalized={normalized.median}
            />
          )}
        </section>
      </div>
    </PageShell>
  );
}

function FilterChip({
  label, value, onChange, options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="contents sm:flex sm:items-baseline sm:gap-2">
      <span className="text-[10px] font-mono uppercase tracking-widest text-[var(--ink-3)]">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full sm:w-auto text-xs font-mono bg-transparent border border-[var(--hairline)] rounded-[2px] px-2 py-1 focus:outline-none focus:border-[var(--accent)]"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </label>
  );
}

function ViewToggle({ view, onChange }: { view: View; onChange: (v: View) => void }) {
  const t = useT();
  return (
    <div className="flex">
      {(["table", "radar"] as View[]).map((v) => (
        <button
          key={v}
          onClick={() => onChange(v)}
          className={`text-xs font-mono px-3 py-1 border-2 ${
            view === v
              ? "bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]"
              : "text-[var(--ink-3)] border-[var(--hairline)] hover:text-[var(--ink)]"
          }`}
        >
          {v === "table" ? t("routes-comparar.view_table") : t("routes-comparar.view_radar")}
        </button>
      ))}
    </div>
  );
}

/** Índice 0–100 (comparable across ejes) vs the primary observation in its own unit. */
function ScaleToggle({ scale, onChange }: { scale: CompareScale; onChange: (s: CompareScale) => void }) {
  const t = useT();
  return (
    <div className="flex">
      {(["index", "value"] as CompareScale[]).map((s) => (
        <button
          key={s}
          onClick={() => onChange(s)}
          title={s === "index" ? t("routes-comparar.scale_index_title") : t("routes-comparar.scale_value_title")}
          className={`text-xs font-mono px-3 py-1 border-2 ${
            scale === s
              ? "bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]"
              : "text-[var(--ink-3)] border-[var(--hairline)] hover:text-[var(--ink)]"
          }`}
        >
          {s === "index" ? t("routes-comparar.scale_index") : t("routes-comparar.scale_value")}
        </button>
      ))}
    </div>
  );
}

function MedianToggle({
  on, locked, onChange,
}: {
  on: boolean;
  locked: boolean;
  onChange: (v: boolean) => void;
}) {
  const t = useT();
  return (
    <button
      onClick={() => { if (!locked) onChange(!on); }}
      disabled={locked}
      title={locked ? t("routes-comparar.median_locked_title") : undefined}
      className={`text-xs font-mono px-3 py-1 border-2 ${
        on
          ? "bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]"
          : "text-[var(--ink-3)] border-[var(--hairline)] hover:text-[var(--ink)]"
      } ${locked ? "cursor-not-allowed opacity-70" : ""}`}
    >
      {t("routes-comparar.median_toggle")} {on ? "✓" : ""}
    </button>
  );
}
