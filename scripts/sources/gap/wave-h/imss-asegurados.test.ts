import { describe, expect, test } from "bun:test";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import {
  aggregateImssText,
  buildImssCells,
  buildImssCitations,
  imssAsgFileUrl,
  imssAsgResourceUrl,
  monthEnd,
  zeroTotals,
  INEGI_ENTIDAD_TO_ADM1,
  IMSS_INDICATORS,
  IMSS_ASG_URL_ROOT,
  IMSS_CITATION_PREFIX,
  type ImssSnapshot,
  type ImssMonthAggregate,
  type ImssTotals,
} from "./imss-asegurados";
import { SOURCES, PREFIXES } from "./imss-asegurados.meta";
import { inferSourceKey, lookupSourceMeta, sourceFor } from "../../../../src/lib/source-registry";
import { ADM1_BY_ISO3 } from "../../../../src/data/adm1-units";
import { slugifyState } from "../../../../src/lib/state-adm1";

const FIX = resolve(import.meta.dir, "fixtures/imss-asg-2026-08-sample.csv");
const PARAM_SLUGS = new Set([
  "salud", "educacion", "trabajo-economia", "seguridad", "justicia-estado-derecho",
  "medio-ambiente-clima", "infraestructura", "innovacion-soberania-tecnologica",
  "cohesion-social-inclusion", "gobernanza-democratica",
]);

describe("imss-asegurados · URLs", () => {
  test("month-end dates are leap-aware", () => {
    expect(monthEnd("2026-08")).toBe("2026-08-31");
    expect(monthEnd("2024-02")).toBe("2024-02-29");
    expect(monthEnd("2025-02")).toBe("2025-02-28");
    expect(monthEnd("2025-11")).toBe("2025-11-30");
    expect(() => monthEnd("2025-13")).toThrow();
  });
  test("file + record URLs are plain HTTP and more specific than url_root", () => {
    expect(imssAsgFileUrl("2026-08")).toBe("http://datos.imss.gob.mx/sites/default/files/asg-2026-08-31.csv");
    expect(imssAsgResourceUrl("2025-12")).toBe("http://datos.imss.gob.mx/dataset/asg2025/resource/asg-2025-12-31");
    expect(imssAsgResourceUrl("2025-12")).not.toBe(IMSS_ASG_URL_ROOT);
  });
});

describe("imss-asegurados · INEGI → ADM1", () => {
  test("all 32 entidades resolve to a canonical MEX unit by slug", () => {
    const units = ADM1_BY_ISO3.MEX!;
    const bySlug = new Map(units.map((u) => [slugifyState(u.name), u]));
    expect(Object.keys(INEGI_ENTIDAD_TO_ADM1).length).toBe(32);
    for (const [cve, e] of Object.entries(INEGI_ENTIDAD_TO_ADM1)) {
      const u = bySlug.get(e.slug);
      expect(u, `cve ${cve} ${e.slug}`).toBeDefined();
      expect(u!.code).toBe(e.code);
      expect(slugifyState(e.name)).toBe(e.slug);
    }
    expect(new Set(Object.values(INEGI_ENTIDAD_TO_ADM1).map((e) => e.slug)).size).toBe(32);
  });
});

describe("imss-asegurados · aggregation", () => {
  const text = readFileSync(FIX, "latin1");
  const agg = aggregateImssText(text, "2026-08");

  test("sums by cve_entidad, national = all rows incl. unmapped", () => {
    expect(agg.rows).toBe(6);
    expect(Object.keys(agg.states)).toEqual(["1", "9", "14"]);
    expect(agg.states["9"]!.ta).toBe(1100);
    expect(agg.states["9"]!.asegurados).toBe(1200);
    expect(agg.states["1"]!.asegurados).toBe(488);
    expect(agg.states["14"]!.teu + agg.states["14"]!.tec).toBe(50);
    expect(agg.unmapped_rows).toBe(1);
    expect(agg.unmapped.asegurados).toBe(7);
    expect(agg.national.asegurados).toBe(368 + 120 + 900 + 300 + 500 + 7);
    expect(agg.national.ta).toBe(120 + 800 + 300 + 450);
    expect(agg.national.masa_sal_ta).toBe(59000.5 + 720000 + 180000 + 157500);
  });

  test("reads columns by header name (pre-2026 layout without ptpd/rango_uma)", () => {
    const old =
      "cve_delegacion|cve_subdelegacion|cve_entidad|cve_municipio|sector_economico_1|sector_economico_2|sector_economico_4|tamaño_patron|sexo|rango_edad|rango_salarial|asegurados|no_trabajadores|ta|teu|tec|tpu|tpc|ta_sal|teu_sal|tec_sal|tpu_sal|tpc_sal|masa_sal_ta|masa_sal_teu|masa_sal_tec|masa_sal_tpu|masa_sal_tpc\r\n" +
      "1|1|19|A01|8|84|8411|S7|1|E6|W10|50|0|50|5|0|45|0|50|5|0|45|0|25000|2000|0|23000|0\r\n";
    const a = aggregateImssText(old, "2015-12");
    expect(a.states["19"]!.ta).toBe(50);
    expect(a.states["19"]!.masa_sal_ta).toBe(25000);
  });

  test("missing required column throws (never silently zero)", () => {
    expect(() => aggregateImssText("cve_entidad|asegurados\r\n1|5\r\n", "2026-08")).toThrow(/missing column/);
  });
});

