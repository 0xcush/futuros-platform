import { Component, useEffect, useMemo, useState, useCallback, type ReactNode } from "react";
import { Link, useParams, useSearch, useNavigate } from "@tanstack/react-router";
import type { PilotArchetype, PilotTemplate } from "@/types/pilot";
import { simulate, defaultSliderState, normalizeFinancingShares, clampSliderState } from "@/lib/pilot-engine";
import { loadArchetype } from "@/lib/pilot-archetype";
import { track } from "@/lib/analytics";
import { investmentTier, tierMeta } from "@/lib/investment-stage";
import { CapitalStack } from "@/components/pilot/CapitalStack";
import { CountryMacroContext } from "@/components/pilot/CountryMacroContext";
import { Configurator } from "@/components/pilot/Configurator";
import { KpiPanel } from "@/components/pilot/KpiPanel";
import { Bankability15 } from "@/components/pilot/Bankability15";
import { RiskRegister } from "@/components/pilot/RiskRegister";
import { DecisionMakers } from "@/components/pilot/DecisionMakers";
import { DecisionMakerMap } from "@/components/persona/DecisionMakerMap";
import { FinancingSankey } from "@/components/pilot/FinancingSankey";
import { FinancingInstruments } from "@/components/pilot/FinancingInstruments";
import { PdfButton } from "@/components/pilot/PdfButton";
import { TheoryOfChange } from "@/components/pilot/TheoryOfChange";
import { ValueChain } from "@/components/pilot/ValueChain";
import { StakeholderNetwork } from "@/components/pilot/StakeholderNetwork";
import { ImpactPyramid } from "@/components/pilot/ImpactPyramid";
import { SensitivityTornado } from "@/components/pilot/SensitivityTornado";
import { CashflowChart } from "@/components/pilot/CashflowChart";
import {
  ProblemStatement,
  MechanismNarrative,
  ComparableCases,
  TechnicalArchitecture,
  RegulatoryPathway,
  ExitStrategy,
  MonitoringPlan,
  FurtherReading,
  VerificationLedger,
  ClampedProse,
} from "@/components/pilot/ArchetypeSections";
import { TopNav } from "@/components/TopNav";
import { useCitations } from "@/components/citations/CitationDrawer";
import { paramBySlug } from "@/data/parameters";
import { countryName, paramName } from "@/lib/localize-geo";
import { fieldStatusLabelKey, isFieldStatus } from "@/lib/pilot-stage";
import { useT, useLang } from "@/i18n/I18nProvider";
import { pilotName, pilotPitchParts } from "@/lib/pilot-i18n";
import { parsePilotTemplate } from "@/lib/pilot-validate";
import type { ParameterSlug } from "@/shared";
import { ListSkeleton } from "@/components/ui/ListSkeleton";

