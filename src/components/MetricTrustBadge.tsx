import { useCallback, useEffect, useState } from "react";
import { useT } from "@/i18n/I18nProvider";
import {
  indexMetrics,
  loadMetricsRegistry,
  metricTrust,
  trustGradeKey,
  type MetricRecord,
  type MetricTrust,
} from "@/lib/metrics";

/**
 * MetricTrustBadge: the A-D data-quality badge born on /diccionario, extracted
 * so the /mercados screener headers and the /explorar metric picker carry the
 * same affordance: same thresholds (lib/metrics.metricTrust), same fills, same
 * routes-diccionario i18n strings. If the registry fetch fails (offline) the
 * lookup stays empty and every host surface renders exactly as before, badge-free.
 */

export interface MetricTrustInfo extends MetricTrust {
  coverage: number;
  vintage: number | null;
}

let idx: Map<string, MetricRecord> | null = null;

/** id → trust-info resolver over the baked metrics registry (loaded once per
 *  session, shared cache with lib/metrics). Returns null while loading, on
 *  fetch failure, or for ids the registry does not know; callers render
 *  nothing in all three cases. */
export function useMetricTrust(): (id: string) => MetricTrustInfo | null {
  const [map, setMap] = useState<Map<string, MetricRecord> | null>(idx);
  useEffect(() => {
    if (idx) return;
    let live = true;
    loadMetricsRegistry()
      .then((reg) => {
        idx = indexMetrics(reg);
        if (live) setMap(idx);
      })
      .catch(() => {
        /* offline / fetch failure: surfaces stay badge-free */
      });
    return () => {
      live = false;
    };
  }, []);

  return useCallback(
    (id: string) => {
      const rec = map?.get(id);
      if (!rec) return null;
      return {
        ...metricTrust(rec, new Date().getFullYear()),
        coverage: rec.coverage ?? 0,
        vintage: rec.vintage_latest ?? null,
      };
    },
    [map],
  );
}

/** Localized tooltip, same shape as /diccionario: grade name · coverage x/25 · vintage. */
export function useTrustTitle(): (info: MetricTrustInfo) => string {
  const t = useT();
  return useCallback(
    (info: MetricTrustInfo) =>
      `${t(trustGradeKey(info.grade))} · ${t("routes-diccionario.coverage")} ${info.coverage}/25${info.vintage ? ` · ${info.vintage}` : ""}`,
    [t],
  );
}

export function MetricTrustBadge({ trust, title, size = "md", className }: {
  trust: MetricTrust;
  title?: string;
  /** "md" = the /diccionario table cell; "sm" = column headers / picker pills. */
  size?: "sm" | "md";
  className?: string;
}) {
  const sm = size === "sm";
  return (
    <span title={title} className={className} style={{
      display: "inline-flex", alignItems: "center", justifyContent: "center",
      minWidth: sm ? "1rem" : "1.2rem", height: sm ? "0.95rem" : "1.15rem",
      padding: sm ? "0 0.25rem" : "0 0.35rem", borderRadius: "2px",
      fontSize: sm ? "9px" : "11px", fontWeight: 600,
      background: `color-mix(in srgb, ${trust.fill} 16%, transparent)`,
      color: trust.fill,
      border: `1px solid color-mix(in srgb, ${trust.fill} 42%, transparent)`,
    }}>{trust.grade}</span>
  );
}
