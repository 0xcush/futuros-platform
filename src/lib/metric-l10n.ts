/**
 * metric-l10n.ts — client-side EN/PT overlay for metric labels/units.
 *
 * Parameter-cache payloads and the /explorar dataset carry canonical ES
 * labels only. The baked metrics registry (public/data/metrics/registry.json)
 * carries label_en/label_pt and unit_en/unit_pt for every metric id
 * (549/549, baked from scripts/metrics-i18n.json). This hook loads the
 * registry once per session (only when the active language is not ES) and
 * returns a stable resolver that overlays the localized label/unit,
 * falling back to the payload's ES text when a translation is absent.
 */
import { useCallback, useEffect, useState } from "react";
import { useLang } from "../i18n/I18nProvider";
import { pickLocalized } from "./localize-geo";
import { indexMetrics, loadMetricsRegistry, type MetricRecord } from "./metrics";

let idx: Map<string, MetricRecord> | null = null;

export type MetricL10n = (
  id: string,
  esLabel: string,
  esUnit: string,
) => { label: string; unit: string };

export function useMetricL10n(): MetricL10n {
  const { lang } = useLang();
  const [map, setMap] = useState<Map<string, MetricRecord> | null>(idx);
  useEffect(() => {
    if (lang === "es" || idx) return;
    let live = true;
    loadMetricsRegistry()
      .then((reg) => {
        idx = indexMetrics(reg);
        if (live) setMap(idx);
      })
      .catch(() => {
        /* offline / fetch failure: ES fallback keeps the surface usable */
      });
    return () => {
      live = false;
    };
  }, [lang]);

  return useCallback<MetricL10n>(
    (id, esLabel, esUnit) => {
      if (lang === "es" || !map) return { label: esLabel, unit: esUnit };
      const rec = map.get(id);
      if (!rec) return { label: esLabel, unit: esUnit };
      return {
        label: pickLocalized(rec, "label", lang) || esLabel,
        unit: pickLocalized(rec, "unit", lang) || esUnit,
      };
    },
    [lang, map],
  );
}