/* ── snapshot → cells ── */
function tot(p: Partial<ImssTotals>): ImssTotals {
  return { ...zeroTotals(), ...p };
}
function month(period: string, states: Record<string, ImssTotals>): ImssMonthAggregate {
  const national = zeroTotals();
  for (const t of Object.values(states)) for (const k of Object.keys(national) as Array<keyof ImssTotals>) national[k] += t[k];
  return {
    period, file: `asg-${monthEnd(period)}.csv`, file_url: imssAsgFileUrl(period), resource_url: imssAsgResourceUrl(period),
    content_length: 1, last_modified: null, rows: 1, unmapped_rows: 0, unmapped: zeroTotals(), national, states,
  };
}
const snap: ImssSnapshot = {
  source_key: "IMSS", source_name: "x", license: "LIBRE USO MX", dataset_url_root: IMSS_ASG_URL_ROOT,
  retrieved_at: "2026-09-30", method_note: "",
  months: [
    month("2024-12", {
      "9": tot({ ta: 1000, asegurados: 1400, teu: 100, tec: 0, ta_sal: 1000, masa_sal_ta: 600000 }),
      "14": tot({ ta: 500, asegurados: 700, teu: 50, tec: 25, ta_sal: 500, masa_sal_ta: 250000 }),
      "7": tot({ ta: 100, asegurados: 150, ta_sal: 100, masa_sal_ta: 40000 }),
    }),
    month("2025-12", {
      "9": tot({ ta: 1100, asegurados: 1500, teu: 110, tec: 0, ta_sal: 1100, masa_sal_ta: 700000 }),
      "14": tot({ ta: 520, asegurados: 720, teu: 52, tec: 26, ta_sal: 520, masa_sal_ta: 270000 }),
      // Chiapas absent in Dec 2025: only one annual point → no cell, never filled
    }),
    month("2026-08", {
      "9": tot({ ta: 1150, asegurados: 1550, teu: 100, ta_sal: 1150, masa_sal_ta: 760000 }),
      "14": tot({ ta: 530, asegurados: 730, teu: 50, tec: 20, ta_sal: 530, masa_sal_ta: 290000 }),
    }),
  ],
};