export function PilotoDetailPage() {
  const t = useT();
  const { lang } = useLang();
  const { slug } = useParams({ strict: false }) as { slug: string };
  const search = useSearch({ strict: false }) as Record<string, string | number | undefined>;
  const navigate = useNavigate();
  const { registerCitations } = useCitations();

  const [template, setTemplate] = useState<PilotTemplate | null>(null);
  const [archetype, setArchetype] = useState<PilotArchetype | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<Record<string, number>>({});
  const [shareCopied, setShareCopied] = useState(false);

  // Load template once per slug. Hydrate slider state from URL search params.
  // Then fetch the archetype (cached in module scope) so all variants of the
  // same archetype reuse the same JSON.
  useEffect(() => {
    let cancelled = false;
    setTemplate(null); setArchetype(null); setError(null);
    fetch(`/data/pilots/${slug}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((raw) => {
        if (cancelled) return;
        // Validate before rendering: a partial/malformed-but-HTTP-200 pilot
        // would otherwise throw synchronously inside simulate()/sections and
        // white-screen the page (the .catch below only sees fetch errors).
        const tpl = parsePilotTemplate(raw);
        if (!tpl) throw new Error("invalid pilot template");
        setTemplate(tpl);
        // Which bankable pilots draw decision-maker attention. Fires once per
        // successful load (the [slug] dep re-runs the effect on navigation).
        track("pilot_view", {
          slug: tpl.slug,
          archetype: tpl.archetype,
          parameter: tpl.parameter_primary,
          country: tpl.country_primary_iso3,
        });
        setState(hydrateFromSearch(tpl, search));
        loadArchetype(tpl).then((arc) => {
          if (cancelled) return;
          setArchetype(arc);
          // Register the archetype's source records so citation chips
          // (metrics rail, comparable cases, verification ledger) resolve to
          // the specific source instead of falling back to plain text.
          if (arc?.citations?.length) registerCitations(arc.citations);
        });
      })
      .catch((e) => { if (!cancelled) setError(String(e)); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  // Push slider state into URL whenever it changes (replace, no history spam).
  const updateState = useCallback((next: Record<string, number>) => {
    setState(next);
    if (!template) return;
    const defaults = defaultSliderState(template);
    navigate({
      to: "/pilotos/$slug",
      params: { slug },
      // Preserve other search keys (lang, etc.); only overwrite slider keys.
      search: (prev: Record<string, unknown>) => {
        const out: Record<string, unknown> = { ...prev };
        for (const s of template.sliders) {
          if (next[s.key] != null && next[s.key] !== defaults[s.key]) {
            out[s.key] = String(next[s.key]);
          } else {
            delete out[s.key];
          }
        }
        return out;
      },
      replace: true,
    });
  }, [navigate, slug, template]);

  const kpis = useMemo(() => template ? simulate(template, state) : null, [template, state]);
  const fin = useMemo(() => normalizeFinancingShares(state), [state]);

  const onShare = useCallback(() => {
    if (typeof window === "undefined") return;
    try {
      navigator.clipboard.writeText(window.location.href);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 1800);
    } catch {
      window.prompt("Copy this link:", window.location.href);
    }
  }, []);

  if (error) {
    return (
      <ErrorShell t={t}>
        Piloto no encontrado: <span className="font-mono">{slug}</span>
      </ErrorShell>
    );
  }
  if (!template || !kpis) {
    return <LoadingShell />;
  }

  const param = paramBySlug(template.parameter_primary);
  const pitch = pilotPitchParts(template, lang);
  const tier = investmentTier(template);
  const tm = tierMeta(tier);

  // Jump targets for the sticky section nav — gated on the same data presence
  // checks the section components use, so no chip ever points at nothing.
  const has = (x?: unknown[]) => Array.isArray(x) && x.length > 0;
  const toc: { id: string; label: string }[] = [
    has(archetype?.problem_statement) && { id: "sec-problema", label: t("pilots.section.problem_statement") },
    has(archetype?.mechanism_narrative) && { id: "sec-mecanismo", label: t("pilots.section.mechanism") },
    has(archetype?.beneficiaries) && { id: "sec-impacto", label: t("pilots.section.impact_pyramid") },
    has(archetype?.comparable_cases) && { id: "sec-casos", label: t("pilots.section.comparable_cases") },
    has(archetype?.technical_architecture?.nodes) && { id: "sec-arquitectura", label: t("pilots.section.technical_architecture") },
    has(archetype?.regulatory_pathway) && { id: "sec-regulatorio", label: t("pilots.section.regulatory_pathway") },
    has(archetype?.monitoring_plan) && { id: "sec-monitoreo", label: t("pilots.section.monitoring_plan") },
    has(template.bankability) && { id: "sec-bankability", label: t("pilots.section.bankability") },
    has(template.risks) && { id: "sec-riesgos", label: t("pilots.section.risks") },
    has(template.financing) && { id: "sec-financiamiento", label: t("pilots.section.financing") },
    has(archetype?.verifications) && { id: "sec-verificacion", label: t("pilots.section.verification") },
  ].filter(Boolean) as { id: string; label: string }[];

  return (
    <div className="min-h-[100svh] bg-[var(--paper)] text-[var(--ink)]">
      <TopNav
        crumb={
          <span className="flex items-center gap-2">
            <Link
              to="/pilotos"
              className="tap-target text-[var(--accent)] hover:text-[var(--accent-2)]"
            >
              ← {t("nav.pilots").toLowerCase()}
            </Link>
            <span className="text-[var(--ink-3)] truncate">{slug}</span>
          </span>
        }
      />

      {/* Hero. Carries data-tour="pilot-hero": the onboarding tour's pilots beat
          spotlights this band, and it has to be an element that FRAMES
          something. The marker used to sit on the page root, which is
          min-h-[100svh], so the measured rect filled the viewport and the
          spotlight's dim painted off-screen entirely. This band is rendered on
          first paint (it needs only `template`) and is a few hundred pixels
          tall, so the cutout reads as a cutout. */}
      <section
        data-tour="pilot-hero"
        className="px-4 sm:px-6 pt-6 pb-4 border-b border-[var(--hairline)]"
      >
        <div className="flex items-start justify-between gap-6 flex-wrap">
          <div className="flex-1 sm:min-w-[320px]">
            <div className="flex items-center flex-wrap gap-x-3 gap-y-1 mb-2 text-[10px] font-mono uppercase tracking-wider text-[var(--ink-3)]">
              <span><span className="text-[var(--accent)] mr-1">{param?.icon ?? "○"}</span>{paramName(template.parameter_primary, lang)}</span>
              <span>·</span>
              <span>{countryName(template.country_primary_iso3, lang) || template.country_primary_iso3}</span>
              <span>·</span>
              <span>{template.owner}</span>
              {isFieldStatus(template.field_status) && (
                <>
                  <span>·</span>
                  <span className="text-[var(--accent-2)]">{t(fieldStatusLabelKey(template.field_status))}</span>
                </>
              )}
              <span>·</span>
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] border ${tm.tone}`}
                title={t("pilots.tier.note")}
              >
                <span aria-hidden style={{ color: tm.accentVar }}>{tm.glyph}</span>
                {t(tm.labelKey)}
              </span>
            </div>
            <h1 className="text-xl text-[var(--ink)] mb-3 max-w-[64ch] leading-tight">{pilotName(template, lang)}</h1>
            <p className="text-[var(--ink-2)] text-sm leading-snug max-w-[78ch]">{pitch.lead}</p>
            {pitch.chips.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2.5 max-w-[88ch]">
                {pitch.chips.map((c, i) => (
                  <span
                    key={i}
                    className="font-mono text-[11px] leading-snug text-[var(--ink-2)] border border-[var(--hairline)] bg-[var(--bg)] px-2 py-1 rounded-[2px]"
                  >
                    {c}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="w-full sm:w-[260px] shrink-0 space-y-2">
            <PdfButton template={template} kpis={kpis} archetype={archetype} />
            <button
              onClick={onShare}
              className="tap-target-block w-full text-[10px] font-mono uppercase tracking-wider border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--accent-2)] py-2 rounded-[2px] transition-colors"
            >
              {shareCopied ? `✓ ${t("pilots.detail.share_copied")}` : t("pilots.detail.share")}
            </button>
            <div className="text-[10px] font-mono text-[var(--ink-3)] text-center">
              {t("pilots.detail.draft_warning")}
            </div>
          </div>
        </div>
      </section>

      <SectionToc entries={toc} />

      {/* Body */}
      {/* minmax(0,1fr), not 1fr: a bare `1fr` track has an automatic minimum of
          min-content, so one un-wrappable descendant widens the whole grid and
          pushes the sidebar past the window. Measured at 1440px on
          /pilotos/sovereign-cloud-chl-einno: the track sized to 1225px and the
          <aside> ended at x=1627; with minmax(0,1fr) the track is 1012px and
          the aside ends inside the viewport. */}
      <main className="px-4 sm:px-6 py-6 pb-24 md:pb-12 grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px] gap-4">
        <SectionBoundary t={t}>
        <div className="space-y-4 order-2 xl:order-1">
          {/* Archetype-level deep content. Each section is a no-op if its
              data is missing on this archetype, so the layout degrades
              gracefully for pilots that haven't been authored yet. */}
          {archetype && (
            <>
              <div id="sec-problema" className="scroll-mt-28">
                <ProblemStatement
                  paragraphs={archetype.problem_statement}
                  metrics={archetype.problem_metrics}
                />
              </div>
              <div id="sec-mecanismo" className="scroll-mt-28">
                <MechanismNarrative paragraphs={archetype.mechanism_narrative} />
              </div>
              <TheoryOfChange columns={archetype.theory_of_change} />
              <ValueChain steps={archetype.value_chain} />
              <div id="sec-impacto" className="scroll-mt-28">
                <ImpactPyramid tiers={archetype.beneficiaries} />
              </div>
              <StakeholderNetwork
                nodes={archetype.stakeholder_graph?.nodes}
                edges={archetype.stakeholder_graph?.edges}
              />
              <SensitivityTornado factors={archetype.sensitivity} />
              <div id="sec-casos" className="scroll-mt-28">
                <ComparableCases cases={archetype.comparable_cases} />
              </div>
              <div id="sec-arquitectura" className="scroll-mt-28">
                <TechnicalArchitecture
                  nodes={archetype.technical_architecture?.nodes}
                  edges={archetype.technical_architecture?.edges}
                />
              </div>
              <div id="sec-regulatorio" className="scroll-mt-28">
                <RegulatoryPathway steps={archetype.regulatory_pathway} />
              </div>
              <ExitStrategy phases={archetype.exit_strategy} />
              <div id="sec-monitoreo" className="scroll-mt-28">
                <MonitoringPlan kpis={archetype.monitoring_plan} />
              </div>
            </>
          )}

          {/* Cashflow lives OUTSIDE the archetype block on purpose. cashflowSeries()
              consumes only economics + slider state — data every valid record has —
              so gating it on the archetype hid the page's most persuasive chart from
              every pilot whose archetype file happened to be missing. */}
          <CashflowChart template={template} state={state} />

          <div id="sec-bankability" className="scroll-mt-28">
            <Bankability15 checks={template.bankability} />
          </div>
          <DecisionMakers list={template.decision_makers} />
          {/* Named decision-makers, when available for this iso3 × parameter. */}
          <DecisionMakerMap
            iso3={template.country_primary_iso3}
            parameter={template.parameter_primary as ParameterSlug}
            limit={5}
          />
          <div id="sec-riesgos" className="scroll-mt-28">
            <RiskRegister risks={template.risks} />
          </div>
          <CountryMacroContext iso3={template.country_primary_iso3} />
          <div id="sec-financiamiento" className="scroll-mt-28 space-y-4">
            <FinancingSankey
              edges={template.financing}
              dfiShare={fin.dfi}
              privShare={fin.priv}
              pubShare={fin.pub}
            />
            <CapitalStack
              dfiShare={fin.dfi}
              privShare={fin.priv}
              pubShare={fin.pub}
              instrumentSlugs={template.financing_instruments}
              parameterSlug={template.parameter_primary}
              capex={template.economics.capex_base_usd}
            />
          </div>
          <FinancingInstruments
            slugs={template.financing_instruments}
            parameterSlug={template.parameter_primary}
            pilotCapex={template.economics.capex_base_usd}
          />

          {archetype && (
            <>
              <FurtherReading archetype={archetype} />
              <div id="sec-verificacion" className="scroll-mt-28">
                <VerificationLedger archetype={archetype} />
              </div>
            </>
          )}

          <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4 md:p-5 text-[13px] text-[var(--ink-2)] leading-relaxed">
            <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)] mb-3">
              {t("pilots.section.notes")}
            </h3>
            <ClampedProse texts={[template.methodology_notes]} className="mb-3 space-y-3" />
            {template.citations.length > 0 && <CitationsBar ids={template.citations} />}
          </section>
        </div>
        </SectionBoundary>

        <aside className="space-y-4 order-1 xl:order-2">
          <Configurator template={template} state={state} onChange={updateState} />
          <KpiPanel kpis={kpis} />
        </aside>
      </main>
    </div>
  );
}

/**
 * Error boundary for the detail body. If any deep section throws while
 * rendering (e.g. an unforeseen data shape the validator didn't normalize),
 * the configurator/KPI sidebar and the hero stay intact and the reader sees a
 * small notice instead of a white screen.
 */
class SectionBoundary extends Component<
  { children: ReactNode; t: (k: string) => string },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) {
      return (
        <div className="order-2 xl:order-1 bg-[var(--paper)] border border-[var(--bad-soft)] rounded-[2px] p-5 text-[13px] text-[var(--ink-2)]">
          {this.props.t("pilots.detail.section_error")}
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * Sticky horizontal section nav under the TopNav. Scroll-spy via
 * IntersectionObserver: the active chip is the section whose top sits in the
 * upper third of the viewport. Chips smooth-scroll to anchors that carry
 * scroll-mt for the sticky offsets.
 */
function SectionToc({ entries }: { entries: { id: string; label: string }[] }) {
  const [active, setActive] = useState<string | null>(null);
  const key = entries.map((e) => e.id).join("|");
  useEffect(() => {
    if (typeof window === "undefined" || entries.length === 0) return;
    const obs = new IntersectionObserver(
      (obsEntries) => {
        const vis = obsEntries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (vis[0]) setActive(vis[0].target.id);
      },
      { rootMargin: "-96px 0px -65% 0px" }
    );
    for (const e of entries) {
      const el = document.getElementById(e.id);
      if (el) obs.observe(el);
    }
    return () => obs.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (entries.length === 0) return null;
  return (
    <nav
      className="sticky top-12 z-20 border-b border-[var(--hairline)] bg-[var(--paper)]/95 backdrop-blur-sm overflow-x-auto"
      style={{ WebkitOverflowScrolling: "touch" }}
      aria-label="Secciones"
    >
      <div className="flex gap-1 px-4 sm:px-6 py-1.5 w-max">
        {entries.map((e) => (
          <button
            key={e.id}
            onClick={() =>
              document.getElementById(e.id)?.scrollIntoView({ behavior: "smooth", block: "start" })
            }
            className={`tap-target whitespace-nowrap font-mono text-[10px] uppercase tracking-wider px-2.5 py-1 rounded-[2px] transition-colors ${
              active === e.id
                ? "text-[var(--accent-2)] bg-[var(--accent-soft)]"
                : "text-[var(--ink-3)] hover:text-[var(--ink-2)]"
            }`}
          >
            {e.label}
          </button>
        ))}
      </div>
    </nav>
  );
}

/** Resolve template citation IDs through the CitationDrawer (provider-supplied). */
function CitationsBar({ ids }: { ids: string[] }) {
  const t = useT();
  const { resolve, open } = useCitations();

  return (
    <div className="text-[11px] font-mono text-[var(--ink-3)] leading-relaxed">
      {t("pilots.section.citations")}:{" "}
      {ids.map((id, i) => {
        const c = resolve(id);
        return (
          <span key={id}>
            {i > 0 && " · "}
            {c ? (
              <button
                onClick={() => open(c)}
                className="text-[var(--accent-2)] hover:text-[var(--accent)] underline-offset-2 hover:underline"
              >
                {id}
              </button>
            ) : (
              <span title="Cita ausente del catálogo — no se sintetiza">{id}</span>
            )}
          </span>
        );
      })}
    </div>
  );
}

/** Hydrate slider state from search params. Falls back to template defaults, clamps to bounds. */
function hydrateFromSearch(
  template: PilotTemplate,
  search: Record<string, string | number | undefined>
): Record<string, number> {
  const out: Record<string, number> = {};
  const defaults = defaultSliderState(template);
  for (const s of template.sliders) {
    const raw = search?.[s.key];
    if (raw == null || raw === "") {
      out[s.key] = defaults[s.key];
    } else {
      const n = Number(raw);
      out[s.key] = Number.isFinite(n) ? n : defaults[s.key];
    }
  }
  return clampSliderState(template, out);
}

function ErrorShell({ children, t }: { children: React.ReactNode; t: (k: string, p?: Record<string, string | number>) => string }) {
  void t;
  return (
    <div className="min-h-[100svh] bg-[var(--paper)] text-[var(--ink)] flex flex-col">
      <TopNav
        crumb={
          <Link
            to="/pilotos"
            className="tap-target text-[var(--accent)] hover:text-[var(--accent-2)]"
          >
            ← pilotos
          </Link>
        }
      />
      <div className="flex-1 grid place-items-center text-[var(--ink-2)] text-sm font-mono pb-24 md:pb-12">
        {children}
      </div>
    </div>
  );
}

function LoadingShell() {
  return (
    <div className="min-h-[100svh] bg-[var(--paper)] text-[var(--ink)] flex flex-col">
      <TopNav
        crumb={
          <Link
            to="/pilotos"
            className="tap-target text-[var(--accent)] hover:text-[var(--accent-2)]"
          >
            ← pilotos
          </Link>
        }
      />
      <main className="flex-1 px-4 sm:px-6 py-6 pb-24 md:pb-12 max-w-[1400px] w-full mx-auto space-y-6">
        <div className="space-y-2">
          <div className="skeleton h-3 w-32" />
          <div className="skeleton h-6 w-3/4 max-w-[64ch]" />
          <div className="skeleton h-4 w-2/3 max-w-[78ch]" />
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px] gap-4">
          <div className="space-y-3">
            <ListSkeleton rows={6} />
            <ListSkeleton rows={4} />
          </div>
          <div className="space-y-2">
            <div className="skeleton h-32 w-full" />
            <div className="skeleton h-48 w-full" />
          </div>
        </div>
      </main>
    </div>
  );
}
