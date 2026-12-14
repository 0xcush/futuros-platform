import { useMemo } from "react";
import { Traced } from "@/components/Traced";
import { CountUp, RevealGroup } from "@/components/colombia/shared/motion";
import { useLang, useT } from "@/i18n/I18nProvider";
import type { SituationReport } from "@/types/colombia";
import { KPI_GROUPS, hourlyRate, readWall, type KpiGroup, type KpiReading } from "./kpi-model";

/**
 * The KPI wall — the sixteen UNGRD counters for one snapshot.
 *
 * Two rules the design has to hold:
 *
 *  - A citation chip only appears on a figure that has a citation. The two
 *    reconstructed snapshots carry no `citation_id`, so their tiles render bare
 *    and the wall header says why. Attaching the address's citation to a number
 *    the President never read would be the exact failure this platform exists to
 *    prevent.
 *  - A delta with no previous report is absent, not zero. `readKpi` returns null
 *    and the tile renders nothing in that row.
 */
export function KpiWall({
  report,
  previous,
}: {
  report: SituationReport;
  previous?: SituationReport;
}) {
  const t = useT();
  const { lang } = useLang();
  const readings = useMemo(() => readWall(report, previous), [report, previous]);
  const official = report.provenance === "oficial_transcrito" && Boolean(report.citation_id);
  const missingRate = hourlyRate("missing", report, previous);

  const dateFmt = new Intl.DateTimeFormat(lang, {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Bogota",
  });

  const byGroup = (g: KpiGroup) => readings.filter((r) => r.spec.group === g);
  const primary = readings.find((r) => r.spec.primary);

  return (
    <section aria-labelledby="sala-wall-title">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="flex items-baseline gap-3 min-w-0">
          <h2 id="sala-wall-title" className="kicker text-[var(--accent)]">
            {t("colombia-a.wall.title")}
          </h2>
          <span className="font-mono text-[10px] text-[var(--ink-2)] truncate">
            {t("colombia-a.wall.snapshot", { date: dateFmt.format(new Date(report.published_at)) })}
          </span>
        </div>
        <span
          className={`font-mono text-[9px] uppercase tracking-[0.14em] ${
            official ? "text-[var(--ink-3)]" : "text-[var(--warn)]"
          }`}
        >
          {official
            ? t("colombia-a.wall.provenance_official")
            : t("colombia-a.wall.provenance_demo")}
        </span>
      </div>

      <p className="mt-1 text-xs text-[var(--ink-3)] leading-relaxed">
        {official
          ? t("colombia-a.wall.source", { source: report.source })
          : t("colombia-a.wall.provenance_demo_detail")}
      </p>

      {primary && (
        <PrimaryTile
          reading={primary}
          rate={missingRate}
          citationId={official ? report.citation_id : undefined}
          lang={lang}
          t={t}
        />
      )}

      {KPI_GROUPS.map((group) => (
        <div key={group} className="mt-4">
          <div className="kicker text-[var(--ink-3)] border-t border-[var(--hairline)] pt-2">
            {t(`colombia-a.wall.group_${group}`)}
          </div>
          <RevealGroup className="mt-2 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-1.5">
            {byGroup(group)
              .filter((r) => !r.spec.primary)
              .map((r) => (
                <Tile
                  key={r.spec.key}
                  reading={r}
                  citationId={official ? report.citation_id : undefined}
                  lang={lang}
                  t={t}
                />
              ))}
          </RevealGroup>
        </div>
      ))}

      <p className="mt-3 text-[11px] text-[var(--ink-3)] leading-relaxed max-w-[62ch]">
        {previous ? t("colombia-a.wall.rising_note") : t("colombia-a.wall.no_previous")}
      </p>
    </section>
  );
}

type T = (k: string, p?: Record<string, string | number>) => string;

function fmt(n: number, lang: string): string {
  return new Intl.NumberFormat(lang).format(n);
}

