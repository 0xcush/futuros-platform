/**
 * PEFA 2016-framework PFM assessment scores (Zenodo CC BY compilation).
 *
 * Captura-máxima Phase A / BOOST replacement path: quality of public financial
 * management, not budget execution lines. Source workbook:
 *   https://zenodo.org/records/19349259 (PEFA_2016_Assessments_Formatted.xlsx)
 * Letter grades A–D(+/*) on PI-01…PI-31 → numeric 4…1 (+0.33 for '+'), then
 * arithmetic mean of scored main indicators (≥10 required).
 *
 * LAC with ≥2 assessments in this file (2026-09-12): COL, CRI, DOM, JAM, PRY.
 * Single-year geos kept out (honesty ≥2). Not endorsed by PEFA Secretariat —
 * cite Zenodo compilation + pefa.org methodology.
 */
import * as XLSX from "xlsx";
import {
  type Adapter,
  type IndicatorData,
  type SeriesPoint,
  fetchBuffer,
  toSeries,
} from "../../lib";

const XLSX_URL =
  "https://zenodo.org/api/records/19349259/files/PEFA_2016_Assessments_Formatted.xlsx/content";

const NAME_TO_ISO3: Record<string, string> = {
  Argentina: "ARG",
  Bolivia: "BOL",
  Colombia: "COL",
  "Costa Rica": "CRI",
  "Dominican Republic": "DOM",
  "El Salvador": "SLV",
  Guatemala: "GTM",
  Jamaica: "JAM",
  Paraguay: "PRY",
};

function gradeToScore(raw: unknown): number | null {
  if (raw == null) return null;
  const v = String(raw).trim().toUpperCase();
  if (!v || v === "NA" || v === "N/A" || v === "—") return null;
  const base = { A: 4, B: 3, C: 2, D: 1 }[v[0] as "A" | "B" | "C" | "D"];
  if (base == null) return null;
  return v.includes("+") ? base + 0.33 : base;
}

export const adapterPefaAssessments: Adapter = {
  name: "PEFA 2016 PFM assessment mean score",
  run: async () => {
    const buf = await fetchBuffer(XLSX_URL, { timeoutMs: 120_000 });
    if (!buf) {
      console.warn("  [pefa] download failed");
      return [];
    }
    const wb = XLSX.read(buf, { type: "buffer" });
    const sheet = wb.Sheets["PEFA Assessments"];
    if (!sheet) {
      console.warn("  [pefa] missing PEFA Assessments sheet");
      return [];
    }
    const rows = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, {
      header: 1,
      defval: null,
    }) as Array<Array<string | number | null>>;

    let headerIdx = -1;
    for (let i = 0; i < Math.min(10, rows.length); i++) {
      if (String(rows[i]?.[0] ?? "") === "Country") {
        headerIdx = i;
        break;
      }
    }
    if (headerIdx < 0) {
      console.warn("  [pefa] header not found");
      return [];
    }
    const header = rows[headerIdx]!.map((c) => String(c ?? ""));
    const mainCols: number[] = [];
    for (let c = 2; c < header.length; c++) {
      const h = header[c] ?? "";
      if (/^PI-\d+$/.test(h)) mainCols.push(c);
    }

    const byIso = new Map<string, Array<{ year: number; value: number }>>();
    for (let r = headerIdx + 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row?.length) continue;
      const iso = NAME_TO_ISO3[String(row[0] ?? "")];
      if (!iso) continue;
      const year = Number(row[1]);
      if (!Number.isFinite(year)) continue;
      const scores: number[] = [];
      for (const c of mainCols) {
        const s = gradeToScore(row[c]);
        if (s != null) scores.push(s);
      }
      if (scores.length < 10) continue;
      const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
      const arr = byIso.get(iso) ?? [];
      arr.push({ year, value: Math.round(avg * 100) / 100 });
      byIso.set(iso, arr);
    }

    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso, pts] of byIso) {
      // one assessment per year — if duplicates, keep last
      const dedup = new Map<number, number>();
      for (const p of pts) dedup.set(p.year, p.value);
      const series = toSeries([...dedup.entries()].map(([year, value]) => ({ year, value })));
      if (series.length >= 2) byCountry.set(iso, series);
    }

    if (byCountry.size < 3) {
      console.warn(`  [pefa] only ${byCountry.size} geos with ≥2 assessments — skip`);
      return [];
    }
    console.log(`  [pefa] ${byCountry.size} geos with ≥2 assessments`);

    const out: IndicatorData = {
      spec: {
        id: "pefa_pfm_mean_score",
        label_es: "Puntaje medio PEFA de gestión financiera pública (PI-01–31)",
        label_en: "PEFA mean PFM score (PI-01–31, A=4…D=1)",
        unit: "índice (1–4)",
        good_direction: "up",
        pillars: ["gobernanza-democratica", "justicia-estado-derecho"],
        source_key: "PEFA",
        source_name: "PEFA Secretariat assessments (Zenodo 2016-framework compilation)",
        citation_prefix: "pefa-pfm-mean",
        source_url: () =>
          "https://zenodo.org/records/19349259/files/PEFA_2016_Assessments_Formatted.xlsx",
      },
      byCountry,
    };
    return [out];
  },
};
