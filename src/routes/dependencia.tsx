import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useLang, useT } from "@/i18n/I18nProvider";
import { TopNav } from "@/components/TopNav";
import { countryName } from "@/lib/localize-geo";

/**
 * /dependencia — trade-dependency lens.
 *
 * Decomposes each LatAm country's goods trade into five blocs (US, China,
 * EU-27, intra-LatAm, Rest of World) from real UN Comtrade data baked by
 * scripts/bake-dependency.ts. The signature view is a US-vs-China alignment
 * scatter that makes the region's geopolitical split visible at a glance;
 * complemented by a sortable stacked-share ranking, a partner-concentration
 * (HHI) read, and per-country detail. Sovereignty-first framing: who does each
 * economy depend on, and how diversified is it?
 *
 * Data is static (baked); the SPA never calls Comtrade at runtime.
 */

type Lang = "es" | "en" | "pt";
type Flow = "exports" | "imports";

interface Bloc {
  us: number;
  cn: number;
  eu: number;
  lac: number;
  row: number;
  hhi: number;
  top: number;
}
interface Rec {
  iso3: string;
  coverage: boolean;
  year_exports: number | null;
  year_imports: number | null;
  exports: Bloc | null;
  imports: Bloc | null;
}
interface IndexFile {
  generated_at: string;
  source: string;
  method: string;
  countries_covered: number;
  countries_total: number;
  records: Rec[];
}

// Five trade blocs = a categorical set → --series-* (distinct hues), keeping
// Rest-of-World neutral grey. Intra-LatAm reads green (the sovereign bloc).
const BLOCS = [
  { key: "us", color: "var(--series-1)" },
  { key: "cn", color: "var(--series-6)" },
  { key: "eu", color: "var(--series-4)" },
  { key: "lac", color: "var(--series-2)" },
  { key: "row", color: "var(--ink-3)" },
] as const;

// ISO3 → M49 (UN Comtrade reporter code) for deep-linking each figure to its
// exact Comtrade record (never a generic landing).
const M49: Record<string, number> = {
  ARG: 32, BOL: 68, BRA: 76, CHL: 152, COL: 170, CRI: 188, CUB: 192, DOM: 214,
  ECU: 218, SLV: 222, GTM: 320, HND: 340, MEX: 484, NIC: 558, PAN: 591,
  PRY: 600, PER: 604, URY: 858, VEN: 862, GUY: 328, SUR: 740, BLZ: 84,
  HTI: 332, JAM: 388, TTO: 780,
};

