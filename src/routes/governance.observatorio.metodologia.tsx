import { GovernanceNav } from "@/components/governance/GovernanceNav";
import { TopNav } from "@/components/TopNav";
import { useT } from "@/i18n/I18nProvider";

// Public methodology & falsifiability page for the Democracy & Rule-of-Law
// Observatory. Transparency about how every number is built — and how to
// challenge it — is a first-class feature, not an appendix.

function Section({ n, title, children }: { n: string; title: string; children: React.ReactNode }) {
  return (
    <section className="mb-9">
      <h2 className="flex items-baseline gap-3 mb-3">
        <span className="font-mono text-[11px] text-[var(--accent)] tabular-nums">{n}</span>
        <span className="text-lg font-light text-[var(--ink)]">{title}</span>
      </h2>
      <div className="text-[14px] text-[var(--ink-2)] leading-relaxed space-y-3 max-w-3xl">{children}</div>
    </section>
  );
}

export function ObservatorioMetodologiaPage() {
  const t = useT();

  const SOURCES: { acr: string; name: string; role: string }[] = [
    { acr: "V-Dem", name: "Varieties of Democracy", role: t("routes-governance-observatorio-metodologia.source_vdem_role") },
    { acr: "WGI", name: t("routes-governance-observatorio-metodologia.source_wgi_name"), role: t("routes-governance-observatorio-metodologia.source_wgi_role") },
    { acr: "WJP", name: "World Justice Project · Rule of Law Index", role: t("routes-governance-observatorio-metodologia.source_wjp_role") },
    { acr: "IDEA", name: "International IDEA · Global State of Democracy", role: t("routes-governance-observatorio-metodologia.source_idea_role") },
    { acr: "BTI", name: "Bertelsmann Transformation Index", role: t("routes-governance-observatorio-metodologia.source_bti_role") },
    { acr: "TI-CPI", name: "Transparency International · Corruption Perceptions Index", role: t("routes-governance-observatorio-metodologia.source_ticpi_role") },
    { acr: "OWID", name: t("routes-governance-observatorio-metodologia.source_owid_name"), role: t("routes-governance-observatorio-metodologia.source_owid_role") },
    { acr: "IBP", name: "International Budget Partnership · Open Budget Survey", role: t("routes-governance-observatorio-metodologia.source_ibp_role") },
    { acr: "IEF", name: "Heritage Foundation · Index of Economic Freedom", role: t("routes-governance-observatorio-metodologia.source_ief_role") },
    { acr: "RSF", name: t("routes-governance-observatorio-metodologia.source_rsf_name"), role: t("routes-governance-observatorio-metodologia.source_rsf_role") },
  ];

  return (
    <div className="min-h-[100svh] flex flex-col bg-[var(--bg)]">
      <TopNav crumb={`${t("nav.governance")} · observatorio · ${t("routes-governance-observatorio-metodologia.crumb_metodologia")}`} />
      <GovernanceNav />

      <main className="max-w-[1400px] mx-auto px-6 py-8 pb-24 md:pb-12 w-full">
        <header className="mb-8 max-w-3xl">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)] mb-3">
            {t("routes-governance-observatorio-metodologia.eyebrow")}
          </p>
          <h1 className="text-2xl md:text-3xl font-light text-[var(--ink)] leading-tight mb-3">
            {t("routes-governance-observatorio-metodologia.h1")}
          </h1>
          <p className="text-[14px] text-[var(--ink-2)] leading-relaxed">
            {t("routes-governance-observatorio-metodologia.intro")}
          </p>
        </header>

        <Section n="01" title={t("routes-governance-observatorio-metodologia.s1_title")}>
          <p>
            {t("routes-governance-observatorio-metodologia.s1_p1_a")}
            <strong className="text-[var(--ink)]">{t("routes-governance-observatorio-metodologia.s1_strong_1")}</strong>
            {", "}
            <strong className="text-[var(--ink)]">{t("routes-governance-observatorio-metodologia.s1_strong_2")}</strong>
            {t("routes-governance-observatorio-metodologia.s1_connector_e")}
            <strong className="text-[var(--ink)]">{t("routes-governance-observatorio-metodologia.s1_strong_3")}</strong>
            {t("routes-governance-observatorio-metodologia.s1_p1_end")}
          </p>
          <p>
            {t("routes-governance-observatorio-metodologia.s1_p2")}
          </p>
        </Section>

        <Section n="02" title={t("routes-governance-observatorio-metodologia.s2_title")}>
          <p>
            {t("routes-governance-observatorio-metodologia.s2_p1_a")}
            <strong className="text-[var(--ink)]">{t("routes-governance-observatorio-metodologia.s2_strong")}</strong>
            {t("routes-governance-observatorio-metodologia.s2_p1_b")}
          </p>
        </Section>

        <Section n="03" title={t("routes-governance-observatorio-metodologia.s3_title")}>
          <p>
            {t("routes-governance-observatorio-metodologia.s3_p1")}
          </p>
          <p className="font-mono text-[12px] text-[var(--ink)] bg-[var(--bg-soft)] border border-[var(--hairline)] rounded-md p-3">
            {t("routes-governance-observatorio-metodologia.s3_code")}
          </p>
          <p>
            {t("routes-governance-observatorio-metodologia.s3_p2")}
          </p>
        </Section>

        <Section n="04" title={t("routes-governance-observatorio-metodologia.s4_title")}>
          <p>
            {t("routes-governance-observatorio-metodologia.s4_p1")}
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong className="text-[var(--ink)]">{t("routes-governance-observatorio-metodologia.s4_li1_strong")}</strong>{t("routes-governance-observatorio-metodologia.s4_li1_rest")}</li>
            <li><strong className="text-[var(--ink)]">{t("routes-governance-observatorio-metodologia.s4_li2_strong")}</strong>{t("routes-governance-observatorio-metodologia.s4_li2_rest")}</li>
            <li><strong className="text-[var(--ink)]">{t("routes-governance-observatorio-metodologia.s4_li3_strong")}</strong>{t("routes-governance-observatorio-metodologia.s4_li3_rest")}</li>
          </ul>
          <p>
            {t("routes-governance-observatorio-metodologia.s4_p2")}
          </p>
        </Section>

        <Section n="05" title={t("routes-governance-observatorio-metodologia.s5_title")}>
          <p>
            {t("routes-governance-observatorio-metodologia.s5_p1_a")}
            <strong className="text-[var(--ink)]">{t("routes-governance-observatorio-metodologia.s5_p1_strong")}</strong>
            {t("routes-governance-observatorio-metodologia.s5_p1_b")}
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>{t("routes-governance-observatorio-metodologia.s5_li1_a")}<strong className="text-[var(--ink)]">{t("routes-governance-observatorio-metodologia.s5_li1_strong")}</strong>{t("routes-governance-observatorio-metodologia.s5_li1_b")}</li>
            <li>{t("routes-governance-observatorio-metodologia.s5_li2")}</li>
            <li>{t("routes-governance-observatorio-metodologia.s5_li3")}</li>
            <li>{t("routes-governance-observatorio-metodologia.s5_li4")}</li>
          </ul>
          <p>
            {t("routes-governance-observatorio-metodologia.s5_p2")}
          </p>
        </Section>

        <Section n="06" title={t("routes-governance-observatorio-metodologia.s6_title")}>
          <div className="border border-[var(--hairline)] rounded-lg overflow-hidden">
            {SOURCES.map((s, i) => (
              <div
                key={s.acr}
                className={`flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-4 px-4 py-2.5 ${i % 2 ? "bg-[var(--bg-soft)]" : ""}`}
              >
                <span className="font-mono text-[11px] text-[var(--accent)] w-16 shrink-0">{s.acr}</span>
                <span className="text-[13px] text-[var(--ink)] sm:w-72 shrink-0">{s.name}</span>
                <span className="text-[12px] text-[var(--ink-3)]">{s.role}</span>
              </div>
            ))}
          </div>
        </Section>

        <footer className="mt-6 pt-4 border-t border-[var(--hairline)] max-w-3xl">
          <a href="/gobernanza/observatorio" className="font-mono text-[11px] uppercase tracking-wider text-[var(--accent)] hover:underline">
            {t("routes-governance-observatorio-metodologia.footer_back")}
          </a>
        </footer>
      </main>
    </div>
  );
}
