import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { useT } from "@/i18n/I18nProvider";
import type { AidShipment, CollectionPoint } from "@/types/colombia";
import { useNum } from "./ui";
import { HUB_POINT_ID, roundTons } from "./lib/logistics";

/**
 * Every collection point, national and diaspora.
 *
 * The campaign's points across Colombia, in Miami and in New Jersey, and the
 * Cali airport hub they all feed, are facts from the address. The addresses,
 * operators and per-point tonnage are demo data — which is why the tonnage is
 * shown as movement, not as a fundraising claim.
 */
export function CollectionPointsPanel({
  points,
  shipments,
}: {
  points: CollectionPoint[];
  shipments: AidShipment[];
}) {
  const t = useT();
  const num = useNum();

  const movement = useMemo(() => {
    const map = new Map<string, { tons: number; units: number; count: number }>();
    for (const s of shipments) {
      const row = map.get(s.origin_point) ?? { tons: 0, units: 0, count: 0 };
      row.tons += s.tons ?? 0;
      row.units += s.units ?? 0;
      row.count += 1;
      map.set(s.origin_point, row);
    }
    return map;
  }, [shipments]);

  const groups = useMemo(() => {
    const byCountry = new Map<string, CollectionPoint[]>();
    for (const p of points) {
      const list = byCountry.get(p.country) ?? [];
      list.push(p);
      byCountry.set(p.country, list);
    }
    for (const list of byCountry.values()) list.sort((a, b) => a.city.localeCompare(b.city) || a.name.localeCompare(b.name));
    return [...byCountry.entries()].sort(([a], [b]) => (a === "Colombia" ? -1 : b === "Colombia" ? 1 : a.localeCompare(b)));
  }, [points]);

  return (
    <div>
      {groups.map(([country, list]) => (
        <div key={country} className="mt-4 first:mt-0">
          <div className="flex items-baseline gap-2">
            <span className="kicker text-[var(--ink-2)]">{country}</span>
            <span className="font-mono text-[9px] text-[var(--ink-3)] tabular-nums">
              {t("colombia.logistica.points.count", { count: num(list.length) })}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 mt-2">
            {list.map((p) => {
              const flow = movement.get(p.name);
              const diaspora = p.country !== "Colombia";
              const isHub = p.point_id === HUB_POINT_ID;
              return (
                <div
                  key={p.point_id}
                  className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3 hover:border-[var(--accent)]/60 hover:bg-[var(--paper-2)] transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[13px] text-[var(--ink)] leading-snug">{p.name}</div>
                      <div className="kicker text-[var(--ink-3)] mt-0.5 truncate">{p.city}</div>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      {diaspora && (
                        <span className="px-2 py-0.5 text-[9px] font-mono uppercase tracking-[0.14em] rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)]">
                          {t("colombia.logistica.points.diaspora")}
                        </span>
                      )}
                      {isHub && (
                        <span className="px-2 py-0.5 text-[9px] font-mono uppercase tracking-[0.14em] rounded-[2px] border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)]">
                          {t("colombia.logistica.points.hub")}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="border-t border-[var(--hairline-2)] pt-2 mt-2 flex items-center justify-between gap-2">
                    <span className="font-mono text-[9px] text-[var(--ink-3)] truncate" title={p.operator}>
                      {p.operator}
                    </span>
                    <span
                      className={`font-mono text-[9px] shrink-0 ${p.active ? "text-[var(--good)]" : "text-[var(--ink-3)]"}`}
                    >
                      {p.active ? t("colombia.logistica.points.active") : t("colombia.logistica.points.inactive")}
                    </span>
                  </div>
                  <div className="font-mono text-[9px] text-[var(--ink-3)] tabular-nums mt-1">
                    {flow
                      ? t("colombia.logistica.points.moved", {
                          tons: num(roundTons(flow.tons), 1),
                          units: num(flow.units),
                          count: num(flow.count),
                        })
                      : t("colombia.logistica.points.no_movement")}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}

      <div className="mt-4 border border-[var(--hairline)] rounded-[2px] bg-[var(--bg-soft)] px-4 py-3">
        <div className="kicker text-[var(--ink-3)]">{t("colombia.logistica.points.intake_kicker")}</div>
        <p className="text-xs text-[var(--ink-2)] mt-1.5 leading-relaxed max-w-[78ch]">
          {t("colombia.logistica.points.intake_body")}
        </p>
        {/* Sibling surface registered outside the typed route tree — the cast keeps this file
            typechecking. */}
        <Link
          to={"/colombia/fondo-milagro" as never}
          className="inline-block mt-2 px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)] hover:border-[var(--accent-2)] transition-colors"
        >
          {t("colombia.logistica.points.intake_cta")} ↗
        </Link>
      </div>
    </div>
  );
}
