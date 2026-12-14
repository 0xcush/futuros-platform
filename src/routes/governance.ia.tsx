import { useEffect, useMemo, useState } from "react";
import { OgdilacEnablerChecklist } from "@/components/blocks/OgdilacEnablerChecklist";
import { OgdilacInstrumentLists } from "@/components/blocks/OgdilacInstrumentLists";
import { GovernanceNav } from "@/components/governance/GovernanceNav";
import { TopNav } from "@/components/TopNav";
import { useT } from "@/i18n/I18nProvider";
import { ProvenanceFooter } from "@/components/governance/ProvenanceFooter";
import { countryByIso } from "@/data/geographies";

type AIRegStatus = "none" | "draft" | "proposed" | "in-effect" | "partial";

interface AIBlock {
  status: AIRegStatus;
  law_name?: string;
  name?: string;
  bill_ref?: string;
  enacted?: string;
  published?: string;
  horizon?: string;
  program?: string;
  authority?: string;
  summary: string;
  url?: string;
}

interface AIAuth {
  exists: boolean;
  name?: string;
  url?: string;
  summary?: string;
}

interface AIGovCountry {
  iso3: string;
  country: string;
  generated_at: string;
  data_protection: AIBlock;
  national_ai_strategy: AIBlock;
  ai_law: AIBlock;
  sandbox: AIBlock;
  authority: AIAuth;
  linked_personas?: string[];
  notes?: string;
  draft?: boolean;
}

interface AIIndex {
  generated_at: string;
  count: number;
  entries: {
    iso3: string;
    country: string;
    ai_law_status: AIRegStatus;
    data_protection_status: AIRegStatus;
    sandbox_status: AIRegStatus;
    authority_exists: boolean;
    draft: boolean;
  }[];
}

const STATUS_TONE: Record<AIRegStatus, { color: string }> = {
  none: { color: "var(--ink-3)" },
  draft: { color: "var(--warn)" },
  proposed: { color: "var(--warn)" },
  partial: { color: "var(--ink-2)" },
  "in-effect": { color: "var(--accent)" },
};

const STATUS_LABEL_KEY: Record<AIRegStatus, string> = {
  none: "status_none",
  draft: "status_draft",
  proposed: "status_proposed",
  partial: "status_partial",
  "in-effect": "status_in_effect",
};

function StatusDot({ status }: { status: AIRegStatus }) {
  const t = useT();
  const s = STATUS_TONE[status];
  const label = t(`routes-governance-ia.${STATUS_LABEL_KEY[status]}`);
  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider">
      <span
        className="inline-block w-1.5 h-1.5 rounded-full"
        style={{ backgroundColor: s.color }}
      />
      <span style={{ color: s.color }}>{label}</span>
    </span>
  );
}

