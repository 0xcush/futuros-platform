import { useMemo, useState } from "react";
import type { FondoLedgerEntry, ReconstructionProject } from "@/types/colombia";
import { useLang, useT } from "@/i18n/I18nProvider";
import { formatCop } from "@/components/colombia/shared/CopAmount";
import { useDrawIn } from "@/components/colombia/shared/motion";
import { buildFondoFlow, type FlowPanel, type PositionedNode } from "./flow";
import { seriesColor } from "./ui";

/**
 * The money, drawn.
 *
 * Bands are pesos on a single scale within each panel, which is why the intake
 * panel is dominated by one enormous "sin girar" block: on day 16 the fund has
 * disbursed 14% of what it holds. A flow chart that hid that — by rescaling the
 * spending column to fill the canvas — would be the most flattering and least
 * true drawing on the page.
 */
export function FlowDiagram({
  entries,
  projects,
}: {
  entries: FondoLedgerEntry[];
  projects: ReconstructionProject[];
}) {
  const t = useT();
  const flow = useMemo(
    () => buildFondoFlow(entries, projects, { width: 620, height: 280, nodeWidth: 9, nodePadding: 18 }),
    [entries, projects],
  );

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Panel panel={flow.intake} title={t("colombia.fondo.flow.intake_title")} />
      <Panel panel={flow.spend} title={t("colombia.fondo.flow.spend_title")} />
    </div>
  );
}

function Panel({ panel, title }: { panel: FlowPanel; title: string }) {
  const t = useT();
  const { lang } = useLang();
  const [hovered, setHovered] = useState<string | null>(null);
  // Each band draws itself along its own path, source to destination, once —
  // the money is shown moving in the direction it actually moved.
  const drawIn = useDrawIn();
  const margin = { top: 12, right: 200, bottom: 12, left: 160 };
  const vbWidth = panel.width + margin.left + margin.right;
  const vbHeight = panel.height + margin.top + margin.bottom;

  const label = (node: PositionedNode): string => {
    switch (node.kind) {
      // Fixture project names read "<obra> · <municipio>", and six bands all
      // labelled "Rehabilitación de infraes…" tell the reader nothing. The
      // municipality is the part that differs; the full name stays in the tooltip.
      case "project": {
        const parts = node.label.split(" · ");
        return parts.length > 1 ? parts[parts.length - 1] : node.label;
      }
      case "type":
        return t(`colombia.fondo.type.${node.label}`);
      case "sector":
        return t(`colombia.fondo.sector.${node.label}`);
      case "state":
        return t(`colombia.fondo.flow.${node.label}`);
      case "fondo":
        return t("colombia.fondo.flow.fondo");
      case "other":
        return t("colombia.fondo.flow.otros");
      default:
        return node.label;
    }
  };

  return (
    <figure className="min-w-0 border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] px-4 py-3">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="kicker">{title}</span>
        <span className="font-mono text-[10px] text-[var(--ink-2)] tabular-nums">
          {formatCop(panel.total_cop, lang, "exact") /* @traced-sim — fixture fondo-ledger pesos (demo data) */}
        </span>
      </figcaption>
      <div className="mt-2 overflow-x-auto">
        <svg
          viewBox={`0 0 ${vbWidth} ${vbHeight}`}
          className="w-full min-w-[560px]"
          role="img"
          aria-label={title}
        >
          <g transform={`translate(${margin.left},${margin.top})`}>
            {panel.links.map((l, i) => {
              const on = hovered === l.source || hovered === l.target;
              const draw = drawIn(i);
              return (
                <path
                  key={`${l.source}->${l.target}-${i}`}
                  d={l.path}
                  fill="none"
                  stroke={seriesColor(l.series)}
                  strokeWidth={l.width}
                  strokeOpacity={hovered === null ? 0.3 : on ? 0.55 : 0.12}
                  {...draw}
                  className={`transition-opacity ${draw.className ?? ""}`}
                >
                  <title>{formatCop(l.value, lang) /* @traced-sim — fixture fondo-ledger pesos (demo data) */}</title>
                </path>
              );
            })}
            {panel.nodes.map((n) => {
              const isLast = n.x1 >= panel.width - 0.5;
              const text = label(n);
              return (
                <g
                  key={n.id}
                  onMouseEnter={() => setHovered(n.id)}
                  onMouseLeave={() => setHovered(null)}
                >
                  <rect
                    x={n.x0}
                    y={n.y0}
                    width={n.x1 - n.x0}
                    height={Math.max(1, n.y1 - n.y0)}
                    fill="var(--paper-2)"
                    stroke={n.series === undefined ? "var(--ink-3)" : seriesColor(n.series)}
                    strokeWidth={1}
                  />
                  <text
                    x={isLast ? n.x1 + 6 : n.x0 - 6}
                    y={(n.y0 + n.y1) / 2}
                    textAnchor={isLast ? "start" : "end"}
                    dominantBaseline="middle"
                    className="fill-[var(--ink-2)]"
                    style={{
                      fontSize: 9,
                      fontFamily: "var(--font-mono, monospace)",
                      paintOrder: "stroke",
                      stroke: "var(--paper)",
                      strokeWidth: 3,
                    }}
                  >
                    {text.length > 30 ? `${text.slice(0, 29)}…` : text}
                  </text>
                  <text
                    x={isLast ? n.x1 + 6 : n.x0 - 6}
                    y={(n.y0 + n.y1) / 2 + 10}
                    textAnchor={isLast ? "start" : "end"}
                    dominantBaseline="middle"
                    className="fill-[var(--ink-3)]"
                    style={{
                      fontSize: 8,
                      fontFamily: "var(--font-mono, monospace)",
                      paintOrder: "stroke",
                      stroke: "var(--paper)",
                      strokeWidth: 3,
                    }}
                  >
                    {formatCop(n.value, lang) /* @traced-sim — fixture fondo-ledger pesos (demo data) */}
                  </text>
                  <title>{`${text} · ${formatCop(n.value, lang)}` /* @traced-sim — fixture fondo-ledger pesos (demo data) */}</title>
                </g>
              );
            })}
          </g>
        </svg>
      </div>
    </figure>
  );
}
