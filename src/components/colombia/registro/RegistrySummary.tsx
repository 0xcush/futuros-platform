import { useLang, useT } from "@/i18n/I18nProvider";
import { Traced } from "@/components/Traced";
import { SeverityDot } from "@/components/colombia/shared/SeverityDot";
import { CountUp, RevealGroup } from "@/components/colombia/shared/motion";
import type { AffectedZone, ZoneSeverity } from "@/types/colombia";
import type { RegistryCoverage } from "./coverage";
import { Bar, NoData, SectionHeader, Stat, fmtInt, fmtPct } from "./ui";

/** Citation of the official balance every real figure on this surface points at. */
export const UNGRD_CITE = "col-ungrd-balance-2026-08-12";

/**
 * The coverage strip — the honest headline of the registry console.
 *
 * The temptation on a page like this is to print "205 hogares registrados" and
 * let it read as completeness. The registry's real number is the RATIO: 205
 * against the 25,872 families the UNGRD balance counts. Everything here is built
 * to keep those two numbers adjacent, with the official one cited and the
 * demo one labeled.
 */
export function RegistrySummary({
  coverage,
  zones,
}: {
  coverage: RegistryCoverage;
  zones: AffectedZone[] | undefined;
}) {
  const t = useT();
  const { lang } = useLang();

  const severityByDept = new Map<string, ZoneSeverity>();
  for (const z of zones ?? []) if (!z.municipality_code) severityByDept.set(z.dept_code, z.severity);

  const { dwellings } = coverage;
  const destroyedPct =
    dwellings.official_destroyed && dwellings.official_destroyed > 0
      ? (dwellings.destruida / dwellings.official_destroyed) * 100
      : null;
  const damagedPct =
    dwellings.official_damaged && dwellings.official_damaged > 0
      ? (dwellings.danada / dwellings.official_damaged) * 100
      : null;

  return (
    <section className="mb-8">
      <SectionHeader
        kicker={t("colombia.c.summary.kicker")}
        title={t("colombia.c.summary.title")}
        note={t("colombia.c.summary.note")}
      />

      <RevealGroup className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4">
        <Stat
          label={t("colombia.c.summary.registered")}
          value={
            <CountUp value={coverage.households}>
              {fmtInt(coverage.households, lang) /* @traced-sim — synthetic registry sample (demo data) */}
            </CountUp>
          }
          sub={t("colombia.c.summary.demo_sub")}
          size="lg"
        />
        <Stat
          label={t("colombia.c.summary.people")}
          value={
            <CountUp value={coverage.people}>
              {fmtInt(coverage.people, lang) /* @traced-sim — synthetic registry sample (demo data) */}
            </CountUp>
          }
          sub={t("colombia.c.summary.demo_sub")}
        />
        <Stat
          label={t("colombia.c.summary.official_families")}
          value={
            coverage.official_families != null ? (
              <CountUp value={coverage.official_families}>
                <Traced
                  value={coverage.official_families}
                  display={fmtInt(coverage.official_families, lang)}
                  cite={UNGRD_CITE}
                />
              </CountUp>
            ) : (
              <NoData />
            )
          }
          sub={t("colombia.c.summary.official_sub")}
        />
        <Stat
          label={t("colombia.c.summary.coverage")}
          value={fmtPct(coverage.coverage_pct, lang, 2) /* @traced-axis — derived coverage ratio; operands cited/labeled adjacently */}
          sub={t("colombia.c.summary.coverage_sub")}
        />
        <Stat
          label={t("colombia.c.summary.sheltered")}
          value={
            <CountUp value={coverage.sheltered}>
              {fmtInt(coverage.sheltered, lang) /* @traced-sim — synthetic registry sample (demo data) */}
            </CountUp>
          }
          sub={t("colombia.c.summary.sheltered_sub")}
        />
      </RevealGroup>

      <div className="grid md:grid-cols-2 gap-3">
        {/* Coverage by department */}
        <div className="border border-[var(--hairline)] rounded-[2px] px-4 py-3 bg-[var(--paper)]">
          <div className="kicker mb-2">{t("colombia.c.summary.by_dept")}</div>
          <ul className="grid gap-2">
            {coverage.by_dept.map((d) => (
              <li key={d.dept_code}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="flex items-center gap-1.5 min-w-0">
                    {severityByDept.has(d.dept_code) && (
                      <SeverityDot severity={severityByDept.get(d.dept_code)!} />
                    )}
                    <span className="text-[13px] text-[var(--ink)] truncate">{d.dept_name}</span>
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-[var(--ink-2)] shrink-0">
                    {fmtInt(d.registered, lang) /* @traced-sim — synthetic registry sample (demo data) */}
                    {d.official_families != null ? (
                      <> / {fmtInt(d.official_families, lang) /* @traced-sim — per-dept fixture reparto (demo data) */}</>
                    ) : null}
                    {" · "}
                    {d.coverage_pct != null ? fmtPct(d.coverage_pct, lang, 2) : <NoData />/*  @traced-axis — derived coverage ratio; operands cited/labeled adjacently */}
                  </span>
                </div>
                <div className="mt-1">
                  <Bar
                    pct={d.coverage_pct ?? 0}
                    tone="seq"
                    title={t("colombia.c.summary.bar_title", {
                      dept: d.dept_name,
                      pct: fmtPct(d.coverage_pct, lang, 2), // @traced-axis — derived coverage ratio; operands cited/labeled adjacently
                    })}
                  />
                </div>
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-[var(--ink-3)] mt-2 leading-relaxed">
            {t("colombia.c.summary.by_dept_note")}
          </p>
        </div>

        {/* Dwellings vs official counters */}
        <div className="border border-[var(--hairline)] rounded-[2px] px-4 py-3 bg-[var(--paper)]">
          <div className="kicker mb-2">{t("colombia.c.summary.dwellings")}</div>
          <table className="w-full">
            <thead>
              <tr className="text-[9px] uppercase tracking-wider font-mono text-[var(--ink-3)] text-left">
                <th className="font-normal pb-1">{t("colombia.c.summary.dwelling_status")}</th>
                <th className="font-normal pb-1 text-right">{t("colombia.c.summary.in_registry")}</th>
                <th className="font-normal pb-1 text-right">{t("colombia.c.summary.official")}</th>
                <th className="font-normal pb-1 text-right">{t("colombia.c.summary.coverage")}</th>
              </tr>
            </thead>
            <tbody className="font-mono text-[11px] tabular-nums">
              <Row
                label={t("colombia.c.dwelling.destruida")}
                registry={fmtInt(dwellings.destruida, lang) /* @traced-sim — synthetic registry sample (demo data) */}
                official={
                  dwellings.official_destroyed != null ? (
                    <Traced
                      value={dwellings.official_destroyed}
                      display={fmtInt(dwellings.official_destroyed, lang)}
                      cite={UNGRD_CITE}
                    />
                  ) : (
                    <NoData />
                  )
                }
                pct={destroyedPct != null ? fmtPct(destroyedPct, lang, 2) : <NoData /> /* @traced-axis — derived coverage ratio; operands cited/labeled adjacently */}
              />
              <Row
                label={t("colombia.c.dwelling.danada")}
                registry={fmtInt(dwellings.danada, lang) /* @traced-sim — synthetic registry sample (demo data) */}
                official={
                  dwellings.official_damaged != null ? (
                    <Traced
                      value={dwellings.official_damaged}
                      display={fmtInt(dwellings.official_damaged, lang)}
                      cite={UNGRD_CITE}
                    />
                  ) : (
                    <NoData />
                  )
                }
                pct={damagedPct != null ? fmtPct(damagedPct, lang, 2) : <NoData /> /* @traced-axis — derived coverage ratio; operands cited/labeled adjacently */}
              />
              <Row
                label={t("colombia.c.dwelling.habitable")}
                registry={fmtInt(dwellings.habitable, lang) /* @traced-sim — synthetic registry sample (demo data) */}
                official={<span className="text-[var(--ink-3)]">—</span>}
                pct={<span className="text-[var(--ink-3)]">—</span>}
              />
            </tbody>
          </table>
          <p className="text-[11px] text-[var(--ink-3)] mt-2 leading-relaxed">
            {t("colombia.c.summary.dwellings_note")}
          </p>
        </div>
      </div>
    </section>
  );
}

function Row({
  label,
  registry,
  official,
  pct,
}: {
  label: string;
  registry: React.ReactNode;
  official: React.ReactNode;
  pct: React.ReactNode;
}) {
  return (
    <tr className="border-t border-[var(--hairline-2)]">
      <td className="py-1 text-[var(--ink)] font-sans text-xs">{label}</td>
      <td className="py-1 text-right text-[var(--ink)]">{registry}</td>
      <td className="py-1 text-right text-[var(--ink-2)]">{official}</td>
      <td className="py-1 text-right text-[var(--ink-2)]">{pct}</td>
    </tr>
  );
}
