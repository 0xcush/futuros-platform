/**
 * Local parsers for official HTML tables and CPI PDFs.
 * Pure functions — feed fixture HTML/text in unit tests.
 */
import { spawnSync } from "node:child_process";
import type { OfficialParseResult, OfficialPoint, OfficialSource } from "./types";

function stripTags(s: string): string {
  return s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function parseNum(s: string): number | null {
  const t = s.replace(/\s/g, "").replace(",", ".");
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** IHSI #table_ipc → December Global YoY prints (annual). */
export function parseHtiIpcDec(html: string, citation_url: string): OfficialParseResult {
  const m = html.match(/id="table_ipc"[\s\S]*?<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
  if (!m) {
    return { source_id: "hti_ipc_dec", points: [], citation_url, evidence: "table_ipc tbody not found" };
  }
  const decRows: Array<OfficialPoint & { components: string }> = [];
  for (const tr of m[1]!.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const tds = [...tr[1]!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((x) => stripTags(x[1]!));
    if (tds.length < 3) continue;
    const year = Number(tds[0]);
    const month = tds[1]!;
    const global = parseNum(tds[2]!);
    if (!Number.isFinite(year) || global == null) continue;
    if (!/d[eé]c/i.test(month)) continue;
    decRows.push({ year, value: global, month, components: tds.slice(2).join("|") });
  }
  // The homepage table is newest-first and the Déc. 23 row is a copy of
  // Déc. 22 (48.3 / 40.9 / 60.2 on every component). Keep the older year
  // when two Decembers share a component vector, so the copied later year
  // does not overwrite the comptes nationaux print already in the series.
  const byComponents = new Map<string, OfficialPoint>();
  for (const row of decRows) {
    const prev = byComponents.get(row.components);
    if (prev && prev.year <= row.year) continue;
    byComponents.set(row.components, { year: row.year, value: row.value, month: row.month });
  }
  const points = [...byComponents.values()];
  points.sort((a, b) => a.year - b.year);
  return {
    source_id: "hti_ipc_dec",
    points,
    citation_url,
    evidence: `Décembre Global rows: ${points.map((p) => `${p.year}=${p.value}`).join(", ")}`,
  };
}

/** SIB Belize CPI PDF text → national annual inflation for that release year. */
export function parseBlzCpiAnnual(text: string, citation_url: string): OfficialParseResult {
  // "The national annual inflation rate for the year 2025 was 1.1 percent."
  const m = text.match(
    /national annual inflation rate for the year\s+(\d{4})\s+was\s+([0-9]+(?:\.[0-9]+)?)\s+percent/i,
  );
  if (!m) {
    return {
      source_id: "blz_cpi_annual",
      points: [],
      citation_url,
      evidence: "annual inflation sentence not found",
    };
  }
  const year = Number(m[1]);
  const value = Number(m[2]);
  return {
    source_id: "blz_cpi_annual",
    points: [{ year, value }],
    citation_url,
    evidence: `Annual Inflation Rate ${year}=${value}%`,
  };
}

/**
 * BoS Guyana Handsontable / WP table — GDP at purchaser prices row.
 * Cells use data-original-value="N%" aligned to a header row of years.
 */
export function parseGuyGdpGrowth(html: string, citation_url: string): OfficialParseResult {
  const rowMatch = html.match(
    /data-original-value="GDP at purchaser prices"[\s\S]*?<\/tr>/i,
  );
  const points: OfficialPoint[] = [];
  if (rowMatch) {
    const vals = [...rowMatch[0].matchAll(/data-original-value="(-?\d+(?:\.\d+)?)%"/g)].map((x) =>
      Number(x[1]),
    );
    let years: number[] = [];
    for (const tr of html.matchAll(/<tr[^>]*>[\s\S]*?<\/tr>/gi)) {
      if (!/data-original-value="2007"/.test(tr[0]) && !/>\s*2007\s*</.test(tr[0])) continue;
      years = [...tr[0].matchAll(/data-original-value="(20\d{2})"/g)].map((x) => Number(x[1]));
      if (years.length < 2) {
        years = [...tr[0].matchAll(/>\s*(20\d{2})\s*</g)].map((x) => Number(x[1]));
      }
      if (years.length >= 2) break;
    }
    const n = Math.min(years.length, vals.length);
    for (let i = 0; i < n; i++) {
      if (Number.isFinite(years[i]) && Number.isFinite(vals[i])) {
        points.push({ year: years[i]!, value: vals[i]! });
      }
    }
  }

  return {
    source_id: "guy_gdp_growth",
    points,
    citation_url,
    evidence:
      points.length > 0
        ? `GDP row points: ${points.slice(-5).map((p) => `${p.year}=${p.value}`).join(", ")}`
        : "GDP at purchaser prices row / year header not found",
  };
}

/**
 * BoS Dec CPI page — prefer ALL ITEMS Dec/Dec YoY column (last numeric on row),
 * else prose "increased by X percent" near December YEAR.
 */
export function parseGuyCpiDecYoy(html: string, citation_url: string): OfficialParseResult {
  const points: OfficialPoint[] = [];
  const plain = stripTags(html);

  // Header pattern: … 2018 2019 … 2025 … DEC'25/DEC'24  then ALL ITEMS indexes + MoM + YoY
  const allItems = plain.match(
    /ALL ITEMS\s+((?:\d+(?:\.\d+)?\s+)+)(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/i,
  );
  const yearFromUrl = citation_url.match(/december-(20\d{2})/i)?.[1];
  if (allItems && yearFromUrl) {
    const yoy = Number(allItems[3]);
    if (Number.isFinite(yoy)) points.push({ year: Number(yearFromUrl), value: yoy });
  }

  if (points.length === 0) {
    const prose = plain.match(
      /December\s+(20\d{2})[\s\S]{0,400}?(?:increased|decreased|rose|fell|stood|was|recorded)[^\d]{0,40}(\d+(?:\.\d+)?)\s*percent/i,
    );
    if (prose) {
      const year = Number(prose[1]);
      const value = Number(prose[2]);
      if (Number.isFinite(year) && Number.isFinite(value)) points.push({ year, value });
    }
  }

  return {
    source_id: "guy_cpi_dec_yoy",
    points,
    citation_url,
    evidence: points.length
      ? `Dec YoY ${points.map((p) => `${p.year}=${p.value}`).join(", ")}`
      : "Dec YoY % not found in ALL ITEMS / prose",
  };
}

export function pdftotext(filePath: string): string {
  const r = spawnSync("pdftotext", ["-layout", filePath, "-"], {
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
  });
  if (r.status !== 0) {
    throw new Error(`pdftotext failed: ${r.stderr || r.stdout || "unknown"}`);
  }
  return r.stdout || "";
}

export function runParser(
  source: OfficialSource,
  payload: { html?: string; text?: string },
): OfficialParseResult {
  const cite = source.citation_url ?? source.url;
  switch (source.parser) {
    case "hti_ipc_dec":
      return parseHtiIpcDec(payload.html ?? "", cite);
    case "blz_cpi_annual":
      return parseBlzCpiAnnual(payload.text ?? "", cite);
    case "guy_gdp_growth":
      return parseGuyGdpGrowth(payload.html ?? "", cite);
    case "guy_cpi_dec_yoy":
      return parseGuyCpiDecYoy(payload.html ?? "", cite);
    case "passthrough_probe":
      return {
        source_id: source.id,
        points: [],
        citation_url: cite,
        evidence: `probe_only (${source.kind}) bytes=${(payload.html ?? payload.text ?? "").length}`,
      };
    default:
      return {
        source_id: source.id,
        points: [],
        citation_url: cite,
        evidence: `unknown parser ${source.parser}`,
      };
  }
}
