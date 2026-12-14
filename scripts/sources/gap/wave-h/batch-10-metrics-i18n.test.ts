/**
 * Read-only check: batch-10 country_series metrics carry EN/PT labels in the
 * committed overlay and metrics registry (check-api's 90% localized-label floor).
 * Must not write tracked files — prebuild runs `bun test` in every worktree.
 */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "../../../..");
const OVERLAY = path.join(ROOT, "scripts/metrics-i18n.json");
const REGISTRY = path.join(ROOT, "public/data/metrics/registry.json");

const ENTRIES: Record<string, { label_en: string; label_pt: string; unit_en: string; unit_pt: string }> = {
  pisa_math_mean: {
    label_en: "PISA · mean mathematics score (age 15)",
    label_pt: "PISA · pontuação média em matemática (15 anos)",
    unit_en: "score",
    unit_pt: "pontuação",
  },
  pisa_reading_mean: {
    label_en: "PISA · mean reading score (age 15)",
    label_pt: "PISA · pontuação média em leitura (15 anos)",
    unit_en: "score",
    unit_pt: "pontuação",
  },
  pisa_science_mean: {
    label_en: "PISA · mean science score (age 15)",
    label_pt: "PISA · pontuação média em ciências (15 anos)",
    unit_en: "score",
    unit_pt: "pontuação",
  },
  psmsl_rlr_msl_anomaly: {
    label_en: "Relative mean sea level anomaly vs 2015-2024 mean (reference tide gauge)",
    label_pt: "Anomalia do nível médio do mar relativo vs média 2015-2024 (marégrafo de referência)",
    unit_en: "mm",
    unit_pt: "mm",
  },
  fred_mirror_fx_depreciation_pct: {
    label_en: "Annual currency depreciation against the USD (period-average rate, IMF IFS)",
    label_pt: "Depreciação anual da moeda frente ao USD (taxa média do período, FMI IFS)",
    unit_en: "%",
    unit_pt: "%",
  },
  fred_mirror_reserves_ex_gold_usd: {
    label_en: "Total international reserves excluding gold (USD millions, IMF IFS)",
    label_pt: "Reservas internacionais totais excluindo ouro (milhões de USD, FMI IFS)",
    unit_en: "USD millions",
    unit_pt: "milhões de USD",
  },
  wipo_patent_apps_origin_total: {
    label_en: "Patent applications by applicant origin (total, direct + PCT national phase)",
    label_pt: "Pedidos de patente por origem do requerente (total, diretos + fase nacional PCT)",
    unit_en: "applications",
    unit_pt: "pedidos",
  },
  wipo_patent_apps_resident: {
    label_en: "Resident patent applications (at the national office)",
    label_pt: "Pedidos de patente de residentes (no escritório nacional)",
    unit_en: "applications",
    unit_pt: "pedidos",
  },
  wipo_patent_apps_abroad: {
    label_en: "Patent applications filed abroad by residents",
    label_pt: "Pedidos de patente de residentes depositados no exterior",
    unit_en: "applications",
    unit_pt: "pedidos",
  },
  wipo_patent_resident_per_million: {
    label_en: "Resident patent applications per million population",
    label_pt: "Pedidos de patente de residentes por milhão de habitantes",
    unit_en: "per million",
    unit_pt: "por milhão",
  },
  wipo_trademark_apps_origin_total: {
    label_en: "Trademark applications by applicant origin (total, direct + Madrid system)",
    label_pt: "Pedidos de marca por origem do requerente (total, diretos + sistema de Madri)",
    unit_en: "applications",
    unit_pt: "pedidos",
  },
  wipo_trademark_resident_class_per_million: {
    label_en: "Resident trademark class count per million population",
    label_pt: "Classes de marca de residentes por milhão de habitantes",
    unit_en: "per million",
    unit_pt: "por milhão",
  },
};

test("batch 10 metrics have EN/PT overlay entries and registry labels", () => {
  const overlay = JSON.parse(readFileSync(OVERLAY, "utf8")) as Record<
    string,
    { label_en?: string; label_pt?: string; unit_en?: string; unit_pt?: string }
  >;
  const reg = JSON.parse(readFileSync(REGISTRY, "utf8")) as {
    metrics: Array<{
      id: string;
      label_en?: string;
      label_pt?: string;
      unit_en?: string;
      unit_pt?: string;
    }>;
  };

  for (const [id, entry] of Object.entries(ENTRIES)) {
    const ov = overlay[id];
    expect(ov, `overlay missing ${id}`).toBeDefined();
    expect(ov.label_en).toBe(entry.label_en);
    expect(ov.label_pt).toBe(entry.label_pt);
    expect(ov.unit_en).toBe(entry.unit_en);
    expect(ov.unit_pt).toBe(entry.unit_pt);

    const m = reg.metrics.find((x) => x.id === id);
    expect(m, `registry missing ${id}`).toBeDefined();
    expect(m!.label_en).toBe(entry.label_en);
    expect(m!.label_pt).toBe(entry.label_pt);
    expect(m!.unit_en).toBe(entry.unit_en);
    expect(m!.unit_pt).toBe(entry.unit_pt);
  }
});
