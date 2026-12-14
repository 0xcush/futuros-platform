import { useQuery } from "@tanstack/react-query";
import { Sparkline } from "@/components/charts/Sparkline";
import { useLang, useT } from "@/i18n/I18nProvider";
import { fetchSignals } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import {
  NASA_POWER_URL,
  climateForIso,
  parseNasaPowerStore,
} from "@/lib/nasa-power";

function periodToX(period: string): number {
  const n = Number(period.replace(/-/g, ""));
  return Number.isFinite(n) ? n : 0;
}

/**
 * Country climate strip — NASA POWER, plus the deterministic earth-obs alert.
 *
 * Latest t2m_c + prectotcorr_mm, sparkline of the temperature series, cite
 * the POWER source_url. Empty / unpublished HF stores do not render. The
 * "última alerta" line below it is the newest `earth_obs` signal for this
 * country's climate cell (Climate TRACE / INPE, no LLM in the path); it is
 * additive, so its absence or a failed fetch leaves the strip unchanged.
 */
export function CountryClimateStrip({ iso, className = "" }: { iso: string; className?: string }) {
  const t = useT();
  const { lang } = useLang();

  const q = useQuery({
    queryKey: ["hf", "nasa-power"],
    queryFn: async () => {
      const r = await fetch(NASA_POWER_URL);
      if (!r.ok) throw new Error(`NASA_POWER HTTP ${r.status}`);
      return parseNasaPowerStore(await r.json());
    },
    staleTime: 60 * 60_000,
    retry: false,
  });

  // Latest deterministic earth-obs signal (Climate TRACE / INPE DETER) for
  // this country's climate cell — the "última alerta" date + source. Absence
  // or a failed fetch leaves the strip exactly as before.
  const obsQ = useQuery({
    queryKey: ["signals", "medio-ambiente-clima", iso],
    queryFn: () => fetchSignals("medio-ambiente-clima", iso),
    staleTime: 60 * 60_000,
    retry: false,
  });
  const lastObs = (obsQ.data ?? [])
    .filter((s) => s.type === "earth_obs" && s.date)
    .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))[0];

  if (q.isError || !q.data) return null;
  const climate = climateForIso(q.data, iso);
  if (!climate) return null;

  const { latest, series } = climate;
  const spark = series
    .filter((o) => o.t2m_c != null)
    .map((o) => ({ year: periodToX(o.period), value: o.t2m_c as number }));

  const temp =
    latest.t2m_c != null
      ? latest.t2m_c.toLocaleString(lang === "en" ? "en" : lang === "pt" ? "pt" : "es", {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        })
      : null;
  const precip =
    latest.prectotcorr_mm != null
      ? latest.prectotcorr_mm.toLocaleString(lang === "en" ? "en" : lang === "pt" ? "pt" : "es", {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        })
      : null;

  return (
    <div
      className={`border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] ${className}`}
      aria-label={t("components-CountryOverviewSection.climate_aria")}
    >
      <div className="flex items-stretch divide-x divide-[var(--hairline)] overflow-x-auto">
        <div className="flex-1 min-w-[8rem] px-2.5 py-2">
          <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono truncate">
            {t("components-CountryOverviewSection.climate_kicker")}
          </div>
          <div className="text-[var(--ink)] text-xs font-mono mt-0.5 flex items-baseline gap-2">
            {temp != null && (
              <span>
                {temp}
                <span className="text-[var(--ink-3)]"> °C</span>
              </span>
            )}
            {precip != null && (
              <span className="text-[var(--ink-2)]">
                {precip}
                <span className="text-[var(--ink-3)]"> mm</span>
              </span>
            )}
          </div>
          <div className="text-[9px] font-mono text-[var(--ink-3)] mt-0.5 tabular-nums">
            {latest.period}
            {latest.geo_method === "capital_point"
              ? ` · ${t("components-CountryOverviewSection.climate_capital_point")}`
              : ""}
          </div>
        </div>
        {spark.length > 1 && (
          <div className="flex items-center px-2.5 py-2 min-w-[7rem]">
            <Sparkline
              data={spark}
              width={112}
              height={28}
              color="var(--accent)"
              ariaLabel={t("components-CountryOverviewSection.climate_spark_aria")}
            />
          </div>
        )}
        <div className="flex items-center px-2.5 py-2 min-w-[9rem]">
          <a
            href={latest.source_url}
            target="_blank"
            rel="noreferrer"
            className="font-mono text-[10px] text-[var(--accent)] hover:underline truncate"
          >
            {t("components-CountryOverviewSection.climate_cite")}
          </a>
        </div>
        {lastObs && (
          <div className="min-w-[10rem] px-2.5 py-2">
            <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono truncate">
              {t("components-CountryOverviewSection.climate_alert_kicker")}
            </div>
            <div className="text-[var(--ink)] text-xs font-mono mt-0.5 tabular-nums">
              {fmtDate(lastObs.date, lang)}
            </div>
            <a
              href={lastObs.source_url}
              target="_blank"
              rel="noreferrer"
              className="block font-mono text-[9px] text-[var(--accent)] hover:underline truncate mt-0.5"
            >
              {lastObs.source_name} ↗
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
