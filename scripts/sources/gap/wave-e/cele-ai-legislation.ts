/**
 * CELE · Observatorio Legislativo — AI bills & laws CSV (LAC).
 *
 * Stable deep-links discovered via Firecrawl search (2026-09-12), then
 * graduated to direct curl:
 *   https://celeup.org/data/ai_clean.csv
 * Counts instruments (Tipo proyecto/ley) by (País × Año). Drops the current
 * calendar year as partial; requires ≥2 complete years. Complements Uniandes
 * (process-start instruments) with CELE's expression/AI legislative monitor.
 */
import {
  type Adapter,
  type IndicatorData,
  type SeriesPoint,
  ISO3_COUNTRIES,
  toSeries,
} from "../../lib";

const CSV_URL = "https://celeup.org/data/ai_clean.csv";

const NAME_TO_ISO3: Record<string, string> = {
  Argentina: "ARG",
  Bolivia: "BOL",
  Brasil: "BRA",
  Brazil: "BRA",
  Chile: "CHL",
  Colombia: "COL",
  "Costa Rica": "CRI",
  Cuba: "CUB",
  Ecuador: "ECU",
  "El Salvador": "SLV",
  Guatemala: "GTM",
  Honduras: "HND",
  México: "MEX",
  Mexico: "MEX",
  Nicaragua: "NIC",
  Panamá: "PAN",
  Panama: "PAN",
  Paraguay: "PRY",
  Perú: "PER",
  Peru: "PER",
  "República Dominicana": "DOM",
  Uruguay: "URY",
  Venezuela: "VEN",
};

function parseCsv(text: string): Record<string, string>[] {
  const lines = text.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const hdr = splitCsvLine(lines[0]!);
  const out: Record<string, string>[] = [];
  for (const line of lines.slice(1)) {
    const cols = splitCsvLine(line);
    if (cols.length < hdr.length) continue;
    const row: Record<string, string> = {};
    for (let i = 0; i < hdr.length; i++) row[hdr[i]!] = cols[i] ?? "";
    out.push(row);
  }
  return out;
}

/** Minimal CSV splitter that respects double quotes. */
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (inQ) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') {
        inQ = false;
      } else {
        cur += c;
      }
    } else if (c === '"') {
      inQ = true;
    } else if (c === ",") {
      out.push(cur);
      cur = "";
    } else {
      cur += c;
    }
  }
  out.push(cur);
  return out;
}

export const adapterCeleAiLegislation: Adapter = {
  name: "CELE · AI legislative instruments (LAC)",
  run: async () => {
    let text: string;
    try {
      const r = await fetch(CSV_URL, {
        headers: { "User-Agent": "Futuros/1.0 (research; +https://futuros.xyz)" },
        signal: AbortSignal.timeout(60_000),
      });
      if (!r.ok) {
        console.warn(`  [cele-ai] HTTP ${r.status}`);
        return [];
      }
      text = await r.text();
    } catch (e) {
      console.warn(`  [cele-ai] fetch failed: ${e}`);
      return [];
    }

    const rows = parseCsv(text);
    if (!rows.length) {
      console.warn("  [cele-ai] empty CSV");
      return [];
    }

    const nowY = new Date().getFullYear();
    const counts = new Map<string, Map<number, number>>();
    for (const row of rows) {
      const iso = NAME_TO_ISO3[String(row["País"] ?? "").trim()];
      if (!iso || !(ISO3_COUNTRIES as readonly string[]).includes(iso)) continue;
      const year = parseInt(String(row["Año"] ?? ""), 10);
      if (!Number.isFinite(year) || year < 2000 || year >= nowY) continue;
      let m = counts.get(iso);
      if (!m) {
        m = new Map();
        counts.set(iso, m);
      }
      m.set(year, (m.get(year) ?? 0) + 1);
    }

    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso, m] of counts) {
      const series = toSeries(
        [...m.entries()].map(([year, value]) => ({ year, value })),
      );
      if (series.length >= 2) byCountry.set(iso, series);
    }
    if (byCountry.size === 0) {
      console.warn("  [cele-ai] no country with ≥2 complete years");
      return [];
    }
    console.log(
      `  [cele-ai] ${byCountry.size} geos · AI bills/laws per year (CSV)`,
    );
    const out: IndicatorData = {
      spec: {
        id: "cele_ai_instruments",
        label_es: "Instrumentos legislativos de IA (CELE, inicio/año)",
        label_en: "AI legislative instruments (CELE, by year)",
        unit: "instrumentos",
        good_direction: "neutral",
        pillars: ["innovacion-soberania-tecnologica", "gobernanza-democratica"],
        source_key: "CELE",
        source_name: "CELE · Observatorio Legislativo (ai_clean.csv)",
        citation_prefix: "cele-ai",
        source_url: () => CSV_URL,
      },
      byCountry,
    };
    return [out];
  },
};
