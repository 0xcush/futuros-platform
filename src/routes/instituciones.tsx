import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useLang } from "@/i18n/I18nProvider";
import { paramName } from "@/lib/localize-geo";

type TFn = (k: string, params?: Record<string, string | number>) => string;

/**
 * /instituciones — "Para instituciones": how Futuros is built to be useful to
 * the multilateral system that finances and measures Latin America.
 *
 * NOT a persona gate (Futuros stays broadcast — see product memory). This is a
 * destination resource page: it shows each institution where Futuros plugs into
 * what they already run (data platforms, indices, agendas) and routes them to
 * the exact existing feature + the standards-conformant open-data layer.
 *
 * Every external claim links to its primary source. Internal links point to
 * live routes; the regional anchors are cited inline.
 */

interface Manifest {
  counts: Record<string, number>;
  standards?: Record<string, string>;
}
interface SdgCrosswalk {
  goals: Record<string, string>;
  pillars: Record<string, { primary_sdgs: number[]; secondary_sdgs: number[]; rationale: string }>;
}
interface Param { slug: string; name_es: string; name_en?: string; name_pt?: string; display_order: number }

function useJson<T>(url: string): T | null {
  const [d, setD] = useState<T | null>(null);
  useEffect(() => {
    fetch(url).then((r) => (r.ok ? r.json() : null)).then(setD).catch(() => setD(null));
  }, [url]);
  return d;
}

/** Small cited figure with a primary-source link. */
function Anchor({ figure, label, href, source }: { figure: string; label: string; href: string; source: string }) {
  return (
    <div className="panel-soft p-4 flex flex-col">
      <div className="text-2xl md:text-[28px] font-medium tracking-tight text-ink leading-none mb-1.5">{figure}</div>
      <div className="text-[13px] text-ink-mute leading-snug mb-2">{label}</div>
      <a href={href} target="_blank" rel="noopener noreferrer"
         className="kicker text-cite hover:underline mt-auto">{source} ↗</a>
    </div>
  );
}

function Chip({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <Link to={to} className="font-mono text-[11px] px-2.5 py-1 border border-line text-ink-mute hover:text-ink hover:border-ink-mute whitespace-nowrap">
      {children}
    </Link>
  );
}

interface OrgCard {
  tag: string;
  name: string;
  runs: string;
  gap: string;
  offers: string[];
  links: { to: string; label: string }[];
}

