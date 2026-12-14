import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { SOURCE_REGISTRY } from "@/lib/source-registry";
import { useLang, useT } from "@/i18n/I18nProvider";
import { paramName } from "@/lib/localize-geo";
import { TopNav } from "@/components/TopNav";

interface FalsificationEntry {
  id: string;
  citation_id: string;
  claim: string;
  prior_value: string;
  corrected_value: string;
  date: string;
  diff: string;
  reason: string;
  source_url?: string;
}

interface ParamCard {
  slug: string;
  description: string;
  indicators: string[]; // ~5 each
  sources: string[];    // acronyms drawn from SOURCE_REGISTRY
}

// description / indicators hold i18n key suffixes resolved via t() at render. The
// card TITLE is deliberately not among them: the eje name comes from the canonical
// label authority (`paramName`), so this page cannot drift from the rest of the app
// — the local copy it replaces read "Labor and Economy" in English.
const PARAMETERS: ParamCard[] = [
  {
    slug: "salud",
    description: "routes-metodologia.param_salud_desc",
    indicators: [
      "routes-metodologia.param_salud_ind_0",
      "routes-metodologia.param_salud_ind_1",
      "routes-metodologia.param_salud_ind_2",
      "routes-metodologia.param_salud_ind_3",
      "routes-metodologia.param_salud_ind_4",
    ],
    sources: ["WB", "PAHO", "OECD"],
  },
  {
    slug: "educacion",
    description: "routes-metodologia.param_educacion_desc",
    indicators: [
      "routes-metodologia.param_educacion_ind_0",
      "routes-metodologia.param_educacion_ind_1",
      "routes-metodologia.param_educacion_ind_2",
      "routes-metodologia.param_educacion_ind_3",
      "routes-metodologia.param_educacion_ind_4",
    ],
    sources: ["WB", "OECD", "ECLAC"],
  },
  {
    slug: "trabajo-economia",
    description: "routes-metodologia.param_trabajo_desc",
    indicators: [
      "routes-metodologia.param_trabajo_ind_0",
      "routes-metodologia.param_trabajo_ind_1",
      "routes-metodologia.param_trabajo_ind_2",
      "routes-metodologia.param_trabajo_ind_3",
      "routes-metodologia.param_trabajo_ind_4",
    ],
    sources: ["WB", "ECLAC", "INEGI", "IBGE", "INDEC", "DANE"],
  },
  {
    slug: "seguridad",
    description: "routes-metodologia.param_seguridad_desc",
    indicators: [
      "routes-metodologia.param_seguridad_ind_0",
      "routes-metodologia.param_seguridad_ind_1",
      "routes-metodologia.param_seguridad_ind_2",
      "routes-metodologia.param_seguridad_ind_3",
      "routes-metodologia.param_seguridad_ind_4",
    ],
    sources: ["WB", "PAHO", "ECLAC", "CURATED"],
  },
  {
    slug: "justicia-estado-derecho",
    description: "routes-metodologia.param_justicia_desc",
    indicators: [
      "routes-metodologia.param_justicia_ind_0",
      "routes-metodologia.param_justicia_ind_1",
      "routes-metodologia.param_justicia_ind_2",
      "routes-metodologia.param_justicia_ind_3",
      "routes-metodologia.param_justicia_ind_4",
    ],
    sources: ["OECD", "CURATED", "WB"],
  },
  {
    slug: "medio-ambiente-clima",
    description: "routes-metodologia.param_medio_ambiente_desc",
    indicators: [
      "routes-metodologia.param_medio_ambiente_ind_0",
      "routes-metodologia.param_medio_ambiente_ind_1",
      "routes-metodologia.param_medio_ambiente_ind_2",
      "routes-metodologia.param_medio_ambiente_ind_3",
      "routes-metodologia.param_medio_ambiente_ind_4",
    ],
    sources: ["WB", "OECD", "ECLAC"],
  },
  {
    slug: "infraestructura",
    description: "routes-metodologia.param_infraestructura_desc",
    indicators: [
      "routes-metodologia.param_infraestructura_ind_0",
      "routes-metodologia.param_infraestructura_ind_1",
      "routes-metodologia.param_infraestructura_ind_2",
      "routes-metodologia.param_infraestructura_ind_3",
      "routes-metodologia.param_infraestructura_ind_4",
    ],
    sources: ["WB", "IDB", "ECLAC"],
  },
  {
    slug: "innovacion-soberania-tecnologica",
    description: "routes-metodologia.param_innovacion_desc",
    indicators: [
      "routes-metodologia.param_innovacion_ind_0",
      "routes-metodologia.param_innovacion_ind_1",
      "routes-metodologia.param_innovacion_ind_2",
      "routes-metodologia.param_innovacion_ind_3",
      "routes-metodologia.param_innovacion_ind_4",
    ],
    sources: ["WB", "OECD", "CURATED", "IDB"],
  },
  {
    slug: "cohesion-social-inclusion",
    description: "routes-metodologia.param_cohesion_desc",
    indicators: [
      "routes-metodologia.param_cohesion_ind_0",
      "routes-metodologia.param_cohesion_ind_1",
      "routes-metodologia.param_cohesion_ind_2",
      "routes-metodologia.param_cohesion_ind_3",
      "routes-metodologia.param_cohesion_ind_4",
    ],
    sources: ["ECLAC", "WB", "CURATED"],
  },
  {
    slug: "gobernanza-democratica",
    description: "routes-metodologia.param_gobernanza_desc",
    indicators: [
      "routes-metodologia.param_gobernanza_ind_0",
      "routes-metodologia.param_gobernanza_ind_1",
      "routes-metodologia.param_gobernanza_ind_2",
      "routes-metodologia.param_gobernanza_ind_3",
      "routes-metodologia.param_gobernanza_ind_4",
    ],
    sources: ["OECD", "CURATED", "WB"],
  },
];

