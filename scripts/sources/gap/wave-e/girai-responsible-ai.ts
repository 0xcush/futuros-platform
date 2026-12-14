/**
 * Global Index on Responsible AI (GIRAI).
 *
 * 2026 (2nd edition) overall index (`girai_rai_index`): committed snapshot
 * extracted from the publisher's `GIRAI_rankings_and_scores.xlsx` in the
 * GIRAI dataset library linked from https://www.global-index.ai/ (Download
 * Data → Google Drive). xlsx is not fetched at ingest time.
 *
 * 2024 (1st edition) governance / human-rights dimensions (`girai_rai_gov`,
 * `girai_hr_index`): kept from the Observableusercontent mirrors of the 2024
 * CSVs. The 2026 edition restructures into five thematic dimensions with no
 * 1:1 publisher mapping to those 2024 concepts — do not rescale or invent.
 * Editions are not directly comparable (publisher methodological notes).
 *
 * Single edition point per series → `minPoints: 1`. Floor ≥8 geos.
 * Scores of 0.0 are published zeros and are kept.
 *
 * Provenance:
 *   https://www.global-index.ai/
 *   https://drive.google.com/drive/folders/1MPIpQpJbhAiMeyCQt2PC4lhoVaJfF5nz
 *   https://observablehq.com/@fotisz/girai-dimensional-analysis (2024 mirrors)
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  type Adapter,
  type IndicatorData,
  type IndicatorSpec,
  type SeriesPoint,
  ISO3_COUNTRIES,
  toSeries,
} from "../../lib";

const OFFICIAL = "https://www.global-index.ai/";
const DATASET_LIBRARY =
  "https://drive.google.com/drive/folders/1MPIpQpJbhAiMeyCQt2PC4lhoVaJfF5nz";
const MIRROR_NOTEBOOK =
  "https://observablehq.com/@fotisz/girai-dimensional-analysis";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SNAPSHOT_2026 = path.join(HERE, "data/girai-2026-rankings.json");

const EDITION_2024 = 2024;
const EDITION_2026 = 2026;

interface Snapshot2026 {
  scores: Record<string, number>;
  publisher_url?: string;
  dataset_file_url?: string;
  methodology_note?: string;
}

/** 2024 dimension mirrors (Observableusercontent gzip CSV). */
const FILES_2024: Array<{
  url: string;
  id: string;
  label_es: string;
  label_en: string;
  citation_prefix: string;
}> = [
  {
    url: "https://static.observableusercontent.com/files/78df5e6316ac4b655352812f8192f80feb0d0bc1ba889dcf655ec7b74ba8f45e5f4c34c25e6c2929e348839f37a55d4daee0b74b6dbba583728a58d7963c9f9b",
    id: "girai_rai_gov",
    label_es:
      "Índice GIRAI · gobernanza de IA responsable · edición 2024 (1.ª edición; no comparable con 2026)",
    label_en:
      "GIRAI Responsible AI · governance dimension · 2024 (1st edition; not comparable with 2026)",
    citation_prefix: "girai-gov",
  },
  {
    url: "https://static.observableusercontent.com/files/8ac551f8f772d58896dd31f6c5890b8512f10d53e9e5321a525bfb42366dc98b5ddc8100364e547e2b79d4be3bf0488099e4c39a766383b43d223a40e94d7af8",
    id: "girai_hr_index",
    label_es:
      "Índice GIRAI · derechos humanos / IA · edición 2024 (1.ª edición; no comparable con 2026)",
    label_en:
      "GIRAI human rights / AI index · 2024 (1st edition; not comparable with 2026)",
    citation_prefix: "girai-hr",
  },
];

const NAME_TO_ISO3: Record<string, string> = {
  Argentina: "ARG",
  Belize: "BLZ",
  "Bolivia (Plurinational State of)": "BOL",
  Bolivia: "BOL",
  Brazil: "BRA",
  Chile: "CHL",
  Colombia: "COL",
  "Costa Rica": "CRI",
  Cuba: "CUB",
  "Dominican Republic": "DOM",
  Ecuador: "ECU",
  "El Salvador": "SLV",
  Guatemala: "GTM",
  Guyana: "GUY",
  Haiti: "HTI",
  Honduras: "HND",
  Jamaica: "JAM",
  Mexico: "MEX",
  Nicaragua: "NIC",
  Panama: "PAN",
  Paraguay: "PRY",
  Peru: "PER",
  Suriname: "SUR",
  "Trinidad and Tobago": "TTO",
  Uruguay: "URY",
  Venezuela: "VEN",
  "Venezuela (Bolivarian Republic of)": "VEN",
};

