import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { CiteRef } from "@/components/citations/CiteRef";
import { useRegisterRealCitations } from "@/components/colombia/servicios/useServicesStatus";
import { useT } from "@/i18n/I18nProvider";
import { SUITE_MODULES } from "./modules";
import { APPLIED_LESSONS, NEXT_CAPABILITIES, type GlobalInitiative, type ModuleSlug } from "./referentes";
import { useGlobalInitiatives } from "./useGlobalInitiatives";

/**
 * "Referentes globales" — the section that answers the only question a minister
 * actually asks: has any of this worked anywhere?
 *
 * Three blocks. The card grid is the evidence (what each initiative proved,
 * which modules of this suite it validates, its sources). The lesson table is
 * the commitment (insight → the feature that already implements it). The last
 * list is the honest half: four capabilities the dossier proves matter and this
 * suite does not have. Nothing here is a projection for Colombia — every card is
 * somebody else's result, with its source next to it.
 *
 * All three blocks render the sources of the referente they name. The lesson
 * table used to print referente names bare, which let an editorial insight ship
 * with a country attribution and nothing to check it against; a finding that
 * cannot carry its referente's citations does not belong in the table.
 *
 * Copy for the cards comes from the cited data file in Spanish and is not
 * translated, the same rule the rest of the real data follows; the chrome
 * around it is translated.
 */
