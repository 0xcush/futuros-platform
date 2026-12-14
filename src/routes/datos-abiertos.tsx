import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useLang, useT } from "@/i18n/I18nProvider";

/**
 * /datos-abiertos — public developer reference for every Futuros API.
 *
 * The read API (v1) is static JSON/CSV/SDMX/XLSX baked into public/api/v1/ by
 * scripts/bake-api.ts; this page loads the live manifest (index.json) and renders
 * the Endpoints section FROM it (drift-proof) so any newly-baked endpoint appears
 * automatically. It also documents the dynamic serverless APIs (chat, MCP,
 * consensus, contribute/revoke, alerts) with their auth, rate-limit, CORS,
 * versioning and licence contracts. No backend on this page: the manifest is a
 * cacheable static file and every example is copy-able.
 */

interface Manifest {
  generated_at?: string;
  license?: string;
  license_url?: string;
  delta_basis?: string;
  stability?: string;
  counts?: Record<string, number>;
  endpoints?: Record<string, string>;
  standards?: Record<string, string>;
  bulk?: Record<string, { path?: string; bytes?: number; rows?: number }>;
}

type FetchStatus = "loading" | "ok" | "error";

function CopyField({ label, value }: { label: string; value: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-stretch gap-2">
      <code className="flex-1 min-w-0 truncate font-mono text-[12px] bg-[var(--paper-2)] border border-line px-2.5 py-1.5 text-ink">
        {value}
      </code>
      <button
        type="button"
        onClick={() => {
          navigator.clipboard?.writeText(value).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1400);
          });
        }}
        aria-label={t("routes-datos-abiertos.copy_aria", { label })}
        className="shrink-0 font-mono text-[11px] px-2.5 py-1.5 border border-line text-ink-mute hover:text-ink hover:border-ink-mute"
      >
        {copied ? t("routes-datos-abiertos.copied") : t("routes-datos-abiertos.copy")}
      </button>
    </div>
  );
}

// Static fallback list — only rendered if the live manifest can't be fetched.
// The live path renders from m.endpoints (source of truth) joined to EP_LABELS.
const ENDPOINT_DOCS: { path: string; descKey: string }[] = [
  { path: "/api/v1/index.json", descKey: "routes-datos-abiertos.ep_index" },
  { path: "/api/v1/openapi.json", descKey: "routes-datos-abiertos.ep_openapi" },
  { path: "/api/v1/schemas/", descKey: "routes-datos-abiertos.ep_schemas" },
  { path: "/api/v1/parameters.json", descKey: "routes-datos-abiertos.ep_parameters" },
  { path: "/api/v1/geographies.json", descKey: "routes-datos-abiertos.ep_geographies" },
  { path: "/api/v1/observations/{parametro}__{ISO3}.json", descKey: "routes-datos-abiertos.ep_observation_json" },
  { path: "/api/v1/observations/{parametro}__{ISO3}.csv", descKey: "routes-datos-abiertos.ep_observation_csv" },
  { path: "/api/v1/observations.csv", descKey: "routes-datos-abiertos.ep_observations_csv" },
  { path: "/api/v1/observations.sdmx.csv", descKey: "routes-datos-abiertos.ep_observations_sdmx" },
  { path: "/api/v1/sdg-crosswalk.json", descKey: "routes-datos-abiertos.ep_sdg_crosswalk" },
  { path: "/data.json", descKey: "routes-datos-abiertos.ep_data_json" },
  { path: "/api/v1/futuros-data.xlsx", descKey: "routes-datos-abiertos.ep_xlsx" },
  { path: "/api/v1/citations.json", descKey: "routes-datos-abiertos.ep_citations_json" },
  { path: "/api/v1/citations.csv", descKey: "routes-datos-abiertos.ep_citations_csv" },
  { path: "/api/v1/contributions.json", descKey: "routes-datos-abiertos.ep_contributions_json" },
  { path: "/api/v1/freshness.json", descKey: "routes-datos-abiertos.ep_freshness" },
  { path: "/api/v1/signals/{parametro}__{ISO3}.json", descKey: "routes-datos-abiertos.ep_signals" },
  { path: "/api/v1/contributions.json", descKey: "routes-datos-abiertos.ep_contributions" },
];

// Static RSS feed surface (site root, outside /api/v1): feeds re-baked each
// build by scripts/bake-feeds.ts (prebuild); /feeds/index.json carries the
// live count. Not advertised by the /api/v1 manifest, so these rows
// are always appended after the manifest-driven (or fallback) list. Plain
// static GET files: same no-auth / no-rate-limit regime as the read API.
const FEEDS_ENDPOINTS: { path: string; descKey: string }[] = [
  { path: "/feeds/futuros.xml", descKey: "routes-datos-abiertos.ep_feed_master" },
  { path: "/feeds/{ISO3}.xml", descKey: "routes-datos-abiertos.ep_feed_country" },
  { path: "/feeds/{parametro}__{ISO3}.xml", descKey: "routes-datos-abiertos.ep_feed_cell" },
  { path: "/feeds/index.json", descKey: "routes-datos-abiertos.ep_feed_index" },
];

// Manifest endpoint-key → i18n description key. Keeps ENDPOINT_DOCS labels reusable
// while the list itself is driven by the manifest. An unmapped (future) key falls
// back to ep_generic so a newly-baked endpoint still renders with a sane label.
const EP_LABELS: Record<string, string> = {
  index: "routes-datos-abiertos.ep_index",
  openapi: "routes-datos-abiertos.ep_openapi",
  schemas: "routes-datos-abiertos.ep_schemas",
  parameters: "routes-datos-abiertos.ep_parameters",
  geographies: "routes-datos-abiertos.ep_geographies",
  observations_cell_json: "routes-datos-abiertos.ep_observation_json",
  observations_cell_csv: "routes-datos-abiertos.ep_observation_csv",
  observations_bulk_csv: "routes-datos-abiertos.ep_observations_csv",
  observations_sdmx_csv: "routes-datos-abiertos.ep_observations_sdmx",
  sdg_crosswalk: "routes-datos-abiertos.ep_sdg_crosswalk",
  workbook_xlsx: "routes-datos-abiertos.ep_xlsx",
  citations_json: "routes-datos-abiertos.ep_citations_json",
  citations_csv: "routes-datos-abiertos.ep_citations_csv",
  contributions_json: "routes-datos-abiertos.ep_contributions_json",
  freshness: "routes-datos-abiertos.ep_freshness",
  catalog_dcat: "routes-datos-abiertos.ep_data_json",
  signals_cell_json: "routes-datos-abiertos.ep_signals",
};