function buildOrgs(t: TFn): OrgCard[] {
  return [
    {
      tag: t("routes-instituciones.org_bid_tag"),
      name: t("routes-instituciones.org_bid_name"),
      runs: t("routes-instituciones.org_bid_runs"),
      gap: t("routes-instituciones.org_bid_gap"),
      offers: [
        t("routes-instituciones.org_bid_offer_1"),
        t("routes-instituciones.org_bid_offer_2"),
        t("routes-instituciones.org_bid_offer_3"),
      ],
      links: [
        { to: "/soberania-computo", label: t("routes-instituciones.org_bid_link_1") },
        { to: "/gobernanza/regulacion", label: t("routes-instituciones.org_bid_link_2") },
        { to: "/pilotos/portfolio", label: t("routes-instituciones.org_bid_link_3") },
        { to: "/instrumentos", label: t("routes-instituciones.org_bid_link_4") },
      ],
    },
    {
      tag: t("routes-instituciones.org_caf_tag"),
      name: t("routes-instituciones.org_caf_name"),
      runs: t("routes-instituciones.org_caf_runs"),
      gap: t("routes-instituciones.org_caf_gap"),
      offers: [
        t("routes-instituciones.org_caf_offer_1"),
        t("routes-instituciones.org_caf_offer_2"),
        t("routes-instituciones.org_caf_offer_3"),
      ],
      links: [
        { to: "/accion-climatica", label: t("routes-instituciones.org_caf_link_1") },
        { to: "/soberania-computo", label: t("routes-instituciones.org_caf_link_2") },
        { to: "/mercados", label: t("routes-instituciones.org_caf_link_3") },
        { to: "/comparar", label: t("routes-instituciones.org_caf_link_4") },
      ],
    },
    {
      tag: t("routes-instituciones.org_cepal_tag"),
      name: t("routes-instituciones.org_cepal_name"),
      runs: t("routes-instituciones.org_cepal_runs"),
      gap: t("routes-instituciones.org_cepal_gap"),
      offers: [
        t("routes-instituciones.org_cepal_offer_1"),
        t("routes-instituciones.org_cepal_offer_2"),
        t("routes-instituciones.org_cepal_offer_3"),
      ],
      links: [
        { to: "/datos-abiertos", label: t("routes-instituciones.org_cepal_link_1") },
        { to: "/economia-agi", label: t("routes-instituciones.org_cepal_link_2") },
        { to: "/convergencia", label: t("routes-instituciones.org_cepal_link_3") },
        { to: "/gobernanza/regulacion", label: t("routes-instituciones.org_cepal_link_4") },
      ],
    },
    {
      tag: t("routes-instituciones.org_global_tag"),
      name: t("routes-instituciones.org_global_name"),
      runs: t("routes-instituciones.org_global_runs"),
      gap: t("routes-instituciones.org_global_gap"),
      offers: [
        t("routes-instituciones.org_global_offer_1"),
        t("routes-instituciones.org_global_offer_2"),
        t("routes-instituciones.org_global_offer_3"),
      ],
      links: [
        { to: "/datos-abiertos", label: t("routes-instituciones.org_global_link_1") },
        { to: "/gobernanza/regulacion", label: t("routes-instituciones.org_global_link_2") },
        { to: "/triangulacion", label: t("routes-instituciones.org_global_link_3") },
        { to: "/resumen", label: t("routes-instituciones.org_global_link_4") },
      ],
    },
  ];
}

// Goal accent colors (official UN SDG palette, abbreviated to the ones we use).
const SDG_COLOR: Record<number, string> = {
  1: "#e5243b", 2: "#dda63a", 3: "#12703c", 4: "#c5192d", 5: "#ff3a21",
  6: "#26bde2", 7: "#fcc30b", 8: "#a21942", 9: "#fd6925", 10: "#dd1367",
  11: "#fd9d24", 13: "#3f7e44", 15: "#56c02b", 16: "#00689d", 17: "#19486a",
};

