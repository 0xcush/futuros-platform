import { useMemo, useState } from "react";
import * as d3 from "d3";
import { useT } from "@/i18n/I18nProvider";
import type { AffectedZone, AidShipment, CollectionPoint } from "@/types/colombia";
import { useNum } from "./ui";
import { corridorGraph, roundTons, type CorridorNode } from "./lib/logistics";

const W = 900;
const ROW = 15;
const PAD_TOP = 28;
const PAD_BOTTOM = 16;
const COL_ORIGIN = 250;
const COL_HUB = 470;
const COL_DEST = 660;
const NODE_W = 9;

/** Collection-point names all start with the same three words; the tail is the identity. */
function shortName(name: string): string {
  return name.replace(/^Punto de acopio\s+/i, "").replace(/^Centro log[íi]stico\s+/i, "");
}

/**
 * The corridor: every collection point → the Cali air hub → every destination
 * municipality, line weight by tonnage.
 *
 * Points that have moved nothing still get a node. An empty node is the most
 * useful thing on this diagram — it is a staffed, open collection point whose
 * stock is not moving, which is a dispatch decision waiting to be made, and
 * hiding it would make the network look busier than it is.
 */
export function CorridorView({
  shipments,
  points,
  zones,
}: {
  shipments: AidShipment[];
  points: CollectionPoint[];
  zones: AffectedZone[];
}) {
  const t = useT();
  const num = useNum();
  const [active, setActive] = useState<string | null>(null);

  const graph = useMemo(() => corridorGraph(shipments, points, zones), [shipments, points, zones]);

  const rows = Math.max(graph.origins.length, graph.destinations.length);
  const H = PAD_TOP + rows * ROW + PAD_BOTTOM;

  const y = (list: CorridorNode[], i: number) => {
    const span = rows * ROW;
    const step = span / Math.max(list.length, 1);
    return PAD_TOP + step * (i + 0.5);
  };

  const originY = new Map(graph.origins.map((n, i) => [n.id, y(graph.origins, i)]));
  const destY = new Map(graph.destinations.map((n, i) => [n.id, y(graph.destinations, i)]));
  const hubY = PAD_TOP + (rows * ROW) / 2;

  const width = d3.scaleSqrt().domain([0, graph.maxLinkTons || 1]).range([0.6, 7]);
  const path = d3
    .linkHorizontal<{ source: [number, number]; target: [number, number] }, [number, number]>()
    .source((d) => d.source)
    .target((d) => d.target);

  const nodeById = new Map<string, CorridorNode>([
    ...graph.origins.map((n) => [n.id, n] as const),
    ...graph.destinations.map((n) => [n.id, n] as const),
    [graph.hub.id, graph.hub],
  ]);

  const isDim = (source: string, target: string) =>
    active !== null && active !== source && active !== target && active !== graph.hub.id;

  const selected = active ? nodeById.get(active) : undefined;

  return (
    <div>
      <div className="border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] overflow-x-auto">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="block min-w-[860px] w-full"
          style={{ height: H }}
          role="img"
          aria-label={t("colombia.logistica.corridor.aria")}
        >
          <text x={COL_ORIGIN - NODE_W - 6} y={16} textAnchor="end" className="fill-[var(--ink-3)]" fontSize={9} fontFamily="var(--font-mono, monospace)">
            {t("colombia.logistica.corridor.col_origin")}
          </text>
          <text x={COL_HUB} y={16} textAnchor="middle" className="fill-[var(--ink-3)]" fontSize={9} fontFamily="var(--font-mono, monospace)">
            {t("colombia.logistica.corridor.col_hub")}
          </text>
          <text x={COL_DEST + NODE_W + 6} y={16} className="fill-[var(--ink-3)]" fontSize={9} fontFamily="var(--font-mono, monospace)">
            {t("colombia.logistica.corridor.col_dest")}
          </text>

          {graph.links.map((l) => {
            const inbound = l.target === graph.hub.id;
            const sy = inbound ? originY.get(l.source) : hubY;
            const ty = inbound ? hubY : destY.get(l.target);
            if (sy == null || ty == null) return null;
            const source: [number, number] = inbound ? [COL_ORIGIN + NODE_W, sy] : [COL_HUB + NODE_W, sy];
            const target: [number, number] = inbound ? [COL_HUB - NODE_W, ty] : [COL_DEST - NODE_W, ty];
            const dim = isDim(l.source, l.target);
            const origin = inbound ? nodeById.get(l.source) : undefined;
            const stroke = origin?.diaspora ? "var(--series-2)" : inbound ? "var(--series-1)" : "var(--accent)";
            return (
              <path
                key={`${l.source}-${l.target}`}
                d={path({ source, target }) ?? undefined}
                fill="none"
                stroke={stroke}
                strokeWidth={width(l.tons)}
                strokeOpacity={dim ? 0.05 : active ? 0.55 : 0.28}
                strokeLinecap="round"
              />
            );
          })}

          {graph.origins.map((n) => (
            <NodeMark
              key={n.id}
              node={n}
              x={COL_ORIGIN}
              y={originY.get(n.id) ?? 0}
              anchor="end"
              label={`${shortName(n.label)} · ${n.sublabel}`}
              value={n.shipments > 0 ? `${num(roundTons(n.tons), 1)} t` : t("colombia.logistica.corridor.no_flow")}
              dim={active !== null && active !== n.id}
              onFocus={() => setActive(n.id)}
              onBlur={() => setActive(null)}
            />
          ))}

          <NodeMark
            node={graph.hub}
            x={COL_HUB}
            y={hubY}
            anchor="hub"
            label={graph.hub.sublabel}
            value={`${num(roundTons(graph.hub.tons), 1)} t`}
            dim={false}
            onFocus={() => setActive(graph.hub.id)}
            onBlur={() => setActive(null)}
          />

          {graph.destinations.map((n) => (
            <NodeMark
              key={n.id}
              node={n}
              x={COL_DEST}
              y={destY.get(n.id) ?? 0}
              anchor="start"
              label={`${n.label}${n.sublabel ? ` · ${n.sublabel}` : ""}`}
              value={`${num(roundTons(n.tons), 1)} t`}
              dim={active !== null && active !== n.id}
              onFocus={() => setActive(n.id)}
              onBlur={() => setActive(null)}
            />
          ))}
        </svg>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2">
        <LegendSwatch color="var(--series-1)" label={t("colombia.logistica.corridor.legend_national")} />
        <LegendSwatch color="var(--series-2)" label={t("colombia.logistica.corridor.legend_diaspora")} />
        <LegendSwatch color="var(--accent)" label={t("colombia.logistica.corridor.legend_dispatch")} />
        <span className="font-mono text-[9px] text-[var(--ink-3)]">
          {t("colombia.logistica.corridor.legend_weight")}
        </span>
      </div>

      <p className="text-xs text-[var(--ink-2)] mt-2 min-h-[1.5em]">
        {selected
          ? t("colombia.logistica.corridor.selected", {
              name: selected.label,
              tons: num(roundTons(selected.tons), 1),
              units: num(selected.units),
              shipments: num(selected.shipments),
            })
          : t("colombia.logistica.corridor.hint")}
      </p>
    </div>
  );
}

