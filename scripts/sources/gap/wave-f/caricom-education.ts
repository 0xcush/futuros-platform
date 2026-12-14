/**
 * CARICOM Regional Statistics — primary/secondary school enrolment + GPI.
 *
 * Direct Excel URLs (proven 2026-09-12 without Firecrawl):
 *   https://statistics.caricom.org/wp-content/uploads/2026/08/PRIMARY-SCHOOL-ENROLLMENT.xlsx
 *   https://statistics.caricom.org/wp-content/uploads/2026/08/SECONDARY-SCHOOL-ENROLLMENT.xlsx
 *   https://statistics.caricom.org/wp-content/uploads/2026/08/Gender-Parity-Indices-Primary-Education.xlsx
 *
 * School-year labels (2017-18) → calendar year = end year (2018).
 */
import {
  type Adapter,
  type IndicatorData,
  type SeriesPoint,
  toSeries,
} from "../../lib";
import { downloadTemp, xlsxSheet } from "../../xlsx";

const PRIMARY_URL =
  "https://statistics.caricom.org/wp-content/uploads/2026/08/PRIMARY-SCHOOL-ENROLLMENT.xlsx";
const SECONDARY_URL =
  "https://statistics.caricom.org/wp-content/uploads/2026/08/SECONDARY-SCHOOL-ENROLLMENT.xlsx";
const GPI_PRIMARY_URL =
  "https://statistics.caricom.org/wp-content/uploads/2026/08/Gender-Parity-Indices-Primary-Education.xlsx";

/** Member-state label (trimmed) → ISO3 for Futuros coverage. */
const NAME_TO_ISO3: Record<string, string> = {
  belize: "BLZ",
  guyana: "GUY",
  jamaica: "JAM",
  suriname: "SUR",
  "trinidad and tobago": "TTO",
  haiti: "HTI",
  "the bahamas": "BHS", // dormant roster — kept for activation
  barbados: "BRB", // dormant roster — kept for activation
};

function normName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().replace(/^\.+/, "").toLowerCase();
}

function schoolYearToCalendar(label: string): number | null {
  const m = String(label).match(/^(20\d{2})\s*[-–]\s*(\d{2})$/);
  if (!m) return null;
  const start = Number(m[1]);
  const end2 = Number(m[2]);
  const end = Math.floor(start / 100) * 100 + end2;
  // 2017-18 → 2018
  return end > start ? end : start + 1;
}

function parseNumeric(cell: string): number | null {
  const t = cell.trim();
  if (!t || t === "…" || t === "..." || t === "–" || t === "-") return null;
  const n = Number(t.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

function parseEnrolmentSheet(
  grid: string[][],
  nameToIso: Record<string, string>,
): Map<string, SeriesPoint[]> {
  const out = new Map<string, SeriesPoint[]>();
  // Find header row with Member States + school years
  let headerIdx = -1;
  let years: Array<number | null> = [];
  for (let i = 0; i < grid.length; i++) {
    const row = grid[i] ?? [];
    if (/member\s*states/i.test(row[0] ?? "")) {
      headerIdx = i;
      years = row.slice(1).map((c) => schoolYearToCalendar(c ?? ""));
      break;
    }
  }
  if (headerIdx < 0) return out;

  for (let r = headerIdx + 1; r < grid.length; r++) {
    const row = grid[r] ?? [];
    const iso = nameToIso[normName(row[0] ?? "")];
    if (!iso) continue;
    const pts: SeriesPoint[] = [];
    for (let c = 1; c < row.length; c++) {
      const y = years[c - 1];
      const v = parseNumeric(row[c] ?? "");
      if (y == null || v == null) continue;
      pts.push({ year: y, value: v });
    }
    if (pts.length >= 2) out.set(iso, toSeries(pts));
  }
  return out;
}

async function loadSheet(url: string, sheetName: string): Promise<string[][]> {
  const path = await downloadTemp(url, "xlsx");
  if (!path) return [];
  return xlsxSheet(path, sheetName);
}

export const adapterCaricomEducation: Adapter = {
  name: "CARICOM education enrolment + GPI",
  run: async () => {
    const [primary, secondary, gpi] = await Promise.all([
      loadSheet(PRIMARY_URL, "BOTH SEXES"),
      loadSheet(SECONDARY_URL, "BOTH SEXES"),
      loadSheet(GPI_PRIMARY_URL, "Primary"),
    ]);

    const primaryBy = parseEnrolmentSheet(primary, NAME_TO_ISO3);
    const secondaryBy = parseEnrolmentSheet(secondary, NAME_TO_ISO3);
    const gpiBy = parseEnrolmentSheet(gpi, NAME_TO_ISO3);

    const out: IndicatorData[] = [];

    if (primaryBy.size > 0) {
      out.push({
        spec: {
          id: "caricom_primary_enrolment",
          label_es: "Matrícula primaria (ambos sexos) · CARICOM",
          label_en: "Primary school enrolment (both sexes) · CARICOM",
          unit: "estudiantes",
          good_direction: "neutral",
          pillars: ["educacion"],
          source_key: "CARICOM_STATS",
          source_name: "CARICOM · Regional Statistics Programme",
          citation_prefix: "caricom-primary-enrol",
          source_url: () => PRIMARY_URL,
        },
        byCountry: primaryBy,
      });
    }

    if (secondaryBy.size > 0) {
      out.push({
        spec: {
          id: "caricom_secondary_enrolment",
          label_es: "Matrícula secundaria (ambos sexos) · CARICOM",
          label_en: "Secondary school enrolment (both sexes) · CARICOM",
          unit: "estudiantes",
          good_direction: "neutral",
          pillars: ["educacion"],
          source_key: "CARICOM_STATS",
          source_name: "CARICOM · Regional Statistics Programme",
          citation_prefix: "caricom-secondary-enrol",
          source_url: () => SECONDARY_URL,
        },
        byCountry: secondaryBy,
      });
    }

    if (gpiBy.size > 0) {
      out.push({
        spec: {
          id: "caricom_gpi_primary",
          label_es: "Índice de paridad de género · primaria · CARICOM",
          label_en: "Gender parity index · primary · CARICOM",
          unit: "índice (1=paridad)",
          good_direction: "neutral",
          pillars: ["educacion", "cohesion-social-inclusion"],
          source_key: "CARICOM_STATS",
          source_name: "CARICOM · Regional Statistics Programme",
          citation_prefix: "caricom-gpi-primary",
          source_url: () => GPI_PRIMARY_URL,
        },
        byCountry: gpiBy,
      });
    }

    console.log(
      `  [caricom-education] primary=${primaryBy.size} secondary=${secondaryBy.size} gpi=${gpiBy.size} indicator(s)=${out.length}`,
    );
    return out;
  },
};
