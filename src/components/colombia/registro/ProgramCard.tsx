import { useState } from "react";
import type { ReliefProgram } from "@/types/colombia";
import { useLang, useT } from "@/i18n/I18nProvider";
import { CiteRef } from "@/components/citations/CiteRef";
import { CopAmount } from "@/components/colombia/shared/CopAmount";
import type { ProgramTally } from "./rules";
import { RULES_BY_PROGRAM } from "./rules";
import { Bar, NoData, ProgramStatusPill, fmtInt, fmtPct } from "./ui";

/**
 * One announced relief measure, and how far it has actually travelled.
 *
 * The five programs are all still `anunciado`: no decree, no target, no budget,
 * no peso disbursed. The card refuses to fill those gaps with zeros — an empty
 * target reads «sin dato» in `--warn`, because a board that shows 0 % progress
 * against a target nobody has set is inventing a denominator. What IS real here
 * is the announcement itself, so the verbatim quote carries the citation.
 */
export function ProgramCard({
  program,
  tally,
  registrySize,
}: {
  program: ReliefProgram;
  /** Engine outcome over the synthetic registry, for the potential-demand line. */
  tally?: ProgramTally;
  registrySize: number;
}) {
  const t = useT();
  const { lang } = useLang();
  const [openRules, setOpenRules] = useState(false);
  const set = RULES_BY_PROGRAM[program.id];

  const reachedPct =
    program.beneficiaries_target && program.beneficiaries_target > 0
      ? ((program.beneficiaries_reached ?? 0) / program.beneficiaries_target) * 100
      : null;
  const disbursedPct =
    program.budget_cop && program.budget_cop > 0
      ? ((program.disbursed_cop ?? 0) / program.budget_cop) * 100
      : null;

  return (
    <article className="border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] p-3 flex flex-col">
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-sm text-[var(--ink)] leading-snug">
          {t(`colombia.c.program.${program.id}.name`)}
        </h3>
        <ProgramStatusPill status={program.status} />
      </div>

      {program.quote_es && (
        <blockquote className="mt-2 border-l-2 border-[var(--hairline)] pl-2 text-xs text-[var(--ink-2)] leading-relaxed">
          {program.citation_id ? (
            <CiteRef id={program.citation_id}>«{program.quote_es}»</CiteRef>
          ) : (
            <>«{program.quote_es}»</>
          )}
        </blockquote>
      )}
      {program.quote_source === "reconstruida_de_traduccion" && (
        <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
          {t("colombia.c.program.quote_reconstructed")}
        </p>
      )}

      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 mt-3 pt-2 border-t border-[var(--hairline-2)]">
        <div>
          <dt className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">
            {t("colombia.c.program.decree")}
          </dt>
          <dd className="font-mono text-[11px] text-[var(--ink)] mt-0.5">
            {program.decree_ref ?? <NoData label={t("colombia.c.program.no_decree")} />}
          </dd>
        </div>
        <div>
          <dt className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">
            {t("colombia.c.program.beneficiaries")}
          </dt>
          <dd className="font-mono text-[11px] text-[var(--ink)] mt-0.5">
            {program.beneficiaries_target ? (
              <>
                {fmtInt(program.beneficiaries_reached ?? 0, lang) /* @traced-sim — fixture program + synthetic registry (demo data) */} /{" "}
                {fmtInt(program.beneficiaries_target, lang) /* @traced-sim — fixture program + synthetic registry (demo data) */}
              </>
            ) : (
              <NoData />
            )}
          </dd>
        </div>
        <div>
          <dt className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">
            {t("colombia.c.program.budget")}
          </dt>
          <dd className="mt-0.5">
            {program.budget_cop ? <CopAmount cop={program.budget_cop} /> : <NoData />}
          </dd>
        </div>
        <div>
          <dt className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">
            {t("colombia.c.program.disbursed")}
          </dt>
          <dd className="mt-0.5">
            {program.disbursed_cop != null ? <CopAmount cop={program.disbursed_cop} /> : <NoData />}
          </dd>
        </div>
      </dl>

      {reachedPct != null && (
        <div className="mt-2">
          <Bar pct={reachedPct} tone="good" title={t("colombia.c.program.reached_bar")} />
        </div>
      )}
      {disbursedPct != null && (
        <div className="mt-1">
          <Bar pct={disbursedPct} tone="good" title={t("colombia.c.program.disbursed_bar")} />
        </div>
      )}

      {/* Potential demand from the registry — the number the program will meet */}
      {tally && (
        <div className="mt-3 pt-2 border-t border-[var(--hairline-2)]">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">
              {t("colombia.c.program.potential")}
            </span>
            <span className="font-mono text-[11px] tabular-nums text-[var(--ink)]">
              {fmtInt(tally.eligible, lang) /* @traced-sim — fixture program + synthetic registry (demo data) */} / {fmtInt(registrySize, lang) /* @traced-sim — fixture program + synthetic registry (demo data) */}
            </span>
          </div>
          <div className="mt-1">
            <Bar
              pct={registrySize > 0 ? (tally.eligible / registrySize) * 100 : 0}
              tone="seq"
              title={t("colombia.c.program.potential_bar")}
            />
          </div>
        </div>
      )}

      {/* The rule set, as data */}
      <button
        type="button"
        onClick={() => setOpenRules((v) => !v)}
        className="mt-3 self-start font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--ink-2)] hover:text-[var(--accent)] transition-colors"
        aria-expanded={openRules}
      >
        {openRules ? "−" : "+"} {t("colombia.c.program.rules_toggle")}
      </button>

      {openRules && set && (
        <div className="mt-2 border border-[var(--hairline-2)] rounded-[2px] bg-[var(--bg-soft)] px-2.5 py-2">
          <p className="text-[11px] text-[var(--ink-2)] leading-relaxed">{t(set.rationale_key)}</p>
          <div className="kicker mt-1.5 text-[var(--ink-3)]">
            {t(`colombia.c.combinator.${set.combinator}`)}
          </div>
          <ul className="grid gap-1 mt-1">
            {set.rules.map((rule) => {
              const hits = tally?.by_rule[rule.code];
              return (
                <li key={rule.code} className="flex items-baseline justify-between gap-2">
                  <span className="text-[11px] text-[var(--ink-2)] leading-snug">{t(rule.label_key)}</span>
                  <span className="font-mono text-[10px] tabular-nums text-[var(--ink-3)] shrink-0">
                    {hits != null ? (
                      <>
                        {fmtInt(hits, lang) /* @traced-sim — fixture program + synthetic registry (demo data) */} ·{" "}
                        {fmtPct(registrySize > 0 ? (hits / registrySize) * 100 : 0, lang, 0) /* @traced-sim — fixture program + synthetic registry (demo data) */}
                      </>
                    ) : (
                      "—"
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
          {tally && tally.divergent > 0 && (
            <p className="text-[10px] text-[var(--warn)] mt-1.5 leading-relaxed">
              {t("colombia.c.program.divergent", { n: fmtInt(tally.divergent, lang) }) /* @traced-sim — fixture program + synthetic registry (demo data) */}
            </p>
          )}
        </div>
      )}
    </article>
  );
}
