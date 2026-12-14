import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearch, Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { COUNTRIES } from "@/data/geographies";
import { PARAMETERS } from "@/data/parameters";
import { useLang, useT } from "@/i18n/I18nProvider";
import { countryName, paramName } from "@/lib/localize-geo";

/**
 * /similares — data-derived peer finder (CapIQ "find comparables" analog).
 *
 * Select an economy; the platform z-normalizes every comparable indicator across
 * the 25 countries and ranks the others by Euclidean distance in that indicator
 * space — the nearest peers aren't a hand-drawn region, they're computed from the
 * data. Optionally restrict to one pillar. Client-side over observations.json;
 * shows where each peer is most alike and most different.
 */

type Dir = "up" | "down" | "neutral";
interface MetricMeta { id: string; label: string; unit: string; dir: Dir; cat: string }
interface Cell { v: number; y: number; c: string; s: [number, number][] }
interface Dataset { countries: string[]; metrics: MetricMeta[]; data: Record<string, Record<string, Cell>> }

const NOW_YEAR = new Date().getFullYear();
const MIN_SHARED = 10;

function valueAsOf(s: [number, number][], year: number): number | null {
  let best: { v: number; y: number } | null = null;
  for (const [yy, vv] of s) if (yy <= year && (!best || yy > best.y)) best = { v: vv, y: yy };
  return best ? best.v : null;
}