/** ▲ / ▼ with the tone the spec assigned the counter, or nothing at all. */
function Delta({ reading, lang, t }: { reading: KpiReading; lang: string; t: T }) {
  if (reading.delta == null || reading.direction == null) return null;
  if (reading.direction === "flat") {
    return (
      <span className="font-mono text-[10px] text-[var(--ink-3)] tabular-nums">
        = {t("colombia-a.wall.delta_since")}
      </span>
    );
  }
  const color = reading.tone === "bad" ? "var(--bad)" : "var(--good)";
  return (
    // Time-travelling the wall changes a delta's tone, never its place: the pill
    // transitions color in 240ms and stays exactly where the reader left it.
    <span
      className="font-mono text-[10px] tabular-nums transition-colors duration-[240ms] ease-[cubic-bezier(0.4,0,0.2,1)]"
      style={{ color }}
      title={t("colombia-a.wall.delta_since")}
    >
      <span aria-hidden>{reading.direction === "up" ? "▲" : "▼"}</span>{" "}
      {fmt(Math.abs(reading.delta), lang)}
      {reading.pct != null && (
        <span className="text-[var(--ink-3)]">
          {" "}
          {new Intl.NumberFormat(lang, {
            style: "percent",
            maximumFractionDigits: 0,
          }).format(Math.abs(reading.pct)) /* @traced-axis — delta share derived from two adjacent cited counters */}
        </span>
      )}
    </span>
  );
}

function Tile({
  reading,
  citationId,
  lang,
  t,
}: {
  reading: KpiReading;
  citationId?: string;
  lang: string;
  t: T;
}) {
  const value = fmt(reading.value, lang);
  return (
    <div className="border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] px-2.5 py-2">
      <div className="text-[9px] uppercase tracking-wider font-mono text-[var(--ink-3)] leading-tight">
        {t(reading.spec.labelKey)}
      </div>
      <div className="mt-1 font-mono text-sm text-[var(--ink)] tabular-nums">
        <CountUp value={reading.value}>
          {citationId ? <Traced display={value} cite={citationId} /> : value}
        </CountUp>
      </div>
      <div className="mt-0.5 min-h-[14px]">
        <Delta reading={reading} lang={lang} t={t} />
      </div>
    </div>
  );
}

/**
 * The missing tile. Larger and first because the President named finding those
 * 496 people the government's priority, and a command center should look like
 * its own stated priority.
 */
function PrimaryTile({
  reading,
  rate,
  citationId,
  lang,
  t,
}: {
  reading: KpiReading;
  rate: number | null;
  citationId?: string;
  lang: string;
  t: T;
}) {
  const value = fmt(reading.value, lang);
  const rateFmt =
    rate == null
      ? null
      : new Intl.NumberFormat(lang, {
          maximumFractionDigits: 1,
          signDisplay: "exceptZero",
        }).format(rate);
  return (
    <div className="mt-3 border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] px-4 py-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
      <div>
        <div className="text-[9px] uppercase tracking-wider font-mono text-[var(--ink-3)]">
          {t(reading.spec.labelKey)}
        </div>
        <div className="mt-1 font-mono text-xl text-[var(--ink)] tabular-nums leading-none">
          <CountUp value={reading.value}>
            {citationId ? <Traced display={value} cite={citationId} /> : value}
          </CountUp>
        </div>
      </div>
      <div className="flex items-end gap-6">
        <div>
          <div className="text-[9px] uppercase tracking-wider font-mono text-[var(--ink-3)]">
            {t("colombia-a.wall.delta_since")}
          </div>
          <div className="mt-1 leading-none">
            <Delta reading={reading} lang={lang} t={t} />
          </div>
        </div>
        {rateFmt && (
          <div>
            <div className="text-[9px] uppercase tracking-wider font-mono text-[var(--ink-3)]">
              {t("colombia-a.wall.rate_label")}
            </div>
            <div
              className="mt-1 font-mono text-[10px] tabular-nums leading-none"
              style={{ color: rate! > 0 ? "var(--bad)" : rate! < 0 ? "var(--good)" : undefined }}
            >
              {t("colombia-a.wall.rate_value", { value: rateFmt })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
