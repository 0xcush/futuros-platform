import { useLang, useT } from "@/i18n/I18nProvider";
import { COLOMBIA_DEPT_NAMES, type ReconstructionProject } from "@/types/colombia";
import { formatCop } from "@/components/colombia/shared/CopAmount";
import { ShareLinkButton } from "@/components/ShareLinkButton";
import { financialProgressPct } from "./risk-rules";
import { formatDate, formatPct, sectorLabelKey, statusLabelKey } from "./labels";

/**
 * Four questions, four sentences, no jargon — the veeduría ciudadana entry point.
 *
 * Everything else on this page is built for someone who already knows what
 * "estructuración" means and can read a committed-versus-disbursed split. This
 * box is for the person who lives next to the work and wants to know what is
 * being built, what it costs, how it is going and who is building it. If
 * citizen oversight is going to happen, it happens because this box was
 * legible, so it leads the page rather than closing it.
 *
 * Every sentence is assembled from fields, never from prose the platform
 * invented: no adjectives, no reassurance, and the delivery date is the
 * portfolio's target, not a promise.
 */
export function CitizenLens({ project }: { project: ReconstructionProject }) {
  const t = useT();
  const { lang } = useLang();
  const financial = financialProgressPct(project);

  return (
    <section className="border border-[var(--hairline)] rounded-[2px] px-5 py-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="kicker text-[var(--accent)]">{t("colombia-f.lens.kicker")}</h2>
        <ShareLinkButton />
      </div>

      <dl className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-3">
        <Item q={t("colombia-f.lens.q_what")}>
          {t("colombia-f.lens.a_what", {
            sector: t(sectorLabelKey(project.sector)),
            municipality: project.municipality ?? COLOMBIA_DEPT_NAMES[project.dept_code],
            dept: COLOMBIA_DEPT_NAMES[project.dept_code],
          })}
        </Item>

        <Item q={t("colombia-f.lens.q_cost")}>
          {t("colombia-f.lens.a_cost", {
            budget: formatCop(project.budget_cop, lang), // @traced-sim — fixture reconstruction portfolio (demo data)
            disbursed: formatCop(project.disbursed_cop, lang), // @traced-sim — fixture reconstruction portfolio (demo data)
            pct: formatPct(financial, lang), // @traced-sim — fixture reconstruction portfolio (demo data)
          })}
        </Item>

        <Item q={t("colombia-f.lens.q_progress")}>
          {t("colombia-f.lens.a_progress", {
            status: t(statusLabelKey(project.status)),
            physical: formatPct(project.physical_progress_pct, lang), // @traced-sim — fixture reconstruction portfolio (demo data)
            target: formatDate(project.target_date, lang),
          })}
        </Item>

        <Item q={t("colombia-f.lens.q_who")}>
          {project.contractor
            ? t("colombia-f.lens.a_who", { contractor: project.contractor })
            : t("colombia-f.lens.a_who_none")}
          {project.secop_url && (
            <>
              {" "}
              <a
                href={project.secop_url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-[10px] text-[var(--accent)] hover:text-[var(--accent-2)] transition-colors"
              >
                {t("colombia-f.lens.secop")} ↗
              </a>
            </>
          )}
        </Item>
      </dl>
    </section>
  );
}

function Item({ q, children }: { q: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[13px] text-[var(--ink)]">{q}</dt>
      <dd className="mt-0.5 text-xs text-[var(--ink-2)] leading-relaxed">{children}</dd>
    </div>
  );
}