export function DependenciaPage() {
  const t = useT();
  const { lang } = useLang() as { lang: Lang };
  const [data, setData] = useState<IndexFile | null>(null);
  const [flow, setFlow] = useState<Flow>("exports");
  const [sort, setSort] = useState<"conc" | "us" | "cn" | "lac">("us");
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/data/dependency/_index.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d: IndexFile) => alive && setData(d))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const covered = useMemo(
    () => (data?.records ?? []).filter((r) => r.coverage && r[flow]),
    [data, flow],
  );
  const missing = useMemo(
    () => (data?.records ?? []).filter((r) => !r.coverage),
    [data],
  );

  const sorted = useMemo(() => {
    const rows = [...covered];
    rows.sort((a, b) => {
      const ba = a[flow]!, bb = b[flow]!;
      if (sort === "conc") return bb.hhi - ba.hhi;
      return (bb[sort] as number) - (ba[sort] as number);
    });
    return rows;
  }, [covered, flow, sort]);

  if (!data) {
    return (
      <div className="flex flex-col flex-1 min-h-0">
        <TopNav crumb={t("routes-dependencia.crumb")} />
        <main className="max-w-[1100px] mx-auto px-6 py-10 w-full">
          <div className="text-[var(--ink-3)] text-sm">…</div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <TopNav crumb={t("routes-dependencia.crumb")} />
      <main className="max-w-[1100px] mx-auto px-6 py-10 pb-24 w-full">
        <header className="max-w-3xl">
          <h1 className="text-3xl md:text-4xl font-medium tracking-tight mb-4">{t("routes-dependencia.title")}</h1>
          <p className="text-[15px] text-[var(--ink-2)] leading-relaxed">{t("routes-dependencia.lede")}</p>
        </header>

        {/* Flow toggle */}
        <div className="mt-8 flex items-center gap-2">
          {(["exports", "imports"] as Flow[]).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFlow(f)}
              aria-pressed={flow === f}
              className={`font-mono text-[11px] tracking-[0.08em] uppercase px-3 py-1.5 rounded-[2px] border transition-colors ${
                flow === f
                  ? "border-[var(--accent)] text-[var(--accent)] bg-[var(--paper-2)]"
                  : "border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]"
              }`}
            >
              {t(`routes-dependencia.${f}`)}
            </button>
          ))}
        </div>

        {/* Alignment scatter */}
        <section className="mt-10">
          <h2 className="text-lg font-medium tracking-tight mb-1">{t("routes-dependencia.scatter_title")}</h2>
          <p className="text-xs text-[var(--ink-3)] max-w-2xl mb-4 leading-relaxed">{t("routes-dependencia.scatter_hint")}</p>
          <AlignmentScatter
            rows={sorted}
            flow={flow}
            selected={selected}
            onSelect={(iso) => setSelected((s) => (s === iso ? null : iso))}
          />
        </section>

        {/* Ranking with stacked bars */}
        <section className="mt-12">
          <div className="flex flex-wrap items-baseline justify-between gap-3 mb-3">
            <h2 className="text-lg font-medium tracking-tight">{t("routes-dependencia.ranking")}</h2>
            <div className="flex items-center gap-2 text-[11px]">
              <span className="kicker text-[var(--ink-3)]">{t("routes-dependencia.sort_by")}</span>
              {(
                [
                  ["us", t("routes-dependencia.sort_us")],
                  ["cn", t("routes-dependencia.sort_cn")],
                  ["lac", t("routes-dependencia.sort_lac")],
                  ["conc", t("routes-dependencia.sort_conc")],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setSort(k)}
                  aria-pressed={sort === k}
                  className={`font-mono tracking-[0.04em] px-2 py-1 rounded-[2px] border transition-colors ${
                    sort === k
                      ? "border-[var(--accent)] text-[var(--accent)]"
                      : "border-[var(--hairline)] text-[var(--ink-3)] hover:text-[var(--ink)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* legend */}
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 mb-3 text-[11px] text-[var(--ink-3)]">
            {BLOCS.map((b) => (
              <span key={b.key} className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[1px]" style={{ background: b.color }} />
                {t(`routes-dependencia.bloc_${b.key}`)}
              </span>
            ))}
          </div>

          <ol className="flex flex-col">
            {sorted.map((r) => {
              const b = r[flow]!;
              const isSel = selected === r.iso3;
              return (
                <li key={r.iso3}>
                  <button
                    type="button"
                    onClick={() => setSelected(isSel ? null : r.iso3)}
                    aria-expanded={isSel}
                    className={`w-full text-left grid grid-cols-[8.5rem_1fr_4rem] items-center gap-3 py-2 border-b border-[var(--hairline)] transition-colors hover:bg-[var(--paper-2)] ${
                      isSel ? "bg-[var(--paper-2)]" : ""
                    }`}
                  >
                    <span className="text-[13px] text-[var(--ink)] truncate">{countryName(r.iso3, lang)}</span>
                    <span className="flex h-3.5 rounded-[1px] overflow-hidden bg-[var(--hairline)]">
                      {BLOCS.map((bl) => {
                        const w = b[bl.key as keyof Bloc] as number;
                        if (w <= 0) return null;
                        return (
                          <span
                            key={bl.key}
                            style={{ width: `${w}%`, background: bl.color }}
                            title={`${t(`routes-dependencia.bloc_${bl.key}`)} ${w}%`}
                          />
                        );
                      })}
                    </span>
                    <span className="font-mono text-[12px] text-[var(--ink-3)] tabular-nums text-right">
                      {sort === "conc" ? b.hhi.toFixed(2) : `${(b[sort] as number).toFixed(0)}%`}
                    </span>
                  </button>

                  {isSel ? <CountryDetail rec={r} flow={flow} /> : null}
                </li>
              );
            })}
          </ol>
        </section>

        {/* Missing-data note */}
        {missing.length > 0 ? (
          <p className="text-[11px] text-[var(--ink-3)] mt-4">
            {t("routes-dependencia.no_data")}{" "}
            {missing.map((m) => countryName(m.iso3, lang)).join(", ")}.
          </p>
        ) : null}

        {/* Method */}
        <footer className="mt-12 border-t border-[var(--hairline)] pt-6 max-w-3xl">
          <p className="text-[11px] text-[var(--ink-3)] leading-relaxed">{t("routes-dependencia.method")}</p>
          <p className="text-[11px] text-[var(--ink-3)] mt-1">
            {t("routes-dependencia.coverage_note", {
              covered: data.countries_covered,
              total: data.countries_total,
            })}{" "}
            {t("routes-dependencia.conc_help")}
          </p>
          <Link
            to="/soberania-computo"
            className="inline-block mt-3 font-mono text-[10px] tracking-[0.12em] uppercase text-[var(--accent)] hover:text-[var(--ink)] transition-colors"
          >
            {t("routes-dependencia.see_sov")} →
          </Link>
        </footer>
      </main>
    </div>
  );
}

function AlignmentScatter({
  rows,
  flow,
  selected,
  onSelect,
}: {
  rows: Rec[];
  flow: Flow;
  selected: string | null;
  onSelect: (iso: string) => void;
}) {
  const t = useT();
  const W = 640, H = 460, P = 44;
  // Axis max: round up to a sensible cap based on data.
  const maxV = Math.max(
    50,
    ...rows.flatMap((r) => [r[flow]!.us, r[flow]!.cn]),
  );
  const cap = Math.ceil(maxV / 10) * 10;
  const x = (v: number) => P + (v / cap) * (W - 2 * P);
  const y = (v: number) => H - P - (v / cap) * (H - 2 * P);
  const ticks = Array.from({ length: cap / 10 + 1 }, (_, i) => i * 10);

  return (
    <div className="border border-[var(--hairline)] rounded-[2px] p-2 overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full min-w-[520px]" role="img" aria-label={t("routes-dependencia.scatter_title")}>
        {/* grid + ticks */}
        {ticks.map((t) => (
          <g key={t}>
            <line x1={x(t)} y1={P} x2={x(t)} y2={H - P} stroke="var(--hairline)" strokeWidth={0.5} />
            <line x1={P} y1={y(t)} x2={W - P} y2={y(t)} stroke="var(--hairline)" strokeWidth={0.5} />
            <text x={x(t)} y={H - P + 14} textAnchor="middle" className="fill-[var(--ink-3)]" fontSize={9} fontFamily="monospace">
              {t}
            </text>
            <text x={P - 6} y={y(t) + 3} textAnchor="end" className="fill-[var(--ink-3)]" fontSize={9} fontFamily="monospace">
              {t}
            </text>
          </g>
        ))}
        {/* axis labels */}
        <text x={W / 2} y={H - 6} textAnchor="middle" className="fill-[var(--ink-2)]" fontSize={11}>
          {t("routes-dependencia.axis_us")}
        </text>
        <text x={12} y={H / 2} textAnchor="middle" className="fill-[var(--ink-2)]" fontSize={11} transform={`rotate(-90 12 ${H / 2})`}>
          {t("routes-dependencia.axis_cn")}
        </text>
        {/* points */}
        {rows.map((r) => {
          const b = r[flow]!;
          const sel = selected === r.iso3;
          return (
            <g key={r.iso3} className="cursor-pointer" onClick={() => onSelect(r.iso3)}>
              <circle
                cx={x(b.us)}
                cy={y(b.cn)}
                r={sel ? 6 : 4}
                fill={sel ? "var(--accent)" : "var(--ink-2)"}
                fillOpacity={sel ? 1 : 0.75}
              />
              <text
                x={x(b.us) + 7}
                y={y(b.cn) + 3}
                fontSize={9}
                fontFamily="monospace"
                className={sel ? "fill-[var(--accent)]" : "fill-[var(--ink-3)]"}
              >
                {r.iso3}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function CountryDetail({ rec, flow }: { rec: Rec; flow: Flow }) {
  const t = useT();
  const b = rec[flow]!;
  const year = flow === "exports" ? rec.year_exports : rec.year_imports;
  return (
    <div className="px-3 py-4 bg-[var(--paper)] border-b border-[var(--hairline)]">
      <div className="flex flex-wrap gap-x-6 gap-y-3 text-[12px]">
        {BLOCS.map((bl) => (
          <div key={bl.key} className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-[1px]" style={{ background: bl.color }} />
            <span className="text-[var(--ink-3)]">{t(`routes-dependencia.bloc_${bl.key}`)}</span>
            <span className="font-mono text-[var(--ink)] tabular-nums">{(b[bl.key as keyof Bloc] as number).toFixed(1)}%</span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2 mt-3 text-[12px] border-t border-[var(--hairline)] pt-3">
        <span className="text-[var(--ink-3)]">
          {t("routes-dependencia.concentration")} <span className="font-mono text-[var(--ink)]">{b.hhi.toFixed(3)}</span>
        </span>
        <span className="text-[var(--ink-3)]">
          {t("routes-dependencia.top_partner")} <span className="font-mono text-[var(--ink)]">{b.top.toFixed(1)}%</span>
        </span>
        <span className="text-[var(--ink-3)]">
          {t("routes-dependencia.year")} <span className="font-mono text-[var(--ink)]">{year ?? "—"}</span>
        </span>
        <a
          href={`https://comtradeplus.un.org/TradeFlow?Reporter=${M49[rec.iso3] ?? ""}&Partners=all&Flows=${flow === "exports" ? "X" : "M"}&Period=${year ?? ""}`}
          target="_blank"
          rel="noreferrer"
          className="font-mono text-[var(--accent)] hover:text-[var(--ink)] transition-colors"
        >
          UN Comtrade ↗
        </a>
      </div>
    </div>
  );
}
