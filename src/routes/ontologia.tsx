import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { useLang, useT, type Lang } from "@/i18n/I18nProvider";
import { countryName, paramName } from "@/lib/localize-geo";
import { track } from "@/lib/analytics";

/**
 * /ontologia — the typed entity-graph explorer (SOW Phase 0.3, surfaces G10).
 *
 * Futuros' wedge over the walled terminals is the typed graph nobody else has
 * for LatAm. This is the Palantir-style object browser over it: pick any
 * entity (country, pillar, indicator, source, pilot, actor, legal instrument)
 * and walk its TYPED relationships, then jump into the specialized surface.
 * Reads the deterministic public/data/ontology/{graph,manifest}.json — every
 * edge is a baked field lookup, never an inference.
 */

type EntityType = "country" | "region" | "pillar" | "indicator" | "source" | "pilot" | "persona" | "law";
type Rel = "in_region" | "sourced_from" | "measures" | "addresses" | "deployed_in" | "operates_in" | "influences" | "enacted_in" | "regulates";
interface Node { t: EntityType; l: string; iso?: string; slug?: string; sub?: string }
type Triple = [string, Rel, string];
interface Graph { generated_at: string; node_count: number; edge_count: number; nodes: Record<string, Node>; edges: Triple[] }
interface Manifest {
  generated_at: string; note: string;
  entity_types: { type: EntityType; label: Record<Lang, string>; count: number }[];
  edge_types: { rel: Rel; from: EntityType; to: EntityType; label_es: string; count: number }[];
}

// i18n key suffixes (resolved via useT at render); see src/i18n/*/routes-ontologia.json
const TYPE_LABEL_KEY: Record<EntityType, string> = {
  country: "routes-ontologia.type_country",
  region: "routes-ontologia.type_region",
  pillar: "routes-ontologia.type_pillar",
  indicator: "routes-ontologia.type_indicator",
  source: "routes-ontologia.type_source",
  pilot: "routes-ontologia.type_pilot",
  persona: "routes-ontologia.type_persona",
  law: "routes-ontologia.type_law",
};
const TYPE_COLOR: Record<EntityType, string> = {
  country: "#3471ba", region: "#199e70", pillar: "#1baf7a", indicator: "#eda100",
  source: "#9085e9", pilot: "#eb6834", persona: "#e87ba4", law: "#008300",
};

// forward (selected node is the subject) and inverse (selected node is the object) phrasings
const REL_FWD_KEY: Record<Rel, string> = {
  in_region: "routes-ontologia.rel_fwd_in_region",
  sourced_from: "routes-ontologia.rel_fwd_sourced_from",
  measures: "routes-ontologia.rel_fwd_measures",
  addresses: "routes-ontologia.rel_fwd_addresses",
  deployed_in: "routes-ontologia.rel_fwd_deployed_in",
  operates_in: "routes-ontologia.rel_fwd_operates_in",
  influences: "routes-ontologia.rel_fwd_influences",
  enacted_in: "routes-ontologia.rel_fwd_enacted_in",
  regulates: "routes-ontologia.rel_fwd_regulates",
};
const REL_INV_KEY: Record<Rel, string> = {
  in_region: "routes-ontologia.rel_inv_in_region",
  sourced_from: "routes-ontologia.rel_inv_sourced_from",
  measures: "routes-ontologia.rel_inv_measures",
  addresses: "routes-ontologia.rel_inv_addresses",
  deployed_in: "routes-ontologia.rel_inv_deployed_in",
  operates_in: "routes-ontologia.rel_inv_operates_in",
  influences: "routes-ontologia.rel_inv_influences",
  enacted_in: "routes-ontologia.rel_inv_enacted_in",
  regulates: "routes-ontologia.rel_inv_regulates",
};
const SECTION_ORDER: Rel[] = ["in_region", "sourced_from", "measures", "addresses", "deployed_in", "operates_in", "influences", "enacted_in", "regulates"];
const CHIP_CAP = 24;

function nodeLabel(id: string, n: Node, lang: Lang): string {
  if (n.t === "country" && n.iso) return countryName(n.iso, lang);
  if (n.t === "pillar" && n.slug) return paramName(n.slug, lang);
  if (n.t === "region" && n.slug) return n.slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  return n.l;
}
// a deep-link into the specialized surface for an entity, if one exists
function surfaceLink(id: string, n: Node): { to: string; params?: any; search?: any } | null {
  const raw = id.slice(id.indexOf(":") + 1);
  switch (n.t) {
    case "country": return n.iso ? { to: "/mercados/$iso", params: { iso: n.iso } } : null;
    case "indicator": return { to: "/explorar", search: { m: raw } };
    case "pilot": return { to: "/pilotos/$slug", params: { slug: raw } };
    case "persona": return { to: "/personas/$id", params: { id: raw } };
    case "law": return { to: "/gobernanza/regulacion" };
    case "pillar": return { to: "/prioridades" };
    default: return null;
  }
}