describe("imss-asegurados · cells", () => {
  const cells = buildImssCells(snap, "2026-09-30T00:00:00.000Z");

  test("one cell per indicator × state with ≥2 December points; gaps dropped", () => {
    expect(cells.length).toBe(IMSS_INDICATORS.length * 2);
    expect(cells.some((c) => c.file.includes("__chiapas__"))).toBe(false);
    for (const c of cells) {
      expect(c.file).toMatch(/^[a-z-]+__MEX__[a-z0-9-]+__imss_[a-z_]+\.json$/);
      expect(PARAM_SLUGS.has(String(c.cell.parameter))).toBe(true);
    }
  });

  test("values are the exact aggregate arithmetic", () => {
    const ta = cells.find((c) => c.file === "trabajo-economia__MEX__ciudad-de-mexico__imss_trabajadores_asegurados.json")!.cell;
    expect(ta.state_series).toEqual([{ year: 2024, value: 1000 }, { year: 2025, value: 1100 }]);
    expect(ta.national_series).toEqual([{ year: 2024, value: 1600 }, { year: 2025, value: 1620 }]);
    expect(ta.latest_period).toBe("2026-08");
    expect(ta.latest_value).toBe(1150);
    expect(ta.vintage_year).toBe(2025);
    expect(ta.source_url).toBe("http://datos.imss.gob.mx/dataset/asg2026/resource/asg-2026-08-31");
    expect(String(ta.citation_id).startsWith(IMSS_CITATION_PREFIX)).toBe(true);

    const w = cells.find((c) => c.file === "trabajo-economia__MEX__jalisco__imss_salario_diario_promedio.json")!.cell;
    expect(w.state_series).toEqual([{ year: 2024, value: 500 }, { year: 2025, value: 519.23 }]);

    const ev = cells.find((c) => c.file === "trabajo-economia__MEX__jalisco__imss_empleo_eventual_share.json")!.cell;
    expect(ev.state_series).toEqual([{ year: 2024, value: 15 }, { year: 2025, value: 15 }]);
    expect(ev.good_direction).toBe("down");
  });

  test("no em-dashes in emitted strings", () => {
    const s = JSON.stringify(cells) + JSON.stringify(buildImssCitations(snap));
    expect(s.includes("—")).toBe(false);
  });

  test("fewer than 2 December snapshots → nothing (no single-point series)", () => {
    expect(buildImssCells({ ...snap, months: snap.months.slice(1) }, "x")).toEqual([]);
  });
});

describe("imss-asegurados · registry module", () => {
  test("IMSS source meta is well-formed", () => {
    const m = SOURCES.IMSS!;
    expect(m.url_root).toBe(IMSS_ASG_URL_ROOT);
    expect(m.url_root.length).toBeGreaterThan(10);
    expect(m.methodology.length).toBeGreaterThan(80);
    expect(m.methodology_en.length).toBeGreaterThan(80);
    expect(m.methodology_pt.length).toBeGreaterThan(80);
    expect(m.license).toBe("open");
  });
  test("every emitted citation id is covered by a lowercase prefix rule", () => {
    const cites = buildImssCitations(snap);
    expect(cites.length).toBe(IMSS_INDICATORS.length);
    for (const c of cites) {
      const id = String(c.id);
      expect(PREFIXES.some(([p, k]) => id.startsWith(p) && k === "IMSS")).toBe(true);
      expect(c.url).not.toBe(IMSS_ASG_URL_ROOT);
    }
    for (const [p] of PREFIXES) expect(p).toBe(p.toLowerCase());
    // must not claim the legacy junk id
    expect(PREFIXES.some(([p]) => "imss-mex-2024".startsWith(p))).toBe(false);
  });
});

describe("imss-asegurados · committed snapshot (if present)", () => {
  const p = resolve(import.meta.dir, "data/imss-asg.json");
  test.skipIf(!existsSync(p))("snapshot is complete: 32 states per month, national ≥ sum of states", () => {
    const s = JSON.parse(readFileSync(p, "utf8")) as ImssSnapshot;
    expect(s.months.length).toBeGreaterThanOrEqual(2);
    for (const m of s.months) {
      expect(Object.keys(m.states).length).toBe(32);
      const sum = Object.values(m.states).reduce((a, t) => a + t.ta, 0);
      expect(m.national.ta).toBeGreaterThanOrEqual(sum);
      expect(m.content_length).toBeGreaterThan(100_000_000);
    }
  });
});

describe("imss-asegurados · live registry wiring (wave H merged)", () => {
    test("source-registry resolves imss-asg- to IMSS without claiming imss-mex-", () => {
    expect(inferSourceKey("imss-asg-ta-mex-2026-08")).toBe("IMSS");
    expect(lookupSourceMeta("IMSS" as never)?.url_root).toBe(IMSS_ASG_URL_ROOT);
    expect(inferSourceKey("imss-mex-2024")).not.toBe("IMSS");
  });

  test("a baked citation id resolves to IMSS metadata at runtime", () => {
    for (const id of ["imss-asg-ta-mex-2026-08", "imss-asg-sbc-mex-2026-08", "imss-asg-aseg-mex-2025-12", "imss-asg-eventual-mex-2010-12"]) {
      expect(inferSourceKey(id)).toBe("IMSS" as ReturnType<typeof inferSourceKey>);
      expect(sourceFor(id).agency).toContain("Instituto Mexicano del Seguro Social");
    }
  });

  test("legacy imss-mex-* ids are not claimed by the wave-H prefix", () => {
    expect(inferSourceKey("imss-mex-2024")).not.toBe("IMSS");
  });
});