function NodeMark({
  node,
  x,
  y,
  anchor,
  label,
  value,
  dim,
  onFocus,
  onBlur,
}: {
  node: CorridorNode;
  x: number;
  y: number;
  anchor: "start" | "end" | "hub";
  label: string;
  value: string;
  dim: boolean;
  onFocus: () => void;
  onBlur: () => void;
}) {
  const isHub = anchor === "hub";
  const height = isHub ? 40 : 9;
  const fill = node.shipments === 0 ? "var(--hairline)" : node.diaspora ? "var(--series-2)" : "var(--accent)";
  const textX = anchor === "end" ? x - NODE_W - 6 : x + NODE_W + 6;
  const textAnchor = anchor === "end" ? "end" : "start";
  return (
    <g
      opacity={dim ? 0.35 : 1}
      onMouseEnter={onFocus}
      onMouseLeave={onBlur}
      onFocus={onFocus}
      onBlur={onBlur}
      tabIndex={0}
      style={{ cursor: "default", outline: "none" }}
    >
      <rect x={x - NODE_W / 2} y={y - height / 2} width={NODE_W} height={height} fill={fill} rx={1} />
      {isHub ? (
        <>
          <text x={x} y={y - height / 2 - 6} textAnchor="middle" fontSize={10} fontFamily="var(--font-mono, monospace)" className="fill-[var(--ink)]">
            {label}
          </text>
          <text x={x} y={y + height / 2 + 12} textAnchor="middle" fontSize={9} fontFamily="var(--font-mono, monospace)" className="fill-[var(--ink-3)]">
            {value}
          </text>
        </>
      ) : (
        <text x={textX} y={y + 3} textAnchor={textAnchor} fontSize={9} fontFamily="var(--font-mono, monospace)" className="fill-[var(--ink-2)]">
          {node.diaspora ? "◇ " : ""}
          {label}
          <tspan className="fill-[var(--ink-3)]"> · {value}</tspan>
        </text>
      )}
    </g>
  );
}

function LegendSwatch({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="w-3 h-0.5" style={{ backgroundColor: color }} aria-hidden />
      <span className="font-mono text-[9px] text-[var(--ink-3)]">{label}</span>
    </span>
  );
}