export function OntologiaPage() {
  const { lang } = useLang();
  const t = useT();
  const search = useSearch({ strict: false }) as Record<string, string | undefined>;
  const navigate = useNavigate();
  const [graph, setGraph] = useState<Graph | null>(null);
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [q, setQ] = useState("");

  useEffect(() => {
    let live = true;
    Promise.all([
      fetch("/data/ontology/graph.json").then((r) => r.json()),
      fetch("/data/ontology/manifest.json").then((r) => r.json()),
    ]).then(([g, m]) => { if (live) { setGraph(g); setManifest(m); } }).catch(() => {});
    return () => { live = false; };
  }, []);

  const selId = search.e && graph?.nodes[search.e] ? search.e! : "";
  const select = (id: string | undefined) => {
    if (id && graph?.nodes[id]) track("ontology_select", { type: graph.nodes[id].t });
    navigate({ to: "/ontologia", search: (p: any) => ({ ...p, e: id || undefined }), replace: true });
  };

  // connections of the selected node, grouped by (relation, direction)
  const sections = useMemo(() => {
    if (!graph || !selId) return [];
    type Sec = { rel: Rel; dir: "fwd" | "inv"; header: string; others: string[] };
    const map = new Map<string, Sec>();
    const push = (rel: Rel, dir: "fwd" | "inv", other: string) => {
      const key = `${dir}:${rel}`;
      let s = map.get(key);
      if (!s) { s = { rel, dir, header: (dir === "fwd" ? REL_FWD_KEY : REL_INV_KEY)[rel], others: [] }; map.set(key, s); }
      s.others.push(other);
    };
    for (const [from, rel, to] of graph.edges) {
      if (from === selId) push(rel, "fwd", to);
      else if (to === selId) push(rel, "inv", from);
    }
    return [...map.values()].sort((a, b) => {
      const d = SECTION_ORDER.indexOf(a.rel) - SECTION_ORDER.indexOf(b.rel);
      return d !== 0 ? d : a.dir === "fwd" ? -1 : 1;
    });
  }, [graph, selId, lang]);

  const totalConn = useMemo(() => sections.reduce((n, s) => n + s.others.length, 0), [sections]);

  // search results, grouped by type, capped
  const results = useMemo(() => {
    if (!graph || q.trim().length < 2) return [];
    const needle = q.trim().toLowerCase();
    const out: { id: string; n: Node }[] = [];
    for (const [id, n] of Object.entries(graph.nodes)) {
      const lbl = nodeLabel(id, n, lang).toLowerCase();
      if (lbl.includes(needle) || n.l.toLowerCase().includes(needle)) { out.push({ id, n }); if (out.length >= 60) break; }
    }
    return out.sort((a, b) => nodeLabel(a.id, a.n, lang).length - nodeLabel(b.id, b.n, lang).length);
  }, [graph, q, lang]);

  if (!graph || !manifest) return <PageShell crumb={t("routes-ontologia.crumb")} title={t("routes-ontologia.title")} width="full"><p className="kicker opacity-70">…</p></PageShell>;

  const sel = selId ? graph.nodes[selId] : null;
  const hubCountries = Object.entries(graph.nodes).filter(([, n]) => n.t === "country").sort((a, b) => nodeLabel(a[0], a[1], lang).localeCompare(nodeLabel(b[0], b[1], lang)));
  const hubPillars = Object.entries(graph.nodes).filter(([, n]) => n.t === "pillar");

  const TypeChip = ({ id, n }: { id: string; n: Node }) => (
    <button onClick={() => { setQ(""); select(id); }} title={t(TYPE_LABEL_KEY[n.t])}
      className="text-[11px] px-2 py-0.5 rounded-full border border-[var(--hairline)] opacity-80 hover:opacity-100 hover:border-current inline-flex items-center gap-1 max-w-full"
      style={{ color: TYPE_COLOR[n.t] }}>
      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: TYPE_COLOR[n.t] }} />
      <span className="truncate text-[var(--ink)]">{nodeLabel(id, n, lang)}</span>
      {n.sub && <span className="opacity-40 text-[var(--ink)] hidden sm:inline">· {n.sub}</span>}
    </button>
  );

  return (
    <PageShell crumb={t("routes-ontologia.crumb")} title={t("routes-ontologia.title")} width="full">
      <p className="text-base opacity-80 max-w-[860px] mb-4">{t("routes-ontologia.intro")}</p>

      {/* search */}
      <div className="relative max-w-[460px] mb-4">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("routes-ontologia.search")}
          className="w-full bg-transparent border border-[var(--hairline)] rounded px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]" />
        {q.trim().length >= 2 && (
          <div className="absolute z-30 mt-1 w-full max-h-[340px] overflow-y-auto bg-[var(--bg)] border border-[var(--hairline)] rounded-lg p-2 shadow-xl">
            {results.length === 0 ? <p className="kicker text-[10px] opacity-50 p-2">{t("routes-ontologia.noResults")}</p> :
              results.map(({ id, n }) => (
                <button key={id} onClick={() => { setQ(""); select(id); }} className="flex items-center gap-2 w-full text-left text-sm py-1 px-1.5 rounded hover:bg-[var(--hairline)]/30">
                  <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: TYPE_COLOR[n.t] }} />
                  <span className="truncate">{nodeLabel(id, n, lang)}</span>
                  <span className="kicker text-[9px] opacity-50 ml-auto shrink-0">{t(TYPE_LABEL_KEY[n.t])}</span>
                </button>
              ))}
          </div>
        )}
      </div>

      {!sel ? (
        <>
          {/* schema overview */}
          <div className="grid md:grid-cols-2 gap-5 mb-7">
            <div className="border border-[var(--hairline)] rounded-lg p-4">
              <div className="kicker text-[10px] opacity-60 mb-2">{t("routes-ontologia.entities")}</div>
              <div className="flex flex-wrap gap-1.5">
                {manifest.entity_types.map((e) => (
                  <span key={e.type} className="text-[11px] px-2 py-0.5 rounded-full border border-[var(--hairline)] inline-flex items-center gap-1" style={{ color: TYPE_COLOR[e.type] }}>
                    <span className="w-1.5 h-1.5 rounded-full" style={{ background: TYPE_COLOR[e.type] }} />
                    <span className="text-[var(--ink)]">{e.label[lang]}</span>
                    <span className="font-mono opacity-60 text-[var(--ink)]">{e.count.toLocaleString(lang)}</span>
                  </span>
                ))}
              </div>
            </div>
            <div className="border border-[var(--hairline)] rounded-lg p-4">
              <div className="kicker text-[10px] opacity-60 mb-2">{t("routes-ontologia.relations")}</div>
              <ul className="space-y-0.5 text-[11px]">
                {manifest.edge_types.map((e) => (
                  <li key={e.rel} className="flex items-center gap-1.5">
                    <span style={{ color: TYPE_COLOR[e.from] }}>{t(TYPE_LABEL_KEY[e.from])}</span>
                    <span className="opacity-50">— {t(REL_FWD_KEY[e.rel]).toLowerCase()} →</span>
                    <span style={{ color: TYPE_COLOR[e.to] }}>{t(TYPE_LABEL_KEY[e.to])}</span>
                    <span className="font-mono opacity-40 ml-auto">{e.count.toLocaleString(lang)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* hubs */}
          <div className="kicker text-[10px] opacity-60 mb-2">{t("routes-ontologia.hubs")}</div>
          <div className="flex flex-wrap gap-1.5 mb-4">{hubPillars.map(([id, n]) => <TypeChip key={id} id={id} n={n} />)}</div>
          <div className="flex flex-wrap gap-1.5 mb-2">{hubCountries.map(([id, n]) => <TypeChip key={id} id={id} n={n} />)}</div>
          <p className="kicker text-[10px] opacity-45 mt-8">{graph.node_count.toLocaleString(lang)} {t("routes-ontologia.nodes")} · {graph.edge_count.toLocaleString(lang)} {t("routes-ontologia.edges")}</p>
        </>
      ) : (
        <>
          {/* selected entity header */}
          <div className="flex flex-wrap items-center gap-3 mb-1">
            <span className="w-2.5 h-2.5 rounded-full" style={{ background: TYPE_COLOR[sel.t] }} />
            <h2 className="text-xl font-semibold">{nodeLabel(selId, sel, lang)}</h2>
            <span className="kicker text-[10px] px-2 py-0.5 rounded-full border border-[var(--hairline)]" style={{ color: TYPE_COLOR[sel.t] }}>{t(TYPE_LABEL_KEY[sel.t])}</span>
            {sel.sub && <span className="kicker text-[10px] opacity-50">{sel.sub}</span>}
            {(() => { const lk = surfaceLink(selId, sel); return lk ? <Link {...(lk as any)} onClick={() => track("ontology_open_surface", { type: sel.t })} className="text-[11px] px-2 py-0.5 rounded border border-[var(--hairline)] opacity-80 hover:opacity-100 hover:border-[var(--color-accent)] ml-1">{t("routes-ontologia.openIn")} ↗</Link> : null; })()}
          </div>
          <p className="kicker text-[10px] opacity-50 mb-5">{totalConn.toLocaleString(lang)} {t("routes-ontologia.connections")}</p>

          <div className="grid md:grid-cols-2 gap-5">
            {sections.map((s) => {
              const shown = s.others.slice(0, CHIP_CAP);
              const rest = s.others.length - shown.length;
              return (
                <div key={`${s.dir}:${s.rel}`} className="border border-[var(--hairline)] rounded-lg p-4">
                  <div className="flex items-baseline justify-between mb-2">
                    <span className="text-sm font-semibold">{t(s.header)}</span>
                    <span className="font-mono text-[10px] opacity-50">{s.others.length}</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {shown.map((oid) => { const on = graph.nodes[oid]; return on ? <TypeChip key={oid} id={oid} n={on} /> : null; })}
                    {rest > 0 && <span className="text-[11px] opacity-50 self-center">+{rest.toLocaleString(lang)} {t("routes-ontologia.more")}</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </PageShell>
  );
}
