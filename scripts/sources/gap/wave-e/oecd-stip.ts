/**
 * OECD STIP Compass — count of STI policy initiatives by start year.
 *
 * Keyless pipe-CSV (`stip.oecd.org/assets/downloads/STIP_Survey.csv`, ~37 MB).
 * Only seven Futuros geos appear in the 2025 survey (ARG BRA CHL COL CRI MEX
 * PER); the Caribbean and the rest of Central America are absent from OECD's
 * STIP panel — omitted honestly. Floor of 6 geos matches the BIS CBPOL posture
 * for thin-but-real LAC panels.
 *
 * Series = count of initiatives whose StartDateYear equals the observation
 * year (flow of new STI policy initiatives). SurveyYear is a single 2025
 * vintage and cannot form a ≥2-point series on its own.
 *
 * Parsing: the workbook has occasional embedded `|` inside free-text fields, so
 * we shell to Python's csv module (field_size_limit raised) rather than a naive
 * split — same honesty contract, no fabricated cells.
 */
import { spawnSync } from "node:child_process";
import {
  type Adapter,
  type IndicatorData,
  type SeriesPoint,
  fetchBuffer,
  toSeries,
} from "../../lib";
import { writeFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const STIP_URL = "https://stip.oecd.org/assets/downloads/STIP_Survey.csv";

const ISO3 = [
  "ARG", "BLZ", "BOL", "BRA", "CHL", "COL", "CRI", "CUB", "DOM", "ECU", "GTM",
  "GUY", "HND", "HTI", "JAM", "MEX", "NIC", "PAN", "PER", "PRY", "SLV", "SUR",
  "TTO", "URY", "VEN",
];

const PY = `
import csv, json, sys
csv.field_size_limit(sys.maxsize)
want = set(${JSON.stringify(ISO3)})
counts = {}
with open(sys.argv[1], newline="", encoding="utf-8-sig", errors="replace") as f:
    for row in csv.DictReader(f, delimiter="|"):
        iso = (row.get("CountryCode") or "").strip().upper()
        if iso not in want:
            continue
        y = (row.get("StartDateYear") or "").strip()
        if not y.isdigit():
            continue
        yi = int(y)
        if yi < 1990 or yi > 2026:
            continue
        counts.setdefault(iso, {})
        counts[iso][y] = counts[iso].get(y, 0) + 1
print(json.dumps(counts))
`;

function countByStartYear(file: string): Record<string, Record<string, number>> {
  const script = path.join(tmpdir(), `futuros-stip-count.py`);
  writeFileSync(script, PY);
  try {
    const r = spawnSync("python3", [script, file], {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    });
    if (r.status !== 0) {
      console.warn(`  [stip] python parse failed: ${(r.stderr || "").slice(0, 200)}`);
      return {};
    }
    return JSON.parse(r.stdout || "{}") as Record<string, Record<string, number>>;
  } finally {
    try { unlinkSync(script); } catch { /* ignore */ }
  }
}

export const adapterOecdStip: Adapter = {
  name: "oecd-stip",
  run: async () => {
    const buf = await fetchBuffer(STIP_URL, { timeoutMs: 180_000 });
    if (!buf) {
      console.warn("  [stip] download failed");
      return [];
    }
    const file = path.join(tmpdir(), `futuros-stip-${Date.now()}.csv`);
    writeFileSync(file, Buffer.from(buf));
    let counts: Record<string, Record<string, number>> = {};
    try {
      counts = countByStartYear(file);
    } finally {
      try { unlinkSync(file); } catch { /* ignore */ }
    }

    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso, years] of Object.entries(counts)) {
      const pts = Object.entries(years).map(([y, v]) => ({
        year: parseInt(y, 10),
        value: v as number,
      }));
      const s = toSeries(pts);
      if (s.length >= 2) byCountry.set(iso, s);
    }

    if (byCountry.size < 6) {
      console.warn(`  [stip] only ${byCountry.size} countries — skipped`);
      return [];
    }

    console.log(`  [stip] initiatives by start year: ${byCountry.size} LAC geos`);
    const out: IndicatorData[] = [
      {
        spec: {
          id: "oecd_stip_initiatives_started",
          label_es: "Iniciativas de política STI iniciadas (OCDE STIP)",
          label_en: "STI policy initiatives started (OECD STIP)",
          unit: "iniciativas/año",
          good_direction: "up",
          pillars: ["innovacion-soberania-tecnologica"],
          source_key: "OECD_STIP",
          source_name: "OCDE · STIP Compass",
          citation_prefix: "oecd-stip-started",
          source_url: (iso3) =>
            `https://stip.oecd.org/stip/interactive-dashboards/countries/${iso3}`,
        },
        byCountry,
      },
    ];
    return out;
  },
};
