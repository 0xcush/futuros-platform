import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import * as d3 from "d3";
import { TopNav } from "@/components/TopNav";
import { COUNTRIES_ALPHA, countryByIso } from "@/data/geographies";
import { PARAMETERS } from "@/data/parameters";
import { countryName, paramName } from "@/lib/localize-geo";
import { useShadowIndex, bandHex } from "@/lib/shadow-store";
import { useLang, useT } from "@/i18n/I18nProvider";
import type { ParameterSlug } from "@futuros/shared";

interface GraphNode {
  id: string;
  name: string;
  iso3?: string;
  multilateral?: boolean;
  layer?: 1 | 2 | 3;
  role?: string;
  agency?: string;
  external: boolean;
  in_degree: number;
  out_degree: number;
}

interface GraphEdge {
  source: string;
  target: string;
  relation: string;
  external: boolean;
}

interface GraphFile {
  generated_at: string;
  node_count: number;
  edge_count: number;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

// d3-force will mutate node objects with x/y/vx/vy.
type SimNode = GraphNode & d3.SimulationNodeDatum;
type SimEdge = d3.SimulationLinkDatum<SimNode> & { relation: string; external: boolean };

export function PersonasInfluenceGraphPage() {
  const [graph, setGraph] = useState<GraphFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [iso3, setIso3] = useState<string | "all">("all");
  const [paramFilter, setParamFilter] = useState<ParameterSlug | "all">("all");
  const [hideExternal, setHideExternal] = useState(false);
  const [hovered, setHovered] = useState<GraphNode | null>(null);
  const [affinityById, setAffinityById] = useState<Record<string, ParameterSlug[]>>({});
  const svgRef = useRef<SVGSVGElement | null>(null);
  const navigate = useNavigate();
  const shadowMap = useShadowIndex();
  const t = useT();
  const { lang } = useLang();

  // The 25-economy menu is ES-sorted at module level; re-sort on the resolved
  // name so the EN/PT menus are alphabetical too (in ES the order is identical).
  const countriesAlpha = useMemo(
    () =>
      [...COUNTRIES_ALPHA].sort((a, b) =>
        countryName(a.iso3, lang).localeCompare(countryName(b.iso3, lang), lang),
      ),
    [lang],
  );

  // Graph nodes outside the 25-economy roster (BRB, ESP, USA) had no option in
  // this menu either, so they could be seen but never isolated.
  const extraCountries = useMemo(() => {
    const isos = new Set<string>();
    for (const n of graph?.nodes ?? []) {
      if (n.external || n.multilateral || !n.iso3) continue;
      if (!countryByIso(n.iso3)) isos.add(n.iso3);
    }
    return [...isos]
      .map((iso) => ({ iso3: iso, label: countryName(iso, lang) || iso }))
      .sort((a, b) => a.label.localeCompare(b.label, lang));
  }, [graph, lang]);

  // Load the graph + a lightweight slug → parameter_affinity lookup from
  // the persona index (so we can filter by parameter).
  useEffect(() => {
    Promise.all([
      fetch("/data/personas/_graph.json").then((r) => (r.ok ? r.json() : Promise.reject(new Error(`graph ${r.status}`)))),
      fetch("/data/personas/_index.json").then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([g, idx]) => {
        setGraph(g as GraphFile);
        if (idx?.entries) {
          const m: Record<string, ParameterSlug[]> = {};
          for (const e of idx.entries as { id: string; parameter_affinity: ParameterSlug[] }[]) {
            m[e.id] = e.parameter_affinity ?? [];
          }
          setAffinityById(m);
        }
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  const filteredNodes = useMemo(() => {
    if (!graph) return [] as GraphNode[];
    return graph.nodes.filter((n) => {
      if (hideExternal && n.external) return false;
      if (iso3 !== "all" && !n.external) {
        if (iso3 === "MUL" ? !n.multilateral : n.iso3 !== iso3) return false;
      }
      if (paramFilter !== "all" && !n.external) {
        const aff = affinityById[n.id];
        if (!aff || !aff.includes(paramFilter)) return false;
      }
      return true;
    });
  }, [graph, hideExternal, iso3, paramFilter, affinityById]);

  const filteredEdges = useMemo(() => {
    if (!graph) return [] as GraphEdge[];
    const allowed = new Set(filteredNodes.map((n) => n.id));
    return graph.edges.filter((e) => allowed.has(e.source) && allowed.has(e.target));
  }, [graph, filteredNodes]);

  // Render with d3-force. The simulation is reset whenever the filtered
  // node set changes — small graph (~60 nodes), so cost is trivial.
  useEffect(() => {
    if (!svgRef.current || filteredNodes.length === 0) return;

    const svg = d3.select(svgRef.current);
    svg.selectAll("*").remove();

    const width = svgRef.current.clientWidth;
    const height = svgRef.current.clientHeight;

    const simNodes: SimNode[] = filteredNodes.map((n) => ({ ...n }));
    const byId = new Map(simNodes.map((n) => [n.id, n]));
    const simEdges: SimEdge[] = filteredEdges
      .map((e) => ({
        source: byId.get(e.source)!,
        target: byId.get(e.target)!,
        relation: e.relation,
        external: e.external,
      }))
      .filter((e) => e.source && e.target);

    const radius = (n: GraphNode) => {
      if (n.external) return 4;
      const sh = shadowMap?.get(n.id);
      const r = sh?.readiness ?? 30;
      return 5 + (r / 100) * 9;
    };

    const sim = d3
      .forceSimulation<SimNode>(simNodes)
      .force("charge", d3.forceManyBody().strength(-180))
      .force(
        "link",
        d3.forceLink<SimNode, SimEdge>(simEdges).id((d) => d.id).distance(80).strength(0.45)
      )
      .force("center", d3.forceCenter(width / 2, height / 2))
      .force("collide", d3.forceCollide<SimNode>((d) => radius(d) + 4));

    const root = svg.append("g");

    // Zoom/pan support.
    svg.call(
      d3
        .zoom<SVGSVGElement, unknown>()
        .scaleExtent([0.4, 3])
        .on("zoom", (ev) => root.attr("transform", ev.transform.toString()))
    );

    const link = root
      .append("g")
      .attr("stroke", "rgba(150, 150, 150, 0.35)")
      .attr("stroke-width", 0.8)
      .selectAll("line")
      .data(simEdges)
      .join("line")
      .attr("stroke-dasharray", (d) => (d.external ? "2,2" : null));

    const node = root
      .append("g")
      .selectAll<SVGGElement, SimNode>("g")
      .data(simNodes)
      .join("g")
      .style("cursor", (d) => (d.external ? "default" : "pointer"))
      .on("click", (_ev, d) => {
        if (!d.external) navigate({ to: "/personas/$id", params: { id: d.id } });
      })
      .on("mouseenter", (_ev, d) => setHovered(d))
      .on("mouseleave", () => setHovered(null));

    // d3 sets SVG presentation attributes, which don't resolve CSS var() — so
    // these are hardcoded light-mode hexes (dark mode deferred for the canvas).
    const nodeColor = (d: GraphNode): string => {
      if (d.external) return "#4d545e";  // --ink-2 — out of rolodex
      const sh = shadowMap?.get(d.id);
      if (!sh) return "#6d7380";          // --ink-3 — no shadow yet
      return bandHex(sh.readiness);       // status good→bad
    };

    node
      .append("circle")
      .attr("r", (d) => radius(d))
      .attr("fill", (d) => nodeColor(d))
      .attr("stroke", "rgba(18,21,26,0.15)")
      .attr("stroke-width", 1);

    node
      .append("text")
      .text((d) => d.name)
      .attr("x", (d) => radius(d) + 4)
      .attr("y", 3)
      .attr("font-size", 9)
      .attr("font-family", "ui-monospace, SFMono-Regular, monospace")
      .attr("fill", "rgba(18, 21, 26, 0.85)")
      .attr("pointer-events", "none");

    const drag = d3
      .drag<SVGGElement, SimNode>()
      .on("start", (event, d) => {
        if (!event.active) sim.alphaTarget(0.3).restart();
        d.fx = d.x;
        d.fy = d.y;
      })
      .on("drag", (event, d) => {
        d.fx = event.x;
        d.fy = event.y;
      })
      .on("end", (event, d) => {
        if (!event.active) sim.alphaTarget(0);
        d.fx = null;
        d.fy = null;
      });
    node.call(drag);

    sim.on("tick", () => {
      link
        .attr("x1", (d) => (d.source as SimNode).x ?? 0)
        .attr("y1", (d) => (d.source as SimNode).y ?? 0)
        .attr("x2", (d) => (d.target as SimNode).x ?? 0)
        .attr("y2", (d) => (d.target as SimNode).y ?? 0);
      node.attr("transform", (d) => `translate(${d.x ?? 0}, ${d.y ?? 0})`);
    });

    return () => {
      sim.stop();
    };
  }, [filteredNodes, filteredEdges, shadowMap, navigate]);

  return (
    <div className="min-h-[100svh] flex flex-col bg-[var(--bg)]">
      <TopNav
        crumb={
          <span className="flex items-center gap-2">
            <Link
              to="/personas"
              className="tap-target text-[var(--accent)] hover:text-[var(--accent-2)]"
            >
              ← {t("routes-personas-red.crumb_personas")}
            </Link>
            <span className="text-[var(--ink-3)]">{t("routes-personas-red.crumb_influence_network")}</span>
          </span>
        }
      />

      <main className="flex-1 px-4 sm:px-5 py-5 pb-24 md:pb-12 max-w-[1400px] mx-auto w-full flex flex-col">
        <header className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-light">{t("routes-personas-red.title")}</h1>
            <p className="text-[13px] text-[var(--ink-2)] mt-1 max-w-2xl">
              {t("routes-personas-red.intro")}
            </p>
          </div>
          {graph && (
            <p className="kicker">
              {t("routes-personas-red.counts", {
                shownNodes: filteredNodes.length,
                totalNodes: graph.node_count,
                shownEdges: filteredEdges.length,
                totalEdges: graph.edge_count,
              })}
            </p>
          )}
        </header>

        <section className="mb-3 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2">
          <select
            value={iso3}
            onChange={(e) => setIso3(e.target.value)}
            className="px-3 py-2 text-[13px] bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] font-mono"
          >
            <option value="all">{t("routes-personas-red.filter_all_countries")}</option>
            <option value="MUL">{t("routes-personas-red.filter_multilateral")}</option>
            {countriesAlpha.map((c) => (
              <option key={c.iso3} value={c.iso3}>
                {countryName(c.iso3, lang)}
              </option>
            ))}
            {extraCountries.length > 0 && (
              <optgroup label={t("routes-personas-red.filter_group_outside")}>
                {extraCountries.map((c) => (
                  <option key={c.iso3} value={c.iso3}>
                    {c.label}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <select
            value={paramFilter}
            onChange={(e) => setParamFilter(e.target.value as ParameterSlug | "all")}
            className="px-3 py-2 text-[13px] bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] font-mono"
          >
            <option value="all">{t("routes-personas-red.filter_any_parameter")}</option>
            {PARAMETERS.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.icon} {paramName(p.slug, lang)}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-2 px-3 py-2 text-[13px] bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] font-mono">
            <input
              type="checkbox"
              checked={hideExternal}
              onChange={(e) => setHideExternal(e.target.checked)}
            />
            {t("routes-personas-red.hide_external_nodes")}
          </label>
          <div className="flex items-center gap-2 px-3 py-2 text-[11px] bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] font-mono text-[var(--ink-2)]">
            <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: bandHex(85) }} />{t("routes-personas-red.legend_ready")}
            <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: bandHex(60) }} />{t("routes-personas-red.legend_mid")}
            <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: bandHex(35) }} />{t("routes-personas-red.legend_low")}
            <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: bandHex(10) }} />{t("routes-personas-red.legend_blocked")}
            <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: "#4d545e" }} />{t("routes-personas-red.legend_ext")}
          </div>
        </section>

        {error && (
          <div className="bg-[var(--warn)]/10 border border-[var(--warn)]/40 rounded-[2px] p-3 text-[var(--warn)] text-[13px] font-mono mb-3">
            {t("routes-personas-red.error_loading_graph", { error })}
          </div>
        )}

        <div className="relative flex-1 aspect-[4/3] md:aspect-[16/10] md:min-h-[600px] bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] overflow-hidden">
          <svg ref={svgRef} className="w-full h-full" />
          {hovered && (
            <div className="absolute top-3 left-3 max-w-[min(320px,calc(100%-24px))] bg-[var(--paper-2)] border border-[var(--hairline)] rounded-[2px] p-3 pointer-events-none">
              <p className="text-[13px] text-[var(--ink)] font-medium">{hovered.name}</p>
              {hovered.role && (
                <p className="text-[11px] text-[var(--ink-2)] mt-0.5">{hovered.role}</p>
              )}
              {hovered.agency && (
                <p className="text-[10px] font-mono text-[var(--ink-3)] uppercase mt-0.5">{hovered.agency}</p>
              )}
              <p className="text-[10px] font-mono text-[var(--ink-3)] mt-1.5">
                {t("routes-personas-red.degree_in_out", {
                  in: hovered.in_degree,
                  out: hovered.out_degree,
                })}
                {hovered.external && ` · ${t("routes-personas-red.external_suffix")}`}
              </p>
              {!hovered.external && (
                <p className="text-[10px] font-mono text-[var(--accent)] mt-0.5">{t("routes-personas-red.click_to_open")}</p>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