export function DatosAbiertosPage() {
  const t = useT();
  const { lang } = useLang();
  const [m, setM] = useState<Manifest | null>(null);
  const [status, setStatus] = useState<FetchStatus>("loading");

  useEffect(() => {
    let alive = true;
    fetch("/api/v1/index.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("http"))))
      .then((data: Manifest) => {
        if (!alive) return;
        setM(data);
        setStatus("ok");
      })
      .catch(() => {
        if (!alive) return;
        setM(null);
        setStatus("error");
      });
    return () => {
      alive = false;
    };
  }, []);

  const origin = typeof window !== "undefined" ? window.location.origin : "https://futuros.xyz";
  const num = (v: number | undefined) => (typeof v === "number" ? v.toLocaleString(lang) : "—");

  // Endpoints table rows — from the live manifest when available, else the static
  // fallback list. index.json is the manifest itself (not inside m.endpoints), so
  // it's prepended. Any endpoint present here appears; the signals row is therefore
  // gated on the manifest actually advertising it.
  const liveEndpoints: { path: string; descKey: string }[] | null =
    status === "ok" && m?.endpoints
      ? [
          { path: "/api/v1/index.json", descKey: EP_LABELS.index },
          ...Object.entries(m.endpoints).map(([key, path]) => ({
            path,
            descKey: EP_LABELS[key] ?? "routes-datos-abiertos.ep_generic",
          })),
        ]
      : null;
  const endpointRows = [...(liveEndpoints ?? ENDPOINT_DOCS), ...FEEDS_ENDPOINTS];

  return (
    <main className="min-h-[100svh] bg-bg text-ink px-5 sm:px-6 py-6 sm:py-8 pb-24 md:pb-12">
      <div className="max-w-[72ch] mx-auto">
        <nav className="kicker mb-6 flex items-baseline gap-2">
          <Link to="/atlas" className="text-ink-mute hover:text-ink">{t("routes-datos-abiertos.nav_atlas")}</Link>
          <span className="text-ink-dim">/</span>
          <span className="text-ink">{t("routes-datos-abiertos.nav_datos_abiertos")}</span>
        </nav>

        <header className="mb-10">
          <h1 className="text-3xl md:text-4xl font-medium tracking-tight mb-3">
            {t("routes-datos-abiertos.h1")}
          </h1>
          <p className="text-ink-mute leading-relaxed mb-4">
            {t("routes-datos-abiertos.intro_prefix")}
            {" "}
            (<code className="font-mono text-[12px]">source_url</code>,{" "}
            <code className="font-mono text-[12px]">citation_id</code>){t("routes-datos-abiertos.intro_suffix")}
          </p>
          {status === "loading" && (
            <div className="flex flex-wrap gap-x-5 gap-y-1">
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className="inline-block h-3 w-24 bg-[var(--paper-2)] animate-pulse rounded-sm" />
              ))}
            </div>
          )}
          {status === "ok" && m && (
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-[12px] font-mono text-ink-mute">
              <span><span className="text-ink">{num(m.counts?.observations)}</span> {t("routes-datos-abiertos.counts_observations")}</span>
              <span><span className="text-ink">{num(m.counts?.cells)}</span> {t("routes-datos-abiertos.counts_cells")}</span>
              <span><span className="text-ink">{num(m.counts?.citations)}</span> {t("routes-datos-abiertos.counts_citations")}</span>
              <span><span className="text-ink">{num(m.counts?.parameters)}</span> {t("routes-datos-abiertos.counts_parameters")} · <span className="text-ink">{num(m.counts?.geographies)}</span> {t("routes-datos-abiertos.counts_geographies")}</span>
            </div>
          )}
          {status === "error" && (
            <p className="text-[12px] font-mono text-ink-dim border border-line px-3 py-2 inline-block">
              {t("routes-datos-abiertos.manifest_unavailable")}
            </p>
          )}
        </header>

        {/* quick start */}
        <section className="mb-10">
          <h2 className="text-lg font-medium mb-3">{t("routes-datos-abiertos.qs_h2")}</h2>
          <div className="space-y-2.5">
            <CopyField label={t("routes-datos-abiertos.qs_label_manifiesto")} value={`${origin}/api/v1/index.json`} />
            <CopyField label={t("routes-datos-abiertos.qs_label_csv_masivo")} value={`${origin}/api/v1/observations.csv`} />
            <CopyField label={t("routes-datos-abiertos.qs_label_celda")} value={`${origin}/api/v1/observations/educacion__MEX.json`} />
            <CopyField label={t("routes-datos-abiertos.qs_label_excel")} value={`${origin}/api/v1/futuros-data.xlsx`} />
          </div>
          <div className="mt-4 panel-soft p-4">
            <div className="kicker text-ink-dim mb-2">{t("routes-datos-abiertos.qs_example_pandas")}</div>
            <pre className="font-mono text-[12px] text-ink overflow-x-auto"><code>{`import pandas as pd
df = pd.read_csv("${origin}/api/v1/observations.csv")
# ${t("routes-datos-abiertos.pandas_comment")}
df.query("iso3 == 'BRA' and parameter == 'salud'").tail()`}</code></pre>
          </div>
        </section>

        {/* endpoints — rendered from the live manifest (drift-proof) */}
        <section className="mb-10">
          <h2 className="text-lg font-medium mb-3">{t("routes-datos-abiertos.ep_h2")}</h2>
          {status === "loading" ? (
            <div className="border border-line divide-y divide-line">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="p-3 space-y-2">
                  <span className="block h-3 w-56 bg-[var(--paper-2)] animate-pulse rounded-sm" />
                  <span className="block h-2.5 w-72 bg-[var(--paper-2)] animate-pulse rounded-sm" />
                </div>
              ))}
            </div>
          ) : (
            <>
              {status === "error" && (
                <p className="text-[12px] text-ink-dim mb-2">{t("routes-datos-abiertos.ep_fallback_note")}</p>
              )}
              <div className="border border-line divide-y divide-line">
                {endpointRows.map((e) => (
                  <div key={e.path} className="p-3 flex flex-col gap-1">
                    <code className="font-mono text-[12px] text-cite break-all">{e.path}</code>
                    <span className="text-[13px] text-ink-mute leading-snug">{t(e.descKey)}</span>
                  </div>
                ))}
              </div>
            </>
          )}
          <p className="kicker text-ink-dim mt-3">{t("routes-datos-abiertos.ep_read_note")}</p>
        </section>

        {/* interoperability — speaks the standards the multilateral system uses */}
        <section className="mb-10">
          <h2 className="text-lg font-medium mb-3">{t("routes-datos-abiertos.interop_h2")}</h2>
          <p className="text-ink-mute leading-relaxed mb-4 text-[14px]">
            {t("routes-datos-abiertos.interop_p_prefix")}{" "}
            <span className="text-ink">{t("routes-datos-abiertos.interop_p_highlight")}</span>{t("routes-datos-abiertos.interop_p_suffix")}
          </p>
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="panel-soft p-4">
              <div className="kicker text-ink-dim mb-1">SDMX-CSV · ISO 17369</div>
              <p className="text-[13px] text-ink-mute leading-snug">
                <code className="font-mono text-[12px] text-cite">/api/v1/observations.sdmx.csv</code>{" "}
                {t("routes-datos-abiertos.interop_sdmx_con")} <code className="font-mono text-[12px]">REF_AREA</code> {t("routes-datos-abiertos.interop_sdmx_m49")}{" "}
                <code className="font-mono text-[12px]">SDG_INDICATOR</code> {t("routes-datos-abiertos.interop_sdmx_format")}
              </p>
            </div>
            <div className="panel-soft p-4">
              <div className="kicker text-ink-dim mb-1">{t("routes-datos-abiertos.interop_ods_kicker")}</div>
              <p className="text-[13px] text-ink-mute leading-snug">
                {t("routes-datos-abiertos.interop_ods_body")}{" "}
                <code className="font-mono text-[12px] text-cite">/api/v1/sdg-crosswalk.json</code>.
              </p>
            </div>
            <div className="panel-soft p-4">
              <div className="kicker text-ink-dim mb-1">{t("routes-datos-abiertos.interop_area_kicker")}</div>
              <p className="text-[13px] text-ink-mute leading-snug">
                {t("routes-datos-abiertos.interop_area_1")} <span className="text-ink">{t("routes-datos-abiertos.interop_area_and")}</span> {t("routes-datos-abiertos.interop_area_2")}
              </p>
            </div>
            <div className="panel-soft p-4">
              <div className="kicker text-ink-dim mb-1">{t("routes-datos-abiertos.interop_dcat_kicker")}</div>
              <p className="text-[13px] text-ink-mute leading-snug">
                <code className="font-mono text-[12px] text-cite">/data.json</code>{" "}
                {t("routes-datos-abiertos.interop_dcat_1")} <span className="text-ink">CC BY 4.0</span>{t("routes-datos-abiertos.interop_dcat_2")}
              </p>
            </div>
          </div>
          {status === "ok" && m && (
            <p className="kicker text-ink-dim mt-3">
              {t("routes-datos-abiertos.interop_counts", {
                sdg: num(m.counts?.sdg_tagged_indicator_instances),
                geo: num(m.counts?.geographies),
              })}
            </p>
          )}
          <div className="mt-4 panel-soft p-4">
            <div className="kicker text-ink-dim mb-2">{t("routes-datos-abiertos.interop_example_kicker")}</div>
            <pre className="font-mono text-[12px] text-ink overflow-x-auto"><code>{`# ${t("routes-datos-abiertos.sdmx_comment")}
${origin}/api/v1/observations.sdmx.csv
# DATAFLOW=FUTUROS:DF_OBSERVATIONS(1.0), FREQ=A, SDG_INDICATOR=3.1.1, …`}</code></pre>
          </div>
          <div className="mt-3 flex flex-wrap gap-3 text-xs">
            <Link to="/instituciones" className="font-mono px-3 py-1.5 border border-cite/40 text-cite hover:bg-cite/10">
              {t("routes-datos-abiertos.interop_link_instituciones")}
            </Link>
            <a href="/data.json" className="font-mono px-3 py-1.5 border border-line text-ink-mute hover:text-ink hover:border-ink-mute">
              {t("routes-datos-abiertos.interop_link_dcat")}
            </a>
          </div>
        </section>

        {/* contract */}
        <section className="mb-10">
          <h2 className="text-lg font-medium mb-3">{t("routes-datos-abiertos.contract_h2")}</h2>
          <ul className="space-y-2 text-[14px] text-ink-mute leading-relaxed list-disc pl-5">
            <li>
              <span className="text-ink">{t("routes-datos-abiertos.contract_stability_label")}</span> {t("routes-datos-abiertos.contract_stability_1")}{" "}
              <code className="font-mono text-[12px]">v1</code> {t("routes-datos-abiertos.contract_stability_2")}{" "}
              <code className="font-mono text-[12px]">/api/v2/</code>.
            </li>
            <li>
              <span className="text-ink">{t("routes-datos-abiertos.contract_trace_label")}</span> {t("routes-datos-abiertos.contract_trace_1")}{" "}
              <code className="font-mono text-[12px]">source_name</code>,{" "}
              <code className="font-mono text-[12px]">source_url</code> {t("routes-datos-abiertos.contract_trace_and")}{" "}
              <code className="font-mono text-[12px]">citation_id</code>{t("routes-datos-abiertos.contract_trace_2")}
            </li>
            <li>
              <span className="text-ink">delta_pct:</span>{" "}
              {m?.delta_basis ?? t("routes-datos-abiertos.contract_delta_default")}
            </li>
            <li>
              <span className="text-ink">{t("routes-datos-abiertos.contract_license_label")}</span>{" "}
              {m?.license ?? t("routes-datos-abiertos.contract_license_default")}
            </li>
          </ul>
          <div className="mt-4 flex flex-wrap gap-3 text-xs">
            <Link to="/metodologia" className="font-mono px-3 py-1.5 border border-cite/40 text-cite hover:bg-cite/10">
              {t("routes-datos-abiertos.contract_link_metodologia")}
            </Link>
            <a href="/api/v1/index.json" className="font-mono px-3 py-1.5 border border-line text-ink-mute hover:text-ink hover:border-ink-mute">
              {t("routes-datos-abiertos.contract_link_manifiesto")}
            </a>
          </div>
        </section>

        {/* ══ full developer reference ══ */}
        <div className="mt-16 mb-8 border-t border-line pt-8">
          <div className="kicker text-ink-dim mb-2">{t("routes-datos-abiertos.ref_kicker")}</div>
          <h2 className="text-2xl md:text-3xl font-medium tracking-tight mb-2">{t("routes-datos-abiertos.ref_h2")}</h2>
          <p className="text-ink-mute leading-relaxed text-[14px]">{t("routes-datos-abiertos.ref_intro")}</p>
        </div>

        {/* §1 — auth matrix */}
        <Section number="§1" title={t("routes-datos-abiertos.auth_title")} subtitle={t("routes-datos-abiertos.auth_subtitle")}>
          <div className="panel-soft overflow-x-auto">
            <table className="w-full text-xs min-w-[560px]">
              <thead className="bg-bg-soft text-ink-dim font-mono">
                <tr>
                  <th className="text-left px-4 py-2.5">{t("routes-datos-abiertos.auth_th_surface")}</th>
                  <th className="text-left px-4 py-2.5">{t("routes-datos-abiertos.auth_th_auth")}</th>
                  <th className="text-left px-4 py-2.5">{t("routes-datos-abiertos.auth_th_note")}</th>
                </tr>
              </thead>
              <tbody className="text-ink-mute">
                {[
                  { s: "/api/v1/** · /data.json", a: t("routes-datos-abiertos.auth_none"), n: t("routes-datos-abiertos.auth_read_note") },
                  { s: "POST /api/chat", a: t("routes-datos-abiertos.auth_mixed"), n: t("routes-datos-abiertos.auth_chat_note") },
                  { s: "POST /api/mcp", a: t("routes-datos-abiertos.auth_api_key"), n: t("routes-datos-abiertos.auth_mcp_note") },
                  { s: "POST /api/consensus", a: t("routes-datos-abiertos.auth_none"), n: t("routes-datos-abiertos.auth_consensus_note") },
                  { s: "POST /api/contribute", a: t("routes-datos-abiertos.auth_none"), n: t("routes-datos-abiertos.auth_contribute_note") },
                  { s: "POST /api/revoke", a: t("routes-datos-abiertos.auth_ownership"), n: t("routes-datos-abiertos.auth_revoke_note") },
                  { s: "POST /api/alerts-subscribe", a: t("routes-datos-abiertos.auth_none"), n: t("routes-datos-abiertos.auth_subscribe_note") },
                  { s: "POST /api/alerts-digest", a: "Bearer $CRON_SECRET", n: t("routes-datos-abiertos.auth_digest_note") },
                ].map((r) => (
                  <tr key={r.s} className="border-t border-line-soft align-top">
                    <td className="px-4 py-2.5 font-mono text-ink break-all">{r.s}</td>
                    <td className="px-4 py-2.5 font-mono">{r.a}</td>
                    <td className="px-4 py-2.5 leading-snug">{r.n}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-ink-mute leading-relaxed mt-3">{t("routes-datos-abiertos.auth_footnote")}</p>
        </Section>

        {/* §2 — rate limits */}
        <Section number="§2" title={t("routes-datos-abiertos.rl_title")} subtitle={t("routes-datos-abiertos.rl_subtitle")}>
          <div className="panel-soft overflow-x-auto">
            <table className="w-full text-xs min-w-[560px]">
              <thead className="bg-bg-soft text-ink-dim font-mono">
                <tr>
                  <th className="text-left px-4 py-2.5">{t("routes-datos-abiertos.rl_th_endpoint")}</th>
                  <th className="text-left px-4 py-2.5">{t("routes-datos-abiertos.rl_th_limit")}</th>
                  <th className="text-left px-4 py-2.5">{t("routes-datos-abiertos.rl_th_over")}</th>
                </tr>
              </thead>
              <tbody className="text-ink-mute">
                {[
                  { e: "/api/v1/**", l: t("routes-datos-abiertos.rl_static"), o: "—" },
                  { e: "POST /api/chat", l: "20 / min / IP", o: "SSE error rate_limited" },
                  { e: "POST /api/mcp", l: "60 / min / IP", o: "429 · -32000" },
                  { e: "POST /api/consensus", l: "20 / min / IP", o: "429 { error }" },
                  { e: "POST /api/contribute", l: "10 / min / IP", o: "429 rate_limited" },
                  { e: "POST /api/alerts-subscribe", l: t("routes-datos-abiertos.rl_subscribe"), o: "429 rate_limited" },
                ].map((r) => (
                  <tr key={r.e} className="border-t border-line-soft align-top">
                    <td className="px-4 py-2.5 font-mono text-ink break-all">{r.e}</td>
                    <td className="px-4 py-2.5 font-mono leading-snug">{r.l}</td>
                    <td className="px-4 py-2.5 font-mono">{r.o}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="text-xs text-ink-mute leading-relaxed mt-3 space-y-1.5 list-disc pl-5">
            <li>{t("routes-datos-abiertos.rl_ip_note")}</li>
            <li>{t("routes-datos-abiertos.rl_batch_note")}</li>
            <li>{t("routes-datos-abiertos.rl_retry_note")} <code className="font-mono text-[11px]">Retry-After</code>.</li>
          </ul>
        </Section>

        {/* §3 — CORS / same-origin */}
        <Section number="§3" title={t("routes-datos-abiertos.cors_title")} subtitle={t("routes-datos-abiertos.cors_subtitle")}>
          <div className="panel-soft overflow-x-auto">
            <table className="w-full text-xs min-w-[560px]">
              <thead className="bg-bg-soft text-ink-dim font-mono">
                <tr>
                  <th className="text-left px-4 py-2.5">{t("routes-datos-abiertos.cors_th_surface")}</th>
                  <th className="text-left px-4 py-2.5">{t("routes-datos-abiertos.cors_th_cors")}</th>
                  <th className="text-left px-4 py-2.5">{t("routes-datos-abiertos.cors_th_methods")}</th>
                </tr>
              </thead>
              <tbody className="text-ink-mute">
                {[
                  { s: "/api/v1/**", c: t("routes-datos-abiertos.cors_open"), me: "GET, OPTIONS" },
                  { s: "POST /api/mcp", c: t("routes-datos-abiertos.cors_open"), me: "POST, OPTIONS" },
                  { s: "POST /api/chat", c: t("routes-datos-abiertos.cors_same"), me: "POST" },
                  { s: "POST /api/consensus", c: t("routes-datos-abiertos.cors_same"), me: "GET, POST" },
                  { s: "/api/contribute · /api/revoke · /api/alerts-*", c: t("routes-datos-abiertos.cors_same"), me: "GET, POST" },
                ].map((r) => (
                  <tr key={r.s} className="border-t border-line-soft align-top">
                    <td className="px-4 py-2.5 font-mono text-ink break-all">{r.s}</td>
                    <td className="px-4 py-2.5 leading-snug">{r.c}</td>
                    <td className="px-4 py-2.5 font-mono">{r.me}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-ink-mute leading-relaxed mt-3">{t("routes-datos-abiertos.cors_footnote")}</p>
        </Section>

        {/* §4 — chat */}
        <Section number="§4" title={t("routes-datos-abiertos.chat_title")} subtitle="POST /api/chat">
          <p className="text-[13px] text-ink-mute leading-relaxed mb-4">{t("routes-datos-abiertos.chat_intro")}</p>
          <div className="grid md:grid-cols-2 gap-4 mb-4">
            <div className="panel-soft p-4">
              <div className="kicker text-ink-dim mb-2">{t("routes-datos-abiertos.chat_req_kicker")}</div>
              <pre className="font-mono text-[11px] text-ink overflow-x-auto"><code>{`POST /api/chat
Content-Type: application/json
Authorization: Bearer ft_live_…   // required for programmatic / other-origin callers

{
  "messages": [
    { "role": "user", "content": "..." }
  ],
  "lang": "es",          // es | en | pt
  "mode": "normal",      // normal | briefing
  "corpusOnly": false,   // withhold web tools
  "context": {
    "route": "/atlas",
    "country": "BRA",    // ISO-3
    "parameter": "salud"
  }
}`}</code></pre>
            </div>
            <div className="panel-soft p-4">
              <div className="kicker text-ink-dim mb-2">{t("routes-datos-abiertos.chat_clamps_kicker")}</div>
              <ul className="text-xs text-ink-mute leading-relaxed space-y-1.5 list-disc pl-5">
                <li>{t("routes-datos-abiertos.chat_clamp_history")} <code className="font-mono text-[11px]">12</code></li>
                <li>{t("routes-datos-abiertos.chat_clamp_chars")} <code className="font-mono text-[11px]">2000</code></li>
                <li>{t("routes-datos-abiertos.chat_clamp_rounds")}</li>
                <li>{t("routes-datos-abiertos.chat_clamp_output")} <code className="font-mono text-[11px]">2200</code></li>
                <li>{t("routes-datos-abiertos.chat_clamp_last")}</li>
              </ul>
            </div>
          </div>
          <div className="panel-soft overflow-x-auto mb-4">
            <table className="w-full text-xs min-w-[520px]">
              <thead className="bg-bg-soft text-ink-dim font-mono">
                <tr>
                  <th className="text-left px-4 py-2.5">{t("routes-datos-abiertos.chat_sse_th_event")}</th>
                  <th className="text-left px-4 py-2.5">{t("routes-datos-abiertos.chat_sse_th_payload")}</th>
                  <th className="text-left px-4 py-2.5">{t("routes-datos-abiertos.chat_sse_th_meaning")}</th>
                </tr>
              </thead>
              <tbody className="text-ink-mute">
                {[
                  { ev: "provider", p: "{ id, sovereign }", d: t("routes-datos-abiertos.chat_sse_provider") },
                  { ev: "text", p: "{ d }", d: t("routes-datos-abiertos.chat_sse_text") },
                  { ev: "reset_text", p: "{}", d: t("routes-datos-abiertos.chat_sse_reset") },
                  { ev: "tool", p: "{ name, detail }", d: t("routes-datos-abiertos.chat_sse_tool") },
                  { ev: "citations", p: "{ items[] }", d: t("routes-datos-abiertos.chat_sse_citations") },
                  { ev: "revising", p: "{}", d: t("routes-datos-abiertos.chat_sse_revising") },
                  { ev: "verify", p: "{ ... }", d: t("routes-datos-abiertos.chat_sse_verify") },
                  { ev: "followups", p: "{ items[] }", d: t("routes-datos-abiertos.chat_sse_followups") },
                  { ev: "done", p: "{ usage }", d: t("routes-datos-abiertos.chat_sse_done") },
                  { ev: "error", p: "{ code, message }", d: t("routes-datos-abiertos.chat_sse_error") },
                ].map((r) => (
                  <tr key={r.ev} className="border-t border-line-soft align-top">
                    <td className="px-4 py-2.5 font-mono text-cite">{r.ev}</td>
                    <td className="px-4 py-2.5 font-mono">{r.p}</td>
                    <td className="px-4 py-2.5 leading-snug">{r.d}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-ink-mute leading-relaxed mb-1">
            <span className="text-ink">{t("routes-datos-abiertos.chat_errcodes_label")}</span>{" "}
            <code className="font-mono text-[11px]">not_configured</code> ·{" "}
            <code className="font-mono text-[11px]">api_key_required</code> ·{" "}
            <code className="font-mono text-[11px]">insufficient_credits</code> ·{" "}
            <code className="font-mono text-[11px]">bad_request</code> ·{" "}
            <code className="font-mono text-[11px]">rate_limited</code> ·{" "}
            <code className="font-mono text-[11px]">upstream</code> ·{" "}
            <code className="font-mono text-[11px]">internal</code>. {t("routes-datos-abiertos.chat_errcodes_note")}
          </p>
          <p className="text-xs text-ink-mute leading-relaxed">{t("routes-datos-abiertos.chat_ssrf_note")}</p>
        </Section>

        {/* §5 — MCP */}
        <Section number="§5" title={t("routes-datos-abiertos.mcp_title")} subtitle="POST /api/mcp">
          <p className="text-[13px] text-ink-mute leading-relaxed mb-4">{t("routes-datos-abiertos.mcp_intro")}</p>
          <div className="grid md:grid-cols-2 gap-4 mb-4">
            <div className="panel-soft p-4">
              <div className="kicker text-ink-dim mb-2">{t("routes-datos-abiertos.mcp_connect_kicker")}</div>
              <pre className="font-mono text-[11px] text-ink overflow-x-auto"><code>{`// claude_desktop_config.json / cursor mcp.json
{
  "mcpServers": {
    "futuros": {
      "url": "${origin}/api/mcp",
      "headers": { "Authorization": "Bearer $FUTUROS_API_KEY" }
    }
  }
}`}</code></pre>
            </div>
            <div className="panel-soft p-4">
              <div className="kicker text-ink-dim mb-2">{t("routes-datos-abiertos.mcp_list_kicker")}</div>
              <pre className="font-mono text-[11px] text-ink overflow-x-auto"><code>{`curl -s ${origin}/api/mcp \\
  -H 'Authorization: Bearer $FUTUROS_API_KEY' \\
  -H 'Content-Type: application/json' \\
  -d '{"jsonrpc":"2.0","id":1,
       "method":"tools/list"}' \\
  | jq '.result.tools[].name'`}</code></pre>
            </div>
          </div>
          <ul className="text-xs text-ink-mute leading-relaxed space-y-1.5 list-disc pl-5 mb-3">
            <li>{t("routes-datos-abiertos.mcp_jsonrpc")}</li>
            <li>{t("routes-datos-abiertos.mcp_methods")} <code className="font-mono text-[11px]">initialize</code>, <code className="font-mono text-[11px]">ping</code>, <code className="font-mono text-[11px]">tools/list</code>, <code className="font-mono text-[11px]">tools/call</code>. {t("routes-datos-abiertos.mcp_get_note")}</li>
            <li>{t("routes-datos-abiertos.mcp_batch")}</li>
            <li>{t("routes-datos-abiertos.mcp_isolation")}</li>
            <li>{t("routes-datos-abiertos.mcp_allowlist")}</li>
          </ul>
          <p className="text-xs text-ink-mute leading-relaxed mb-1">
            <span className="text-ink">{t("routes-datos-abiertos.mcp_tools_label")}</span>{" "}
            <span className="font-mono text-[11px]">resolve_metric · get_parameter_data · compare_countries · get_news · get_regional_pulse · find_pilots · get_pilot · get_data_health · compute · get_discoveries · recommend_action · search_corpus · get_dataset · get_series · resolve_citations</span>
          </p>
          <p className="text-xs text-ink-mute leading-relaxed">
            <span className="text-ink">{t("routes-datos-abiertos.mcp_errcodes_label")}</span>{" "}
            <code className="font-mono text-[11px]">-32700</code> · <code className="font-mono text-[11px]">-32600</code> · <code className="font-mono text-[11px]">-32601</code> · <code className="font-mono text-[11px]">-32602</code> · <code className="font-mono text-[11px]">-32603</code> · <code className="font-mono text-[11px]">-32000</code>. {t("routes-datos-abiertos.mcp_errcodes_note")}
          </p>
        </Section>

        {/* §6 — consensus */}
        <Section number="§6" title={t("routes-datos-abiertos.consensus_title")} subtitle="/api/consensus">
          <p className="text-[13px] text-ink-mute leading-relaxed mb-4">{t("routes-datos-abiertos.consensus_intro")}</p>
          <ul className="text-xs text-ink-mute leading-relaxed space-y-1.5 list-disc pl-5 mb-4">
            <li><code className="font-mono text-[11px] text-cite">GET /api/consensus</code> → <code className="font-mono text-[11px]">{"{ configured, degraded?, n, vectors[] }"}</code>. {t("routes-datos-abiertos.consensus_get")}</li>
            <li><code className="font-mono text-[11px] text-cite">POST /api/consensus</code> <code className="font-mono text-[11px]">{"{ id, votes }"}</code> → {t("routes-datos-abiertos.consensus_post")}</li>
            <li>{t("routes-datos-abiertos.consensus_configured")}</li>
            <li>{t("routes-datos-abiertos.consensus_caps")}</li>
          </ul>
        </Section>

        {/* §7 — contribute / revoke */}
        <Section number="§7" title={t("routes-datos-abiertos.trust_title")} subtitle="/api/contribute · /api/revoke">
          <p className="text-[13px] text-ink-mute leading-relaxed mb-4">{t("routes-datos-abiertos.trust_intro")}</p>
          <div className="panel-soft p-4 mb-4">
            <div className="kicker text-ink-dim mb-2">{t("routes-datos-abiertos.trust_contribute_kicker")}</div>
            <pre className="font-mono text-[11px] text-ink overflow-x-auto"><code>{`POST ${origin}/api/contribute
Content-Type: application/json

{
  "contributor_name": "...",
  "email": "...",            // hashed → contributor_id; never stored raw
  "dataset_title": "...",
  "dataset_description": "...",
  "tier": "...", "license": "...", "privacy": "...",
  "geographies": ["BRA"], "pillars": ["salud"],
  "consent": true
}
→ { ok, receipt: { contribution_id, receipt_hash, points }, persisted }`}</code></pre>
          </div>
          <ul className="text-xs text-ink-mute leading-relaxed space-y-1.5 list-disc pl-5 mb-4">
            <li>{t("routes-datos-abiertos.trust_receipt")}</li>
            <li>{t("routes-datos-abiertos.trust_privacy")} <code className="font-mono text-[11px]">sha256(TRUST_ID_SALT : email)</code>.</li>
            <li>{t("routes-datos-abiertos.trust_registry")} <code className="font-mono text-[11px] text-cite">GET /api/v1/contributions.json</code> · <code className="font-mono text-[11px] text-cite">GET /api/contribute</code>.</li>
          </ul>
          <div className="panel-soft p-4 mb-4">
            <div className="kicker text-ink-dim mb-2">{t("routes-datos-abiertos.trust_revoke_kicker")}</div>
            <pre className="font-mono text-[11px] text-ink overflow-x-auto"><code>{`POST ${origin}/api/revoke
{ "contribution_id": "...", "email": "..." }
// email must re-hash to the pledge's stored contributor_id`}</code></pre>
          </div>
          <div className="panel-soft overflow-x-auto">
            <table className="w-full text-xs min-w-[520px]">
              <thead className="bg-bg-soft text-ink-dim font-mono">
                <tr>
                  <th className="text-left px-4 py-2.5">{t("routes-datos-abiertos.trust_th_status")}</th>
                  <th className="text-left px-4 py-2.5">{t("routes-datos-abiertos.trust_th_meaning")}</th>
                </tr>
              </thead>
              <tbody className="text-ink-mute">
                {[
                  { c: "200 { ok:true }", d: t("routes-datos-abiertos.trust_200_ok") },
                  { c: "200 store_not_configured", d: t("routes-datos-abiertos.trust_200_noop") },
                  { c: "400", d: t("routes-datos-abiertos.trust_400") },
                  { c: "403 ownership_not_verified", d: t("routes-datos-abiertos.trust_403") },
                  { c: "404 contribution_not_found", d: t("routes-datos-abiertos.trust_404") },
                ].map((r) => (
                  <tr key={r.c} className="border-t border-line-soft align-top">
                    <td className="px-4 py-2.5 font-mono text-ink break-all">{r.c}</td>
                    <td className="px-4 py-2.5 leading-snug">{r.d}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap gap-3 text-xs">
            <Link to="/contribuir" className="font-mono px-3 py-1.5 border border-cite/40 text-cite hover:bg-cite/10">
              {t("routes-datos-abiertos.trust_link_contribuir")}
            </Link>
          </div>
        </Section>

        {/* §8 — alerts */}
        <Section number="§8" title={t("routes-datos-abiertos.alerts_title")} subtitle="/api/alerts-subscribe · /api/alerts-digest">
          <ul className="text-xs text-ink-mute leading-relaxed space-y-1.5 list-disc pl-5">
            <li><code className="font-mono text-[11px] text-cite">POST /api/alerts-subscribe</code> · {t("routes-datos-abiertos.alerts_subscribe")}</li>
            <li><code className="font-mono text-[11px] text-cite">GET /api/alerts-digest</code> · {t("routes-datos-abiertos.alerts_get")}</li>
            <li><code className="font-mono text-[11px] text-cite">POST /api/alerts-digest</code> · {t("routes-datos-abiertos.alerts_post")} <code className="font-mono text-[11px]">Authorization: Bearer $CRON_SECRET</code>. {t("routes-datos-abiertos.alerts_post_2")}</li>
          </ul>
        </Section>

        {/* §9 — versioning */}
        <Section number="§9" title={t("routes-datos-abiertos.ver_title")} subtitle={t("routes-datos-abiertos.ver_subtitle")}>
          <ul className="text-[14px] text-ink-mute leading-relaxed space-y-2 list-disc pl-5">
            <li>{t("routes-datos-abiertos.ver_additive")} <code className="font-mono text-[12px]">/api/v2/</code>.</li>
            <li>{t("routes-datos-abiertos.ver_schema")} <code className="font-mono text-[12px] text-cite">/api/v1/openapi.json</code> {t("routes-datos-abiertos.ver_and")} <code className="font-mono text-[12px] text-cite">/api/v1/schemas/*.schema.json</code>.</li>
            <li>{t("routes-datos-abiertos.ver_manifest")} <code className="font-mono text-[12px]">generated_at</code>{t("routes-datos-abiertos.ver_manifest_2")}</li>
          </ul>
          <div className="mt-3 flex flex-wrap gap-3 text-xs">
            <a href="/api/v1/openapi.json" className="font-mono px-3 py-1.5 border border-cite/40 text-cite hover:bg-cite/10">{t("routes-datos-abiertos.ver_link_openapi")}</a>
            <a href="/api/v1/schemas/observation-cell.schema.json" className="font-mono px-3 py-1.5 border border-line text-ink-mute hover:text-ink hover:border-ink-mute">{t("routes-datos-abiertos.ver_link_schema")}</a>
          </div>
        </Section>

        {/* §10 — license & attribution */}
        <Section number="§10" title={t("routes-datos-abiertos.lic_title")} subtitle="CC BY 4.0">
          <p className="text-[14px] text-ink-mute leading-relaxed mb-3">{t("routes-datos-abiertos.lic_body")}</p>
          <div className="panel-soft p-4">
            <div className="kicker text-ink-dim mb-2">{t("routes-datos-abiertos.lic_attr_kicker")}</div>
            <pre className="font-mono text-[11px] text-ink overflow-x-auto whitespace-pre-wrap"><code>{t("routes-datos-abiertos.lic_attr_string", { year: String(new Date().getFullYear()) })}</code></pre>
          </div>
          <p className="text-xs text-ink-mute leading-relaxed mt-3">{t("routes-datos-abiertos.lic_note")}</p>
        </Section>

        {/* §11 — field dictionary */}
        <Section number="§11" title={t("routes-datos-abiertos.fd_title")} subtitle={t("routes-datos-abiertos.fd_subtitle")}>
          <div className="kicker text-ink-dim mb-2">{t("routes-datos-abiertos.fd_cell_kicker")}</div>
          <div className="panel-soft overflow-x-auto mb-5">
            <table className="w-full text-xs min-w-[560px]">
              <thead className="bg-bg-soft text-ink-dim font-mono">
                <tr>
                  <th className="text-left px-4 py-2.5">{t("routes-datos-abiertos.fd_th_field")}</th>
                  <th className="text-left px-4 py-2.5">{t("routes-datos-abiertos.fd_th_desc")}</th>
                </tr>
              </thead>
              <tbody className="text-ink-mute">
                {[
                  { f: "parameter.slug / .label_es", d: t("routes-datos-abiertos.fd_cell_parameter") },
                  { f: "geography.iso3 / .m49 / .name_es", d: t("routes-datos-abiertos.fd_cell_geography") },
                  { f: "confidence", d: t("routes-datos-abiertos.fd_cell_confidence") },
                  { f: "indicators[].indicator_id / .label_es / .unit", d: t("routes-datos-abiertos.fd_cell_indicator") },
                  { f: "indicators[].latest.{year,value}", d: t("routes-datos-abiertos.fd_cell_latest") },
                  { f: "indicators[].delta_pct / .delta_basis", d: t("routes-datos-abiertos.fd_cell_delta") },
                  { f: "indicators[].good_direction", d: t("routes-datos-abiertos.fd_cell_good") },
                  { f: "indicators[].coverage", d: t("routes-datos-abiertos.fd_cell_coverage") },
                  { f: "indicators[].benchmark", d: t("routes-datos-abiertos.fd_cell_benchmark") },
                  { f: "indicators[].sdg.{code,level,goal}", d: t("routes-datos-abiertos.fd_cell_sdg") },
                  { f: "indicators[].source.{name,url,citation_id}", d: t("routes-datos-abiertos.fd_cell_source") },
                  { f: "indicators[].series[].{year,value}", d: t("routes-datos-abiertos.fd_cell_series") },
                ].map((r) => (
                  <tr key={r.f} className="border-t border-line-soft align-top">
                    <td className="px-4 py-2.5 font-mono text-ink break-all">{r.f}</td>
                    <td className="px-4 py-2.5 leading-snug">{r.d}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="kicker text-ink-dim mb-2">{t("routes-datos-abiertos.fd_csv_kicker")}</div>
          <div className="panel-soft overflow-x-auto">
            <table className="w-full text-xs min-w-[560px]">
              <thead className="bg-bg-soft text-ink-dim font-mono">
                <tr>
                  <th className="text-left px-4 py-2.5">{t("routes-datos-abiertos.fd_th_column")}</th>
                  <th className="text-left px-4 py-2.5">{t("routes-datos-abiertos.fd_th_desc")}</th>
                </tr>
              </thead>
              <tbody className="text-ink-mute">
                {[
                  { f: "parameter · iso3 · m49", d: t("routes-datos-abiertos.fd_csv_keys") },
                  { f: "indicator_id · label_es · unit", d: t("routes-datos-abiertos.fd_csv_indicator") },
                  { f: "year · value", d: t("routes-datos-abiertos.fd_csv_yearvalue") },
                  { f: "delta_pct_latest", d: t("routes-datos-abiertos.fd_csv_delta") },
                  { f: "good_direction · coverage", d: t("routes-datos-abiertos.fd_csv_meta") },
                  { f: "vintage_year", d: t("routes-datos-abiertos.fd_csv_vintage") },
                  { f: "sdg_code · sdg_level", d: t("routes-datos-abiertos.fd_csv_sdg") },
                  { f: "source_name · source_url · citation_id", d: t("routes-datos-abiertos.fd_csv_source") },
                ].map((r) => (
                  <tr key={r.f} className="border-t border-line-soft align-top">
                    <td className="px-4 py-2.5 font-mono text-ink break-all">{r.f}</td>
                    <td className="px-4 py-2.5 leading-snug">{r.d}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        {/* §12 — examples */}
        <Section number="§12" title={t("routes-datos-abiertos.ex_title")} subtitle={t("routes-datos-abiertos.ex_subtitle")}>
          <div className="space-y-4">
            <div className="panel-soft p-4">
              <div className="kicker text-ink-dim mb-2">curl · {t("routes-datos-abiertos.ex_read")}</div>
              <pre className="font-mono text-[11px] text-ink overflow-x-auto"><code>{`curl -s ${origin}/api/v1/observations/salud__BRA.json | jq '.indicators[0]'`}</code></pre>
            </div>
            <div className="panel-soft p-4">
              <div className="kicker text-ink-dim mb-2">Python · requests</div>
              <pre className="font-mono text-[11px] text-ink overflow-x-auto"><code>{`import requests
cell = requests.get("${origin}/api/v1/observations/salud__BRA.json").json()
for ind in cell["indicators"]:
    print(ind["indicator_id"], ind["latest"]["value"], ind["source"]["citation_id"])`}</code></pre>
            </div>
            <div className="panel-soft p-4">
              <div className="kicker text-ink-dim mb-2">Python · pandas ({t("routes-datos-abiertos.ex_bulk")})</div>
              <pre className="font-mono text-[11px] text-ink overflow-x-auto"><code>{`import pandas as pd
df = pd.read_csv("${origin}/api/v1/observations.csv")
df.query("parameter == 'educacion' and iso3 == 'MEX'")[["year","value","citation_id"]]`}</code></pre>
            </div>
            <div className="panel-soft p-4">
              <div className="kicker text-ink-dim mb-2">JavaScript · fetch</div>
              <pre className="font-mono text-[11px] text-ink overflow-x-auto"><code>{`const cell = await fetch("${origin}/api/v1/observations/salud__BRA.json").then(r => r.json());
console.log(cell.indicators.map(i => [i.indicator_id, i.latest.value]));`}</code></pre>
            </div>
            <div className="panel-soft p-4">
              <div className="kicker text-ink-dim mb-2">curl · MCP tools/call</div>
              <pre className="font-mono text-[11px] text-ink overflow-x-auto"><code>{`curl -s ${origin}/api/mcp \\
  -H 'Authorization: Bearer $FUTUROS_API_KEY' \\
  -H 'Content-Type: application/json' \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call",
       "params":{"name":"get_parameter_data",
                 "arguments":{"parameter":"salud","country":"BRA"}}}'`}</code></pre>
            </div>
            <div className="panel-soft p-4">
              <div className="kicker text-ink-dim mb-2">JavaScript · {t("routes-datos-abiertos.ex_sse")}</div>
              <pre className="font-mono text-[11px] text-ink overflow-x-auto"><code>{`const res = await fetch("${origin}/api/chat", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "Authorization": "Bearer $FUTUROS_API_KEY",
  },
  body: JSON.stringify({ messages: [{ role: "user", content: "..." }], lang: "es" }),
});
const reader = res.body.getReader();
const dec = new TextDecoder();
for (;;) {
  const { value, done } = await reader.read();
  if (done) break;
  // parse SSE frames: lines "event: <name>" + "data: <json>"
  process.stdout.write(dec.decode(value));
}`}</code></pre>
            </div>
            <div className="panel-soft p-4">
              <div className="kicker text-ink-dim mb-2">curl · POST /api/contribute</div>
              <pre className="font-mono text-[11px] text-ink overflow-x-auto"><code>{`curl -s ${origin}/api/contribute \\
  -H 'Content-Type: application/json' \\
  -d '{"contributor_name":"...","email":"...","dataset_title":"...",
       "dataset_description":"...","tier":"...","license":"...","privacy":"...",
       "geographies":["BRA"],"pillars":["salud"],"consent":true}'`}</code></pre>
            </div>
          </div>
          <p className="text-xs text-ink-mute leading-relaxed mt-4">
            {t("routes-datos-abiertos.ex_docs_note")}{" "}
            <a href={lang === "es" ? "https://docs.futuros.xyz/dev/public-api" : `https://docs.futuros.xyz/${lang}/dev/public-api`} className="text-cite hover:underline font-mono" target="_blank" rel="noreferrer">docs.futuros.xyz/dev/public-api ↗</a>
          </p>
        </Section>

        {status === "ok" && (() => {
          const d = m?.generated_at ? new Date(m.generated_at) : null;
          return d && !isNaN(d.getTime()) ? (
            <p className="kicker text-ink-dim mt-4">
              {t("routes-datos-abiertos.generated", { date: d.toISOString().slice(0, 10) })}
            </p>
          ) : null;
        })()}
      </div>
    </main>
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
        <span className="text-xs text-ink-dim ml-auto hidden md:inline break-all">{subtitle}</span>
      </header>
      {children}
    </section>
  );
}