function parseCsv(text: string): Record<string, string>[] {
  // RAI/Gov mirrors use classic Mac `\r` only; HR uses `\n`. Split on either.
  // Some FileAttachments quote every field (`"Netherlands","91.12",…`).
  const lines = text.replace(/^\uFEFF/, "").trim().split(/[\r\n]+/);
  if (lines.length < 2) return [];
  const unquote = (s: string) => {
    const t = s.trim();
    return t.startsWith('"') && t.endsWith('"') ? t.slice(1, -1).replace(/""/g, '"') : t;
  };
  const hdr = lines[0]!.split(",").map(unquote);
  const out: Record<string, string>[] = [];
  for (const line of lines.slice(1)) {
    if (!line.trim()) continue;
    const cols = line.split(",");
    const row: Record<string, string> = {};
    for (let i = 0; i < hdr.length; i++) row[hdr[i]!] = unquote(cols[i] ?? "");
    out.push(row);
  }
  return out;
}

async function fetchCsv(url: string): Promise<string | null> {
  try {
    const r = await fetch(url, {
      headers: { "User-Agent": "Futuros/1.0 (research; +https://futuros.xyz)" },
      signal: AbortSignal.timeout(60_000),
    });
    if (!r.ok) {
      console.warn(`  [girai] HTTP ${r.status}`);
      return null;
    }
    return await r.text();
  } catch (e) {
    console.warn(`  [girai] fetch failed: ${e}`);
    return null;
  }
}

function scoresFromRows(rows: Record<string, string>[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const row of rows) {
    const iso = NAME_TO_ISO3[String(row.Country ?? "").trim()];
    if (!iso || !(ISO3_COUNTRIES as readonly string[]).includes(iso)) continue;
    const score = Number(row.IndexScore);
    if (!Number.isFinite(score)) continue;
    out.set(iso, score);
  }
  return out;
}

function load2026Overall(): {
  scores: Map<string, number>;
  sourceUrl: string;
} | null {
  if (!existsSync(SNAPSHOT_2026)) {
    console.warn(`  [girai] missing snapshot ${SNAPSHOT_2026}`);
    return null;
  }
  const snap = JSON.parse(readFileSync(SNAPSHOT_2026, "utf8")) as Snapshot2026;
  const scores = new Map<string, number>();
  for (const [iso, value] of Object.entries(snap.scores ?? {})) {
    if (!(ISO3_COUNTRIES as readonly string[]).includes(iso as never)) continue;
    if (!Number.isFinite(value)) continue;
    scores.set(iso, value);
  }
  return {
    scores,
    sourceUrl: snap.publisher_url || OFFICIAL,
  };
}

export const adapterGiraiResponsibleAi: Adapter = {
  name: "GIRAI · Global Index on Responsible AI (2026 + 2024 dims)",
  run: async () => {
    const out: IndicatorData[] = [];

    const overall = load2026Overall();
    if (overall && overall.scores.size >= 8) {
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso, value] of overall.scores) {
        byCountry.set(iso, toSeries([{ year: EDITION_2026, value }]));
      }
      console.log(
        `  [girai] girai_rai_index: ${byCountry.size} geos · edition ${EDITION_2026} (publisher snapshot)`,
      );
      const spec: IndicatorSpec = {
        id: "girai_rai_index",
        label_es:
          "Índice GIRAI · Responsible AI · edición 2026 (2.ª edición; no comparable con 2024)",
        label_en:
          "GIRAI Responsible AI index · 2026 (2nd edition; not comparable with 2024)",
        unit: "puntaje 0-100",
        good_direction: "up",
        pillars: ["innovacion-soberania-tecnologica", "gobernanza-democratica"],
        source_key: "GIRAI",
        source_name:
          "Global Index on Responsible AI (GIRAI) 2026 · publisher rankings",
        citation_prefix: "girai-rai",
        minPoints: 1,
        source_url: () => overall.sourceUrl,
      };
      out.push({ spec, byCountry });
    } else if (overall) {
      console.warn(
        `  [girai] girai_rai_index: only ${overall.scores.size} geos — skipped`,
      );
    }

    for (const file of FILES_2024) {
      const text = await fetchCsv(file.url);
      if (!text) continue;
      const scores = scoresFromRows(parseCsv(text));
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso, value] of scores) {
        byCountry.set(iso, toSeries([{ year: EDITION_2024, value }]));
      }
      if (byCountry.size < 8) {
        console.warn(
          `  [girai] ${file.id}: only ${byCountry.size} geos — skipped`,
        );
        continue;
      }
      console.log(
        `  [girai] ${file.id}: ${byCountry.size} geos · edition ${EDITION_2024} (1st; no 2026 1:1 map)`,
      );
      const spec: IndicatorSpec = {
        id: file.id,
        label_es: file.label_es,
        label_en: file.label_en,
        unit: "puntaje 0-100",
        good_direction: "up",
        pillars: ["innovacion-soberania-tecnologica", "gobernanza-democratica"],
        source_key: "GIRAI",
        source_name:
          "Global Index on Responsible AI (GIRAI) 2024 · Observable mirror (1st edition)",
        citation_prefix: file.citation_prefix,
        minPoints: 1,
        source_url: () => file.url,
      };
      out.push({ spec, byCountry });
    }
    if (out.length === 0) {
      console.warn(
        `  [girai] no series — official ${OFFICIAL} / library ${DATASET_LIBRARY} / mirror ${MIRROR_NOTEBOOK}`,
      );
    }
    return out;
  },
};