export function SimilaresPage() {
  const { lang } = useLang();
  const t = useT();
  const search = useSearch({ strict: false }) as Record<string, string | undefined>;
  const navigate = useNavigate();
  const [ds, setDs] = useState<Dataset | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/data/explore/observations.json").then((r) => r.json()).then((d: Dataset) => { if (live) setDs(d); }).catch(() => {});
    return () => { live = false; };
  }, []);

  const iso = (search.c && COUNTRIES.some((c) => c.iso3 === search.c) ? search.c! : "BRA").toUpperCase();
  const pillar = search.p ?? "";
  // Latest year present in the data, capped at the current calendar year so the
  // projection tail (some series run to 2030) never enters the as-of range as if
  // it were observed. Self-heals as newer actuals are ingested.
  const dataMaxYear = useMemo(() => {
    if (!ds) return NOW_YEAR;
    let mx = 0;
    for (const mid in ds.data) for (const cc in ds.data[mid]) for (const [yy] of ds.data[mid][cc].s) if (yy > mx) mx = yy;
    return mx ? Math.min(mx, NOW_YEAR) : NOW_YEAR;
  }, [ds]);
  const asOf = useMemo(() => { const n = Number(search.asof); return Number.isFinite(n) && n > 1990 ? Math.min(n, dataMaxYear) : dataMaxYear; }, [search.asof, dataMaxYear]);

  function setP(p: Record<string, string | undefined>) {
    navigate({ to: "/similares", search: (prev: any) => ({ ...prev, ...p }), replace: true });
  }

  // z-normalized matrix: metricId -> iso -> z
  const result = useMemo(() => {
    if (!ds) return null;
    const metrics = ds.metrics.filter((m) => !pillar || m.cat === pillar);
    const z = new Map<string, Map<string, number>>();
    for (const m of metrics) {
      const raw: { iso: string; v: number }[] = [];
      for (const cc of ds.countries) { const cell = ds.data[m.id]?.[cc]; if (!cell) continue; const v = valueAsOf(cell.s, asOf); if (v != null) raw.push({ iso: cc, v }); }
      if (raw.length < MIN_SHARED) continue;
      const mean = raw.reduce((a, b) => a + b.v, 0) / raw.length;
      const sd = Math.sqrt(raw.reduce((a, b) => a + (b.v - mean) ** 2, 0) / raw.length) || 1;
      const mm = new Map<string, number>();
      for (const { iso: cc, v } of raw) mm.set(cc, (v - mean) / sd);
      z.set(m.id, mm);
    }
    const usedMetrics = [...z.keys()];
    // distance from `iso` to every other country
    const peers: { iso: string; dist: number; shared: number; contrib: { id: string; d: number }[] }[] = [];
    for (const cc of ds.countries) {
      if (cc === iso) continue;
      let sum = 0, shared = 0; const contrib: { id: string; d: number }[] = [];
      for (const mid of usedMetrics) {
        const za = z.get(mid)!.get(iso), zb = z.get(mid)!.get(cc);
        if (za == null || zb == null) continue;
        const d = (za - zb) ** 2; sum += d; shared++; contrib.push({ id: mid, d });
      }
      if (shared < MIN_SHARED) continue;
      peers.push({ iso: cc, dist: Math.sqrt(sum / shared), shared, contrib });
    }
    peers.sort((a, b) => a.dist - b.dist);
    const maxD = peers.length ? Math.max(...peers.map((p) => p.dist)) : 1;
    return { peers, maxD, nMetrics: usedMetrics.length };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ds, iso, pillar, asOf]);

  if (!ds || !result) return <PageShell crumb={t("routes-similares.crumb")} title={t("routes-similares.title")} width="wide"><p className="kicker opacity-70">…</p></PageShell>;
  const metaById = new Map(ds.metrics.map((m) => [m.id, m]));
  const sim = (d: number) => Math.max(0, Math.round((1 - d / (result.maxD || 1)) * 100));

  return (
    <PageShell crumb={`${t("routes-similares.crumb")} · ${countryName(iso, lang)}`} title={t("routes-similares.title")} width="wide">
      <p className="text-base opacity-80 max-w-[820px] mb-4">{t("routes-similares.intro")}</p>

      <div className="flex flex-wrap items-center gap-3 mb-5 pb-3 border-b border-[var(--hairline)]">
        <label className="flex items-center gap-2 text-sm"><span className="kicker">{t("routes-similares.country")}</span>
          <select value={iso} onChange={(e) => setP({ c: e.target.value })} className="bg-transparent border border-[var(--hairline)] rounded px-2 py-1 text-sm">
            {[...COUNTRIES].sort((a, b) => countryName(a.iso3, lang).localeCompare(countryName(b.iso3, lang))).map((c) => <option key={c.iso3} value={c.iso3}>{countryName(c.iso3, lang)}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm"><span className="kicker">{t("routes-similares.pillar")}</span>
          <select value={pillar} onChange={(e) => setP({ p: e.target.value || undefined })} className="bg-transparent border border-[var(--hairline)] rounded px-2 py-1 text-sm">
            <option value="">{t("routes-similares.allPillars")}</option>
            {PARAMETERS.map((p) => <option key={p.slug} value={p.slug}>{paramName(p.slug, lang)}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm"><span className="kicker">{t("routes-similares.asof")}</span>
          <input type="range" min={2014} max={dataMaxYear} value={asOf} onChange={(e) => setP({ asof: e.target.value })} className="w-24 accent-[var(--color-accent)]" />
          <span className="font-mono font-semibold">{asOf}</span>
        </label>
        <span className="kicker text-[10px] opacity-50 ml-auto">{result.nMetrics} {t("routes-similares.metrics")}</span>
      </div>

      <h3 className="kicker text-sm font-semibold mb-2">{t("routes-similares.nearest")}</h3>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {result.peers.slice(0, 10).map((p) => {
          const alike = [...p.contrib].sort((a, b) => a.d - b.d).slice(0, 3);
          const diff = [...p.contrib].sort((a, b) => b.d - a.d).slice(0, 3);
          return (
            <div key={p.iso} className="border border-[var(--hairline)] rounded-lg p-3">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="font-semibold">{countryName(p.iso, lang)}</span>
                <span className="flex items-center gap-2">
                  <span className="w-24 h-2 rounded bg-[var(--hairline)]/30 overflow-hidden inline-block"><span className="block h-full bg-[var(--color-accent)]" style={{ width: `${sim(p.dist)}%` }} /></span>
                  <span className="font-mono text-sm tabular-nums">{sim(p.dist)}<span className="opacity-50 text-xs"> {t("routes-similares.similarity")}</span></span>
                </span>
              </div>
              <div className="text-[11px] opacity-70 leading-snug">
                <span className="text-[var(--good)]">{t("routes-similares.alike")}:</span> {alike.map((a) => metaById.get(a.id)?.label).filter(Boolean).join(", ")}
              </div>
              <div className="text-[11px] opacity-70 leading-snug mt-0.5">
                <span className="text-[var(--bad)]">{t("routes-similares.diff")}:</span> {diff.map((a) => metaById.get(a.id)?.label).filter(Boolean).join(", ")}
              </div>
              <Link to="/comparar" search={{ countries: `${iso},${p.iso}` } as any} className="text-[11px] text-[var(--color-accent)] hover:underline mt-1.5 inline-block">{t("routes-similares.explore")}</Link>
            </div>
          );
        })}
      </div>

      <p className="kicker text-[10px] opacity-45 mt-8 max-w-[820px]">{t("routes-similares.note")}</p>
    </PageShell>
  );
}