export function MetodologiaPage() {
  const t = useT();
  const { lang } = useLang();
  const [falsifications, setFalsifications] = useState<FalsificationEntry[]>([]);
  const [refreshMeta, setRefreshMeta] = useState<RefreshMeta | null>(null);

  useEffect(() => {
    fetch("/data/falsifications.json")
      .then((r) => (r.ok ? r.json() : { entries: [] }))
      .then((d) => setFalsifications(d.entries ?? []))
      .catch(() => setFalsifications([]));
  }, []);

  useEffect(() => {
    fetch("/data/refresh-meta.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: RefreshMeta | null) => setRefreshMeta(d))
      .catch(() => setRefreshMeta(null));
  }, []);

  return (
    // Shared chrome (STYLE_GUIDE §7): TopNav carries the crumb and lights the
    // METODOLOGÍA primary-nav link on desktop; below lg the root-mounted
    // MobileNav tab bar shows, with its "more" tab lit for this route, and
    // `pb-safe-nav` keeps the last section clear of it up to 1024px.
    <div className="min-h-[100svh] bg-bg text-ink flex flex-col">
      <TopNav crumb={t("routes-metodologia.breadcrumb_metodologia")} />
      <main className="flex-1 px-5 sm:px-6 py-6 sm:py-8 pb-safe-nav">
      <div className="max-w-[68ch] mx-auto">
        <header className="mb-12">
          <h1 className="text-3xl md:text-4xl font-medium tracking-tight mb-3">
            {t("routes-metodologia.header_title")}
          </h1>
          <p className="text-ink-mute leading-relaxed max-w-3xl mb-4">
            {t("routes-metodologia.header_intro")}
          </p>
          <div className="flex flex-wrap gap-3 text-xs">
            <Link
              to="/resumen"
              className="font-mono px-3 py-1.5 border border-cite/40 text-cite hover:bg-cite/10"
            >
              {t("routes-metodologia.link_resumen")}
            </Link>
            <Link
              to="/simulaciones"
              className="font-mono px-3 py-1.5 border border-cite/40 text-cite hover:bg-cite/10"
            >
              {t("routes-metodologia.link_simulaciones")}
            </Link>
            <Link
              to="/datos-abiertos"
              className="font-mono px-3 py-1.5 border border-line text-ink-mute hover:text-ink hover:border-ink-mute"
            >
              {t("routes-metodologia.link_datos")}
            </Link>
            <Link
              to="/admin/inconsistencies"
              className="font-mono px-3 py-1.5 border border-line text-ink-mute hover:text-ink hover:border-ink-mute"
            >
              {t("routes-metodologia.link_inconsistencias")}
            </Link>
          </div>
        </header>

        {/* §1 — 10 parameter protocol */}
        <Section
          number="§1"
          title={t("routes-metodologia.s1_title")}
          subtitle={t("routes-metodologia.s1_subtitle")}
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {PARAMETERS.map((p) => (
              <article
                key={p.slug}
                className="panel-soft p-5 flex flex-col"
              >
                <header className="mb-3">
                  <div className="kicker text-ink-dim mb-1">{p.slug}</div>
                  <h3 className="text-base font-medium text-ink">{paramName(p.slug, lang)}</h3>
                </header>
                <p className="text-xs text-ink-mute leading-relaxed mb-3">
                  {t(p.description)}
                </p>
                <ul className="text-xs space-y-1 mb-4">
                  {p.indicators.map((ind) => (
                    <li key={ind} className="flex items-baseline gap-2">
                      <span className="font-mono text-ink-dim">·</span>
                      <span className="text-ink">{t(ind)}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-auto flex flex-wrap gap-1.5">
                  {p.sources.map((s) => (
                    <span
                      key={s}
                      className="font-mono text-[10px] px-1.5 py-0.5 border border-line text-ink-mute"
                      title={SOURCE_REGISTRY[s as keyof typeof SOURCE_REGISTRY]?.full ?? s}
                    >
                      {SOURCE_REGISTRY[s as keyof typeof SOURCE_REGISTRY]?.acronym ?? s}
                    </span>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </Section>

        {/* §2 — composite scoring formula */}
        <Section
          number="§2"
          title={t("routes-metodologia.s2_title")}
          subtitle={t("routes-metodologia.s2_subtitle")}
        >
          <div className="panel-soft p-5">
            <div className="font-mono text-sm text-ink leading-relaxed bg-bg p-4 border border-line mb-4 overflow-x-auto">
              <div>
                n<sub>i,c,t</sub> = clamp<sub>[0,100]</sub>( (x<sub>i,c,t</sub> − P5<sub>i</sub>) / (P95<sub>i</sub> − P5<sub>i</sub>) × 100 )
              </div>
              <div>
                S<sub>p,c,t</sub> = (1/|I<sub>p,c</sub>|) Σ<sub>i ∈ I<sub>p,c</sub></sub> n<sub>i,c,t</sub>
              </div>
              <div>
                Índice<sub>c,t</sub> = Σ<sub>p</sub> w<sub>p</sub> · S<sub>p,c,t</sub>{"   "}
                <span className="text-ink-dim">(w<sub>p</sub> = 1/10)</span>
              </div>
            </div>
            <ul className="text-xs text-ink-mute space-y-2 leading-relaxed">
              <li>
                <span className="font-mono text-ink">n<sub>i,c,t</sub></span>{" "}
                {t("routes-metodologia.s2_b1")}
              </li>
              <li>
                <span className="font-mono text-ink">P5<sub>i</sub>, P95<sub>i</sub></span>{" "}
                {t("routes-metodologia.s2_b2")}
              </li>
              <li>
                {t("routes-metodologia.s2_b3_1")}
                <code className="font-mono text-ink"> good_direction</code>{" "}
                {t("routes-metodologia.s2_b3_2")}
              </li>
              <li>
                <span className="font-mono text-ink">S<sub>p,c,t</sub>, w<sub>p</sub></span>{" "}
                {t("routes-metodologia.s2_b4")}
              </li>
              <li>{t("routes-metodologia.s2_b5")}</li>
            </ul>
            <p className="text-xs text-ink-mute leading-relaxed mt-4">
              {t("routes-metodologia.s2_refs_label")}{" "}
              <em>UNDP Human Development Report 2023 · Technical Notes</em>;
              OECD <em>Handbook on Constructing Composite Indicators</em>, 2008.
            </p>
          </div>
        </Section>

        {/* §3 — uncertainty bands */}
        <Section
          number="§3"
          title={t("routes-metodologia.s3_title")}
          subtitle={t("routes-metodologia.s3_subtitle")}
        >
          <div className="grid md:grid-cols-3 gap-4">
            <UncertaintyCard
              level={t("routes-metodologia.s3_alta_level")}
              tone="good"
              description={t("routes-metodologia.s3_alta_desc")}
            />
            <UncertaintyCard
              level={t("routes-metodologia.s3_media_level")}
              tone="warn"
              description={t("routes-metodologia.s3_media_desc")}
            />
            <UncertaintyCard
              level={t("routes-metodologia.s3_baja_level")}
              tone="bad"
              description={t("routes-metodologia.s3_baja_desc")}
            />
          </div>
          <p className="text-xs text-ink-mute leading-relaxed mt-4">
            {t("routes-metodologia.s3_note")}
          </p>
        </Section>

        {/* §4 — update cadence per source */}
        <Section
          number="§4"
          title={t("routes-metodologia.s4_title")}
          subtitle={t("routes-metodologia.s4_subtitle")}
        >
          <div className="panel-soft overflow-x-auto">
            <table className="w-full text-xs min-w-[520px]">
              <thead className="bg-bg-soft text-ink-dim font-mono">
                <tr>
                  <th className="text-left px-4 py-2.5">{t("routes-metodologia.s4_th_fuente")}</th>
                  <th className="text-left px-4 py-2.5">{t("routes-metodologia.s4_th_jurisdiccion")}</th>
                  <th className="text-left px-4 py-2.5">{t("routes-metodologia.s4_th_cadencia")}</th>
                  <th className="text-left px-4 py-2.5">{t("routes-metodologia.s4_th_tier")}</th>
                </tr>
              </thead>
              <tbody>
                {Object.values(SOURCE_REGISTRY)
                  .filter((s) => s.key !== "UNKNOWN")
                  .map((s) => (
                    <tr key={s.key} className="border-t border-line-soft">
                      <td className="px-4 py-2.5">
                        <div className="text-ink">{s.acronym}</div>
                        <div className="text-ink-dim text-[10px]">{s.full}</div>
                      </td>
                      <td className="px-4 py-2.5 text-ink-mute">{s.jurisdiction}</td>
                      <td className="px-4 py-2.5 text-ink-mute">{s.cadence}</td>
                      <td className="px-4 py-2.5 font-mono text-ink-mute">{s.tier}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </Section>

        {/* §5 — live ingestion ledger (the actual complement to §4's declared cadence) */}
        <Section
          number="§5"
          title={t("routes-metodologia.s5_title")}
          subtitle={t("routes-metodologia.s5_subtitle")}
        >
          <SourceCoverageSection meta={refreshMeta} />
        </Section>

        {/* §6 — falsification log */}
        <Section
          number="§6"
          title={t("routes-metodologia.s6_title")}
          subtitle={t("routes-metodologia.s6_subtitle")}
        >
          <div className="text-xs text-ink-mute leading-relaxed mb-4">
            {t("routes-metodologia.s6_report")}{" "}
            <Link to="/admin/inconsistencies" className="text-cite hover:underline">
              /admin/inconsistencies
            </Link>
            .
          </div>
          {falsifications.length === 0 ? (
            <div className="panel-soft p-5 text-xs text-ink-mute">
              {t("routes-metodologia.s6_empty")}
            </div>
          ) : (
            <ul className="space-y-3">
              {falsifications.map((f) => (
                <li key={f.id} className="panel-soft p-5">
                  <header className="flex items-baseline justify-between mb-2 flex-wrap gap-2">
                    <h3 className="text-sm text-ink font-medium">{f.claim}</h3>
                    <div className="flex items-baseline gap-3 font-mono text-[10px]">
                      <span className="text-ink-dim">{f.date}</span>
                      <span className="text-cite">{f.citation_id}</span>
                    </div>
                  </header>
                  <div className="font-mono text-xs mb-2">
                    <span className="text-bad line-through">{f.prior_value}</span>
                    <span className="text-ink-dim mx-2">→</span>
                    <span className="text-good">{f.corrected_value}</span>
                    <span className="text-warn ml-3">{f.diff}</span>
                  </div>
                  <p className="text-xs text-ink-mute leading-relaxed">{f.reason}</p>
                  {f.source_url && (
                    <a
                      href={f.source_url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] text-cite hover:underline mt-2 inline-block font-mono"
                    >
                      {f.source_url} ↗
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Section>

        {/* §7 — cite us */}
        <Section
          number="§7"
          title={t("routes-metodologia.s7_title")}
          subtitle={t("routes-metodologia.s7_subtitle")}
        >
          <div className="grid md:grid-cols-2 gap-4">
            <div className="panel-soft p-4">
              <div className="kicker text-ink-dim mb-2">APA</div>
              <p className="font-mono text-[11px] text-ink leading-relaxed">
                {t("routes-metodologia.s7_apa_author")} ({new Date().getFullYear()}).{" "}
                <em>{t("routes-metodologia.s7_apa_title")}</em>{" "}
                {t("routes-metodologia.s7_apa_suffix")}
              </p>
            </div>
            <div className="panel-soft p-4">
              <div className="kicker text-ink-dim mb-2">BibTeX</div>
              <pre className="font-mono text-[10px] text-ink leading-relaxed overflow-x-auto whitespace-pre">
{`@misc{futuros${new Date().getFullYear()},
  author       = {${t("routes-metodologia.s7_bib_author")}},
  title        = {${t("routes-metodologia.s7_bib_title")}},
  year         = {${new Date().getFullYear()}},
  howpublished = {\\url{https://futuros.xyz}},
  note         = {${t("routes-metodologia.s7_bib_note")}}
}`}
              </pre>
            </div>
          </div>
          <p className="text-xs text-ink-mute leading-relaxed mt-4">
            {t("routes-metodologia.s7_cite_note_1")} <span className="font-mono text-ink">citation_id</span>{" "}
            {t("routes-metodologia.s7_cite_note_2")}
          </p>
        </Section>

        {/* §8 — the data trust: how contributed data enters the corpus */}
        <Section
          number="§8"
          title={t("routes-metodologia.s8_title")}
          subtitle={t("routes-metodologia.s8_subtitle")}
        >
          <p className="text-sm text-ink-mute leading-relaxed mb-4">
            {t("routes-metodologia.s8_intro")}
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-5">
            <div className="panel-soft p-5">
              <div className="kicker text-ink-dim mb-1">01</div>
              <h3 className="text-sm font-medium text-ink mb-2">{t("routes-metodologia.s8_c1_title")}</h3>
              <p className="text-xs text-ink-mute leading-relaxed">{t("routes-metodologia.s8_c1_body")}</p>
            </div>
            <div className="panel-soft p-5">
              <div className="kicker text-ink-dim mb-1">02</div>
              <h3 className="text-sm font-medium text-ink mb-2">{t("routes-metodologia.s8_c2_title")}</h3>
              <p className="text-xs text-ink-mute leading-relaxed">{t("routes-metodologia.s8_c2_body")}</p>
            </div>
            <div className="panel-soft p-5">
              <div className="kicker text-ink-dim mb-1">03</div>
              <h3 className="text-sm font-medium text-ink mb-2">{t("routes-metodologia.s8_c3_title")}</h3>
              <p className="text-xs text-ink-mute leading-relaxed">{t("routes-metodologia.s8_c3_body")}</p>
            </div>
            <div className="panel-soft p-5">
              <div className="kicker text-ink-dim mb-1">04</div>
              <h3 className="text-sm font-medium text-ink mb-2">{t("routes-metodologia.s8_c4_title")}</h3>
              <p className="text-xs text-ink-mute leading-relaxed">{t("routes-metodologia.s8_c4_body")}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-3 text-xs">
            <Link
              to="/contribuir"
              className="font-mono px-3 py-1.5 border border-cite/40 text-cite hover:bg-cite/10"
            >
              {t("routes-metodologia.s8_link_contribuir")}
            </Link>
            <a
              href="/api/v1/contributions.json"
              className="font-mono px-3 py-1.5 border border-line text-ink-mute hover:text-ink hover:border-ink-mute"
            >
              {t("routes-metodologia.s8_link_registry")}
            </a>
            <Link
              to="/confianza"
              className="font-mono px-3 py-1.5 border border-line text-ink-mute hover:text-ink hover:border-ink-mute"
            >
              {t("routes-metodologia.s8_link_confianza")}
            </Link>
          </div>
        </Section>
      </div>
      </main>
    </div>
  );
}

function Section({
  number,
  title,
  subtitle,
  children,
}: {
  number: string;
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mb-14">
      <header className="mb-5 flex items-baseline gap-3 border-b border-line pb-2">
        <span className="font-mono text-xs text-cite">{number}</span>
        <h2 className="text-xl font-medium text-ink tracking-tight">{title}</h2>
        <span className="text-xs text-ink-dim ml-auto hidden md:inline">{subtitle}</span>
      </header>
      {children}
    </section>
  );
}

function UncertaintyCard({
  level,
  tone,
  description,
}: {
  level: string;
  tone: "good" | "warn" | "bad";
  description: string;
}) {
  const dot = tone === "good" ? "bg-good" : tone === "warn" ? "bg-warn" : "bg-bad";
  const text = tone === "good" ? "text-good" : tone === "warn" ? "text-warn" : "text-bad";
  return (
    <div className="panel-soft p-4">
      <div className="flex items-baseline gap-2 mb-2">
        <span className={`w-2 h-2 rounded-full ${dot}`} />
        <span className={`text-sm font-medium ${text} uppercase font-mono tracking-wide`}>
          {level}
        </span>
      </div>
      <p className="text-xs text-ink-mute leading-relaxed">{description}</p>
    </div>
  );
}

// ── §5 live ingestion ledger ────────────────────────────────────────────────
// Reads public/data/refresh-meta.json — the orchestrator's per-source ledger
// written by scripts/ingest-all.ts. This is the auditable face of the
// multi-source layer: when each source was last pulled and how much came in.

interface SourceLedgerEntry {
  kind?: "series" | "document" | "signal" | string;
  last_refreshed?: string;
  next_refresh_due?: string;
  docs?: number;
  signals?: number;
  figures_validated?: number;
  indicator_instances?: number;
  indicators?: number;
  keys_with_results?: number;
  keys_total?: number;
}

interface RefreshMeta {
  generated_at?: string;
  total_indicators?: number;
  sources?: Record<string, SourceLedgerEntry>;
}

const KIND_META: Record<string, { labelKey: string; order: number }> = {
  series: { labelKey: "routes-metodologia.kind_series", order: 0 },
  document: { labelKey: "routes-metodologia.kind_document", order: 1 },
  signal: { labelKey: "routes-metodologia.kind_signal", order: 2 },
};

function refreshTone(iso?: string): { label: string; tone: "good" | "warn" | "bad" | "neutral" } {
  if (!iso) return { label: "—", tone: "neutral" };
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return { label: iso, tone: "neutral" };
  const days = Math.floor((Date.now() - ts) / 86_400_000);
  const stamp = new Date(ts).toISOString().slice(0, 10);
  const suffix = `${stamp} · ${days}d`;
  if (days <= 7) return { label: suffix, tone: "good" };
  if (days <= 45) return { label: suffix, tone: "warn" };
  return { label: suffix, tone: "bad" };
}

function ledgerVolume(
  e: SourceLedgerEntry,
  t: (k: string, params?: Record<string, string | number>) => string,
  lang: string,
): string {
  if (e.docs != null)
    return t("routes-metodologia.vol_docs", { count: e.docs.toLocaleString(lang) });
  if (e.signals != null)
    return (
      t("routes-metodologia.vol_signals", { count: e.signals.toLocaleString(lang) }) +
      (e.figures_validated != null
        ? ` · ${t("routes-metodologia.vol_figures", { count: e.figures_validated })}`
        : "")
    );
  if (e.indicator_instances != null)
    return (
      t("routes-metodologia.vol_series", { count: e.indicator_instances.toLocaleString(lang) }) +
      (e.indicators != null
        ? ` · ${t("routes-metodologia.vol_indicators", { count: e.indicators })}`
        : "")
    );
  return "—";
}

function SourceCoverageSection({ meta }: { meta: RefreshMeta | null }) {
  const t = useT();
  const { lang } = useLang();
  if (!meta) {
    return (
      <div className="panel-soft p-5 text-xs text-ink-mute">
        {t("routes-metodologia.s5_no_ledger")}
      </div>
    );
  }
  const sources = meta.sources ?? {};
  const summary = sources["doc:_summary"];
  const rows = Object.entries(sources)
    .filter(([k]) => k !== "doc:_summary")
    .map(([key, e]) => ({ key: key.replace(/^(series|doc|signal):/, ""), raw: key, e }))
    .sort((a, b) => {
      const ka = KIND_META[a.e.kind ?? ""]?.order ?? 9;
      const kb = KIND_META[b.e.kind ?? ""]?.order ?? 9;
      return ka - kb || a.key.localeCompare(b.key);
    });

  if (rows.length === 0) {
    return (
      <div className="panel-soft p-5 text-xs text-ink-mute">
        {t("routes-metodologia.s5_no_sources")}
      </div>
    );
  }

  const gen = refreshTone(meta.generated_at);

  return (
    <>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 mb-4 text-xs">
        <span className="text-ink-mute">
          <span className="font-mono text-ink">{rows.length}</span> {t("routes-metodologia.s5_active_sources")}
        </span>
        {summary && (
          <span className="text-ink-mute">
            <span className="font-mono text-ink">{(summary.docs ?? 0).toLocaleString(lang)}</span> {t("routes-metodologia.s5_documents")}{" "}
            <span className="font-mono text-ink">
              {summary.keys_with_results ?? 0}/{summary.keys_total ?? 0}
            </span>{" "}
            {t("routes-metodologia.s5_coverage")}
          </span>
        )}
        <span className="ml-auto font-mono text-[10px] text-ink-dim">
          {t("routes-metodologia.s5_ledger_label")} {gen.label}
        </span>
      </div>
      <div className="panel-soft overflow-x-auto">
        <table className="w-full text-xs min-w-[520px]">
          <thead className="bg-bg-soft text-ink-dim font-mono">
            <tr>
              <th className="text-left px-4 py-2.5">{t("routes-metodologia.s5_th_fuente")}</th>
              <th className="text-left px-4 py-2.5">{t("routes-metodologia.s5_th_tipo")}</th>
              <th className="text-left px-4 py-2.5">{t("routes-metodologia.s5_th_volumen")}</th>
              <th className="text-left px-4 py-2.5">{t("routes-metodologia.s5_th_refresco")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ key, raw, e }) => {
              const fresh = refreshTone(e.last_refreshed);
              const kindMeta = KIND_META[e.kind ?? ""];
              const toneCls =
                fresh.tone === "good"
                  ? "text-good"
                  : fresh.tone === "warn"
                    ? "text-warn"
                    : fresh.tone === "bad"
                      ? "text-bad"
                      : "text-ink-mute";
              return (
                <tr key={raw} className="border-t border-line-soft">
                  <td className="px-4 py-2.5 font-mono text-ink">{key}</td>
                  <td className="px-4 py-2.5 text-ink-mute">
                    {kindMeta ? t(kindMeta.labelKey) : e.kind ?? "—"}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-ink-mute">{ledgerVolume(e, t, lang)}</td>
                  <td className={`px-4 py-2.5 font-mono ${toneCls}`}>{fresh.label}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-ink-mute leading-relaxed mt-4">
        {t("routes-metodologia.s5_note_1")}
        (<span className="font-mono text-ink">refresh-meta.json</span>){t("routes-metodologia.s5_note_2")}{" "}
        <em>{t("routes-metodologia.s5_em_signals")}</em> {t("routes-metodologia.s5_note_3")}
      </p>
    </>
  );
}