export function InstitucionesPage() {
  const { lang, t } = useLang();
  const m = useJson<Manifest>("/api/v1/index.json");
  const cw = useJson<SdgCrosswalk>("/api/v1/sdg-crosswalk.json");
  const params = useJson<Param[]>("/data/parameters.json");

  const ORGS = buildOrgs(t);
  const orderedParams = params ? [...params].sort((a, b) => a.display_order - b.display_order) : [];

  return (
    <main className="min-h-[100svh] bg-bg text-ink px-5 sm:px-6 py-6 sm:py-8 pb-24 md:pb-12">
      <div className="max-w-[80ch] mx-auto">
        <nav className="kicker mb-6 flex items-baseline gap-2">
          <Link to="/atlas" className="text-ink-mute hover:text-ink">{t("routes-instituciones.nav_atlas")}</Link>
          <span className="text-ink-dim">/</span>
          <span className="text-ink">{t("routes-instituciones.nav_current")}</span>
        </nav>

        <header className="mb-10">
          <div className="kicker text-ink-dim mb-2">{t("routes-instituciones.header_kicker")}</div>
          <h1 className="text-3xl md:text-4xl font-medium tracking-tight mb-3">
            {t("routes-instituciones.header_title")}
          </h1>
          <p className="text-ink-mute leading-relaxed max-w-[68ch]">
            {t("routes-instituciones.header_desc_1")}{" "}
            <span className="text-ink">{t("routes-instituciones.header_desc_emph_1")}</span>{t("routes-instituciones.header_desc_2")}{" "}
            <span className="text-ink">{t("routes-instituciones.header_desc_emph_2")}</span>{t("routes-instituciones.header_desc_3")}
          </p>
        </header>

        {/* regional anchors — the shared, cited starting facts */}
        <section className="mb-12">
          <h2 className="text-lg font-medium mb-3">{t("routes-instituciones.anchors_heading")}</h2>
          <div className="grid sm:grid-cols-3 gap-3">
            <Anchor
              figure={t("routes-instituciones.anchor_ilia_figure")}
              label={t("routes-instituciones.anchor_ilia_label")}
              href="https://www.cepal.org/es/notas/ilia-2025-instrumento-consolidado-disenar-politicas-inteligencia-artificial-la-region"
              source={t("routes-instituciones.anchor_ilia_source")}
            />
            <Anchor
              figure={t("routes-instituciones.anchor_bid_figure")}
              label={t("routes-instituciones.anchor_bid_label")}
              href="https://www.iadb.org/es/noticias/idb-launches-expanded-fair-lac-platform-responsible-ai-latin-america-and-caribbean"
              source={t("routes-instituciones.anchor_bid_source")}
            />
            <Anchor
              figure={t("routes-instituciones.anchor_ods_figure")}
              label={t("routes-instituciones.anchor_ods_label")}
              href="https://agenda2030lac.org/es"
              source={t("routes-instituciones.anchor_ods_source")}
            />
          </div>
        </section>

        {/* standards strip */}
        <section className="mb-12">
          <h2 className="text-lg font-medium mb-3">{t("routes-instituciones.standards_heading")}</h2>
          <div className="flex flex-wrap gap-2 mb-3">
            {[
              t("routes-instituciones.std_sdmx"),
              t("routes-instituciones.std_ods_code"),
              t("routes-instituciones.std_m49"),
              t("routes-instituciones.std_dcat"),
              t("routes-instituciones.std_ccby"),
            ].map((s) => (
              <span key={s} className="font-mono text-[11px] px-2.5 py-1 border border-cite/40 text-cite">{s}</span>
            ))}
          </div>
          {m && (
            <p className="text-[13px] text-ink-mute leading-relaxed">
              <span className="text-ink">{m.counts.observations?.toLocaleString(lang)}</span> {t("routes-instituciones.counts_observations")}{" "}
              <span className="text-ink">{m.counts.sdg_tagged_indicator_instances?.toLocaleString(lang)}</span> {t("routes-instituciones.counts_sdg_tagged")}{" "}
              <span className="text-ink">{m.counts.citations?.toLocaleString(lang)}</span> {t("routes-instituciones.counts_citations")}{" "}
              <span className="text-ink">{m.counts.geographies}</span> {t("routes-instituciones.counts_geographies")}
            </p>
          )}
          <div className="mt-3">
            <Link to="/datos-abiertos" className="font-mono text-xs px-3 py-1.5 border border-cite/40 text-cite hover:bg-cite/10">
              {t("routes-instituciones.open_data_api_link")}
            </Link>
          </div>
        </section>

        {/* per-institution cards */}
        <section className="mb-12">
          <h2 className="text-lg font-medium mb-4">{t("routes-instituciones.orgs_heading")}</h2>
          <div className="space-y-4">
            {ORGS.map((o) => (
              <article key={o.tag} className="border border-line p-4 md:p-5">
                <div className="kicker text-cite mb-1">{o.tag}</div>
                <h3 className="text-base md:text-lg font-medium text-ink mb-3">{o.name}</h3>
                <div className="grid md:grid-cols-2 gap-x-6 gap-y-3 mb-4">
                  <div>
                    <div className="kicker text-ink-dim mb-1">{t("routes-instituciones.card_label_runs")}</div>
                    <p className="text-[13px] text-ink-mute leading-snug">{o.runs}</p>
                  </div>
                  <div>
                    <div className="kicker text-ink-dim mb-1">{t("routes-instituciones.card_label_gap")}</div>
                    <p className="text-[13px] text-ink-mute leading-snug">{o.gap}</p>
                  </div>
                </div>
                <div className="kicker text-ink-dim mb-1.5">{t("routes-instituciones.card_label_offers")}</div>
                <ul className="space-y-1.5 mb-4 list-disc pl-5">
                  {o.offers.map((x, i) => (
                    <li key={i} className="text-[13px] text-ink leading-snug">{x}</li>
                  ))}
                </ul>
                <div className="flex flex-wrap gap-2">
                  {o.links.map((l) => <Chip key={l.to} to={l.to}>{l.label} →</Chip>)}
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* SDG alignment — 10 pillars → primary goals */}
        {cw && orderedParams.length > 0 && (
          <section className="mb-12">
            <h2 className="text-lg font-medium mb-1">{t("routes-instituciones.sdg_heading")}</h2>
            <p className="text-[13px] text-ink-mute leading-relaxed mb-4 max-w-[64ch]">
              {t("routes-instituciones.sdg_intro")}{" "}
              <a href="/api/v1/sdg-crosswalk.json" className="text-cite hover:underline font-mono text-[12px]">sdg-crosswalk.json</a>.
            </p>
            <div className="border border-line divide-y divide-line">
              {orderedParams.map((p) => {
                const pillar = cw.pillars[p.slug];
                if (!pillar) return null;
                return (
                  <a key={p.slug} href={`/atlas?parameter=${p.slug}`}
                        className="flex items-center gap-3 p-3 hover:bg-[var(--paper-2)] group">
                    {/* EN/PT off the pillar registry; ES keeps the baked source label. */}
                    <span className="text-[13px] text-ink flex-1 group-hover:text-cite">
                      {lang === "es" ? p.name_es : paramName(p.slug, lang) || p.name_es}
                    </span>
                    <div className="flex gap-1.5">
                      {pillar.primary_sdgs.map((g) => (
                        <span key={g} title={cw.goals[String(g)]}
                              className="inline-flex items-center justify-center w-6 h-6 text-[11px] font-mono text-white rounded-sm"
                              style={{ background: SDG_COLOR[g] ?? "#666" }}>{g}</span>
                      ))}
                      {pillar.secondary_sdgs.map((g) => (
                        <span key={g} title={cw.goals[String(g)]}
                              className="inline-flex items-center justify-center w-6 h-6 text-[11px] font-mono rounded-sm border"
                              style={{ borderColor: SDG_COLOR[g] ?? "#666", color: SDG_COLOR[g] ?? "#666" }}>{g}</span>
                      ))}
                    </div>
                  </a>
                );
              })}
            </div>
            <p className="kicker text-ink-dim mt-3">{t("routes-instituciones.sdg_legend")}</p>
          </section>
        )}

        {/* how to cite / footer */}
        <section className="mb-10 panel-soft p-5">
          <h2 className="text-base font-medium mb-2">{t("routes-instituciones.cite_heading")}</h2>
          <p className="text-[13px] text-ink-mute leading-relaxed mb-3">
            {t("routes-instituciones.cite_text_1")}<code className="font-mono text-[12px]">source_url</code>,{" "}
            <code className="font-mono text-[12px]">citation_id</code>{t("routes-instituciones.cite_text_2")}
          </p>
          <div className="flex flex-wrap gap-3 text-xs">
            <Link to="/datos-abiertos" className="font-mono px-3 py-1.5 border border-cite/40 text-cite hover:bg-cite/10">{t("routes-instituciones.footer_link_open_data")}</Link>
            <Link to="/metodologia" className="font-mono px-3 py-1.5 border border-line text-ink-mute hover:text-ink hover:border-ink-mute">{t("routes-instituciones.footer_link_methodology")}</Link>
            <a href="/data.json" className="font-mono px-3 py-1.5 border border-line text-ink-mute hover:text-ink hover:border-ink-mute">{t("routes-instituciones.footer_link_dcat")}</a>
          </div>
        </section>
      </div>
    </main>
  );
}