export function ReferentesSection() {
  const t = useT();
  // The initiative sources live in the REAL citation registry; the pitch page
  // only registers the fixture one, so a chip here would dangle without this.
  useRegisterRealCitations();
  const { data, isLoading } = useGlobalInitiatives();
  const initiatives = data?.initiatives ?? [];

  const byId = useMemo(
    () => new Map(initiatives.map((i) => [i.id, i])),
    [initiatives],
  );
  const routes = useMemo(
    () => new Map(SUITE_MODULES.map((m) => [m.id, m.route])),
    [],
  );

  return (
    <>
      <p className="text-base text-[var(--ink-2)] leading-relaxed">{t("colombia-h.ref.body")}</p>
      <p className="text-base text-[var(--ink-2)] leading-relaxed mt-3">{t("colombia-h.ref.body2")}</p>

      {isLoading && !initiatives.length ? (
        <p className="kicker text-[var(--ink-3)] mt-4">{t("colombia-h.ref.loading")}</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-4">
          {initiatives.map((ini) => (
            <InitiativeCard key={ini.id} initiative={ini} routes={routes} />
          ))}
        </div>
      )}

      {/* ── insight → feature ─────────────────────────────────────────── */}
      <div className="kicker mt-8">{t("colombia-h.ref.lessons_title")}</div>
      <p className="text-xs text-[var(--ink-2)] leading-relaxed mt-1.5 max-w-[68ch]">
        {t("colombia-h.ref.lessons_note")}
      </p>
      <div className="mt-3 border border-[var(--hairline)] rounded-[2px] overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[640px]">
          <thead>
            <tr className="border-b border-[var(--hairline)]">
              <Th>{t("colombia-h.ref.col_insight")}</Th>
              <Th>{t("colombia-h.ref.col_feature")}</Th>
              <Th>{t("colombia-h.ref.col_where")}</Th>
            </tr>
          </thead>
          <tbody>
            {APPLIED_LESSONS.map((lesson) => (
              <tr
                key={lesson.id}
                className="border-b border-[var(--hairline-2)] last:border-b-0 align-top hover:bg-[var(--paper-2)] transition-colors"
              >
                <td className="px-2.5 py-2">
                  <div className="text-[13px] text-[var(--ink)] leading-relaxed">
                    {t(`colombia-h.ref.lesson.${lesson.id}.insight`)}
                  </div>
                  <div className="font-mono text-[10px] text-[var(--ink-3)] mt-1 space-y-0.5">
                    {lesson.referentes.map((id) => {
                      const ref = byId.get(id);
                      return (
                        <div key={id}>
                          {ref?.citations.length ? (
                            <CiteRef id={ref.citations[0]} ids={ref.citations} strict>
                              {ref.name}
                            </CiteRef>
                          ) : (
                            (ref?.name ?? id)
                          )}
                        </div>
                      );
                    })}
                  </div>
                </td>
                <td className="px-2.5 py-2 text-xs text-[var(--ink-2)] leading-relaxed">
                  {t(`colombia-h.ref.lesson.${lesson.id}.feature`)}
                </td>
                <td className="px-2.5 py-2">
                  <ModuleChips modules={lesson.modules} routes={routes} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* ── what we do not have ───────────────────────────────────────── */}
      <div className="kicker mt-8">{t("colombia-h.ref.next_title")}</div>
      <p className="text-xs text-[var(--ink-2)] leading-relaxed mt-1.5 max-w-[68ch]">
        {t("colombia-h.ref.next_note")}
      </p>
      <ul className="space-y-2 mt-3">
        {NEXT_CAPABILITIES.map((cap) => {
          const ref = byId.get(cap.referente);
          return (
            <li key={cap.id} className="border border-[var(--hairline)] rounded-[2px] px-2.5 py-2 bg-[var(--paper)]">
              <div className="text-sm text-[var(--ink)]">{t(`colombia-h.ref.next.${cap.id}.title`)}</div>
              <p className="text-xs text-[var(--ink-2)] leading-relaxed mt-1">
                {t(`colombia-h.ref.next.${cap.id}.detail`)}
              </p>
              <div className="font-mono text-[10px] text-[var(--ink-3)] mt-1.5">
                {t("colombia-h.ref.referente_label")}:{" "}
                {ref?.citations.length ? (
                  <CiteRef id={ref.citations[0]} ids={ref.citations} strict>
                    {ref.name}
                  </CiteRef>
                ) : (
                  (ref?.name ?? cap.referente)
                )}
                {ref ? ` · ${ref.country_es}` : ""}
              </div>
            </li>
          );
        })}
      </ul>

      <p className="text-xs text-[var(--ink-3)] leading-relaxed mt-4">{t("colombia-h.ref.honesty")}</p>
    </>
  );
}

/* ── local primitives ──────────────────────────────────────────────────── */

function InitiativeCard({
  initiative,
  routes,
}: {
  initiative: GlobalInitiative;
  routes: Map<string, string>;
}) {
  const t = useT();
  return (
    <div className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="text-sm text-[var(--ink)] min-w-0">{initiative.name}</div>
        <div className="font-mono text-[10px] text-[var(--ink-3)] shrink-0 tabular-nums">{initiative.years}</div>
      </div>
      <div className="kicker mt-0.5 text-[var(--ink-3)]">{initiative.country_es}</div>
      <p className="text-xs text-[var(--ink-2)] leading-relaxed border-t border-[var(--hairline-2)] pt-2 mt-2">
        {initiative.what_it_proved_es}
      </p>
      <details className="mt-2 group">
        <summary className="kicker text-[var(--ink-3)] cursor-pointer hover:text-[var(--accent)] transition-colors list-none [&::-webkit-details-marker]:hidden">
          {t("colombia-h.ref.outcome")}
          <span className="ml-1 group-open:hidden" aria-hidden>+</span>
          <span className="ml-1 hidden group-open:inline" aria-hidden>−</span>
        </summary>
        <p className="text-xs text-[var(--ink-2)] leading-relaxed mt-1.5">{initiative.outcome_note_es}</p>
      </details>
      <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--hairline-2)] pt-2 mt-2">
        <span className="font-mono text-[10px] text-[var(--ink-3)]">{t("colombia-h.ref.validates")}</span>
        <ModuleChips modules={initiative.applies_to} routes={routes} />
        <span className="font-mono text-[10px] text-[var(--ink-3)] ml-auto">
          {initiative.citations.length ? (
            <CiteRef id={initiative.citations[0]} ids={initiative.citations} strict>
              {t("colombia-h.ref.source")}
            </CiteRef>
          ) : (
            t("colombia-h.ref.source")
          )}
        </span>
      </div>
    </div>
  );
}

function ModuleChips({ modules, routes }: { modules: ModuleSlug[]; routes: Map<string, string> }) {
  const t = useT();
  return (
    <span className="inline-flex flex-wrap gap-1">
      {modules.map((slug) => {
        const route = routes.get(slug);
        const label = t(`colombia-h.mod.${slug}.name`);
        if (!route) return null;
        return (
          <Link
            key={slug}
            to={route}
            className="px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)] transition-colors"
          >
            {label}
          </Link>
        );
      })}
    </span>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return (
    <th className="px-2.5 py-2 text-[9px] uppercase tracking-wider font-mono text-[var(--ink-3)] font-normal">
      {children}
    </th>
  );
}