export function IAGovernancePage() {
  const [index, setIndex] = useState<AIIndex | null>(null);
  const [active, setActive] = useState<AIGovCountry | null>(null);
  const [view, setView] = useState<"matrix" | "detail">("matrix");

  useEffect(() => {
    void fetch("/data/ai-governance/_index.json")
      .then((r) => r.json())
      .then(setIndex);
  }, []);

  function openCountry(iso3: string) {
    void fetch(`/data/ai-governance/${iso3}.json`)
      .then((r) => r.json())
      .then((c: AIGovCountry) => {
        setActive(c);
        setView("detail");
      });
  }

  const summary = useMemo(() => {
    if (!index) return null;
    const total = index.count;
    const aiLawInEffect = index.entries.filter((e) => e.ai_law_status === "in-effect").length;
    const aiLawProposed = index.entries.filter((e) => e.ai_law_status === "proposed").length;
    const dpInEffect = index.entries.filter((e) => e.data_protection_status === "in-effect").length;
    const sandboxInEffect = index.entries.filter((e) => e.sandbox_status === "in-effect").length;
    const authorityExists = index.entries.filter((e) => e.authority_exists).length;
    return { total, aiLawInEffect, aiLawProposed, dpInEffect, sandboxInEffect, authorityExists };
  }, [index]);

  const t = useT();

  return (
    <div className="min-h-[100svh] flex flex-col bg-[var(--bg)]">
      <TopNav crumb={`${t("nav.governance")} · ${t("routes-governance-ia.crumb")}`} />
      <GovernanceNav />

      <main className="max-w-[1400px] mx-auto px-6 py-8 pb-24 md:pb-12 w-full">
        <header className="mb-6 max-w-3xl">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)] mb-3">
            {t("routes-governance-ia.eyebrow")}
          </p>
          <h1 className="text-[24px] md:text-[28px] leading-tight text-[var(--ink)] mb-3">
            {t("routes-governance-ia.title")}
          </h1>
          <p className="text-[14px] leading-7 text-[var(--ink-2)]">
            {t("routes-governance-ia.intro")}
          </p>
        </header>

        {summary && (
          <section className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3 mb-6">
            <Tile label={t("routes-governance-ia.tile_countries")} value={summary.total} />
            <Tile label={t("routes-governance-ia.tile_ai_law_in_effect")} value={summary.aiLawInEffect} tone="accent" />
            <Tile label={t("routes-governance-ia.tile_ai_law_proposed")} value={summary.aiLawProposed} tone="warn" />
            <Tile label={t("routes-governance-ia.tile_dp_in_effect")} value={summary.dpInEffect} tone="accent" />
            <Tile label={t("routes-governance-ia.tile_sandbox_operational")} value={summary.sandboxInEffect} tone="accent" />
          </section>
        )}

        {view === "matrix" && index && (
          <div className="overflow-x-auto -mx-6 px-6" style={{ WebkitOverflowScrolling: "touch" }}>
            <table className="w-full min-w-[560px] text-[12px] border-collapse">
              <thead>
                <tr className="border-b border-[var(--hairline)]">
                  <th className="text-left py-2 pr-3 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
                    {t("routes-governance-ia.col_country")}
                  </th>
                  <th className="text-left py-2 pr-3 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
                    {t("routes-governance-ia.col_personal_data")}
                  </th>
                  <th className="text-left py-2 pr-3 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
                    {t("routes-governance-ia.col_ai_law")}
                  </th>
                  <th className="text-left py-2 pr-3 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
                    {t("routes-governance-ia.col_sandbox")}
                  </th>
                  <th className="text-left py-2 pr-3 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
                    {t("routes-governance-ia.col_authority")}
                  </th>
                  <th className="text-left py-2 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]" />
                </tr>
              </thead>
              <tbody>
                {[...index.entries]
                  .sort((a, b) => a.country.localeCompare(b.country))
                  .map((e) => (
                    <tr
                      key={e.iso3}
                      className="border-b border-[var(--hairline)]/70 hover:bg-[var(--paper)]/60 transition-colors"
                    >
                      <td className="py-2 pr-3 text-[var(--ink)]">
                        <button
                          type="button"
                          onClick={() => openCountry(e.iso3)}
                          className="text-left hover:text-[var(--accent)]"
                        >
                          {e.country}
                          {e.draft && (
                            <span className="ml-2 font-mono text-[9px] uppercase tracking-wider text-[var(--warn)]">
                              [DRAFT]
                            </span>
                          )}
                        </button>
                      </td>
                      <td className="py-2 pr-3">
                        <StatusDot status={e.data_protection_status} />
                      </td>
                      <td className="py-2 pr-3">
                        <StatusDot status={e.ai_law_status} />
                      </td>
                      <td className="py-2 pr-3">
                        <StatusDot status={e.sandbox_status} />
                      </td>
                      <td className="py-2 pr-3 font-mono text-[10px] uppercase tracking-wider">
                        {e.authority_exists ? (
                          <span className="text-[var(--accent)]">{t("routes-governance-ia.authority_designated")}</span>
                        ) : (
                          <span className="text-[var(--ink-3)]">{t("routes-governance-ia.authority_to_designate")}</span>
                        )}
                      </td>
                      <td className="py-2">
                        <button
                          type="button"
                          onClick={() => openCountry(e.iso3)}
                          className="font-mono text-[10px] uppercase tracking-wider text-[var(--accent)] hover:text-[var(--accent-2)]"
                        >
                          {t("routes-governance-ia.view_country")}
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}

        {view === "detail" && active && (
          <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-6">
            <div className="flex items-baseline gap-3 mb-4">
              <h2 className="text-[20px] text-[var(--ink)]">
                {active.country}
                {active.draft && (
                  <span className="ml-2 font-mono text-[10px] uppercase tracking-wider text-[var(--warn)]">
                    [DRAFT]
                  </span>
                )}
              </h2>
              <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
                {countryByIso(active.iso3)?.iso2}
              </span>
              <button
                type="button"
                onClick={() => setView("matrix")}
                className="ml-auto font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] hover:text-[var(--ink)]"
              >
                {t("routes-governance-ia.back_to_matrix")}
              </button>
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              <Block title={t("routes-governance-ia.block_personal_data")} b={active.data_protection} />
              <Block title={t("routes-governance-ia.block_national_strategy")} b={active.national_ai_strategy} />
              <Block title={t("routes-governance-ia.block_ai_law")} b={active.ai_law} />
              <Block title={t("routes-governance-ia.block_sandbox")} b={active.sandbox} />
            </div>

            <div className="mt-6 pt-4 border-t border-[var(--hairline)]">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] mb-1">
                {t("routes-governance-ia.designated_authority")}
              </div>
              {active.authority.exists ? (
                <div>
                  <span className="text-[var(--ink)]">{active.authority.name}</span>
                  {active.authority.url && (
                    <>
                      {" · "}
                      <a
                        href={active.authority.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[var(--accent)] hover:text-[var(--accent-2)] font-mono text-[10px] uppercase tracking-wider"
                      >
                        {t("routes-governance-ia.official_site")}
                      </a>
                    </>
                  )}
                  {active.authority.summary && (
                    <p className="mt-1 text-[13px] text-[var(--ink-2)]">
                      {active.authority.summary}
                    </p>
                  )}
                </div>
              ) : (
                <span className="text-[var(--ink-3)]">
                  {t("routes-governance-ia.no_federal_authority")}
                </span>
              )}
            </div>

            <OgdilacInstrumentLists iso={active.iso3} />
            <OgdilacEnablerChecklist iso={active.iso3} />

            {active.linked_personas && active.linked_personas.length > 0 && (
              <div className="mt-4 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
                {t("routes-governance-ia.key_personas")}{" "}
                {active.linked_personas.map((p, i) => (
                  <span key={p}>
                    <a
                      href={`/personas/${p}`}
                      className="text-[var(--accent)] hover:text-[var(--accent-2)]"
                    >
                      {p}
                    </a>
                    {i < (active.linked_personas?.length ?? 0) - 1 ? ", " : ""}
                  </span>
                ))}
              </div>
            )}
          </section>
        )}

        <ProvenanceFooter
          model="claude-opus-4-7"
          ranAt="2026-05-12"
        />
      </main>
    </div>
  );
}

function Tile({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: "accent" | "warn";
}) {
  const color =
    tone === "accent" ? "var(--accent)" : tone === "warn" ? "var(--warn)" : "var(--ink)";
  return (
    <div className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-3 py-2">
      <div
        className="font-mono text-[22px] tabular-nums"
        style={{ color }}
      >
        {value}
      </div>
      <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
        {label}
      </div>
    </div>
  );
}

function Block({ title, b }: { title: string; b: AIBlock }) {
  const t = useT();
  return (
    <div className="bg-[var(--bg)] border border-[var(--hairline)] rounded-[2px] p-4">
      <div className="flex items-center gap-3 mb-2">
        <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
          {title}
        </div>
        <StatusDot status={b.status} />
      </div>
      {(b.law_name || b.name || b.program || b.bill_ref) && (
        <div className="text-[14px] text-[var(--ink)] mb-1">
          {b.law_name || b.name || b.program}
          {b.bill_ref && (
            <span className="ml-2 font-mono text-[10px] text-[var(--ink-3)]">
              {b.bill_ref}
            </span>
          )}
        </div>
      )}
      <p className="text-[13px] leading-6 text-[var(--ink-2)]">{b.summary}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
        {b.enacted && <span>{t("routes-governance-ia.enacted", { date: b.enacted })}</span>}
        {b.published && <span>{t("routes-governance-ia.published", { date: b.published })}</span>}
        {b.horizon && <span>{t("routes-governance-ia.horizon", { date: b.horizon })}</span>}
        {b.url && (
          <a
            href={b.url}
            target="_blank"
            rel="noreferrer"
            className="text-[var(--accent)] hover:text-[var(--accent-2)]"
          >
            {t("routes-governance-ia.official_source")}
          </a>
        )}
      </div>
    </div>
  );
}
