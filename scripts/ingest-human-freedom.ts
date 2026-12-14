/**
 * Human Freedom Index (HFI) 2025 — Cato Institute + Fraser Institute.
 * Latest panel year available in the 2025 report = 2023.
 *
 * Source xlsx (Cato serves it directly; Fraser copy is Cloudflare-blocked):
 *   https://www.cato.org/sites/cato.org/files/human-freedom-index-files/2025-human-freedom-index.xlsx
 * Download once to /tmp/hfi.xlsx:
 *   curl -A "Mozilla/5.0" -L -o /tmp/hfi.xlsx "<url above>"
 *
 * Extracts for the 24 in-scope LAC economies (no Cuba — absent from HFI):
 *   HUMAN FREEDOM (composite)        col 4
 *   PERSONAL FREEDOM                 col 72
 *   ECONOMIC FREEDOM                 col 148
 *   C Sound Money                    col 108
 *   B Legal System & Property Rights col 99 (Without Gender Adjustment)
 *
 * Scale: 0–10 (higher = more free). License: cite-only.
 */
import * as XLSX from "xlsx";
import { readFileSync, writeFileSync } from "fs";
import { resolve } from "path";

const XLSX_PATH = "/tmp/hfi.xlsx";
const YEAR = 2023;
const REPORT_YEAR = 2025;

// 24 in-scope ISO3 (25-country scope minus CUB, which HFI does not cover).
const SCOPE: Record<string, string> = {
  ARG: "Argentina", BLZ: "Belize", BOL: "Bolivia", BRA: "Brazil",
  CHL: "Chile", COL: "Colombia", CRI: "Costa Rica", DOM: "Dominican Republic",
  ECU: "Ecuador", GTM: "Guatemala", GUY: "Guyana", HND: "Honduras",
  HTI: "Haiti", JAM: "Jamaica", MEX: "Mexico", NIC: "Nicaragua",
  PAN: "Panama", PER: "Peru", PRY: "Paraguay", SLV: "El Salvador",
  SUR: "Suriname", TTO: "Trinidad and Tobago", URY: "Uruguay", VEN: "Venezuela",
};

const COL = {
  year: 0,
  iso3: 1,
  humanFreedom: 4,
  personalFreedom: 72,
  economicFreedom: 148,
  soundMoney: 108,
  legalSystemProperty: 99,
};

const num = (v: any): number | null => {
  if (v === null || v === undefined || v === "" || v === "-") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
};

function main() {
  // XLSX.read(buffer) not readFile(path): the SheetJS ESM build does not
  // auto-bind node fs. Read the workbook bytes with node fs first.
  const wb = XLSX.read(readFileSync(XLSX_PATH));
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1 }) as any[][];

  // Verify header labels match expected columns (guard against a re-vintaged file).
  const h = rows[0].map((x: any) => (x == null ? "" : String(x)));
  const checks: [number, string][] = [
    [COL.humanFreedom, "HUMAN FREEDOM"],
    [COL.personalFreedom, "PERSONAL FREEDOM"],
    [COL.economicFreedom, "ECONOMIC FREEDOM"],
    [COL.soundMoney, "Sound Money"],
    [COL.legalSystemProperty, "Legal System & Property Rights -- Without Gender Adjustment"],
  ];
  for (const [i, label] of checks) {
    if (!h[i] || !h[i].toLowerCase().includes(label.toLowerCase())) {
      throw new Error(`Header mismatch at col ${i}: expected "${label}", got "${h[i]}"`);
    }
  }

  const countries: Record<string, any> = {};
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row) continue;
    if (Number(row[COL.year]) !== YEAR) continue;
    const iso = row[COL.iso3];
    if (typeof iso !== "string" || !SCOPE[iso]) continue;
    countries[iso] = {
      iso3: iso,
      name: SCOPE[iso],
      year: YEAR,
      human_freedom: num(row[COL.humanFreedom]),
      personal_freedom: num(row[COL.personalFreedom]),
      economic_freedom: num(row[COL.economicFreedom]),
      sound_money: num(row[COL.soundMoney]),
      legal_system_property_rights: num(row[COL.legalSystemProperty]),
      citation: "hfi-" + iso,
    };
  }

  const found = Object.keys(countries);
  const missing = Object.keys(SCOPE).filter((k) => !countries[k]);

  const out = {
    source: `Human Freedom Index ${REPORT_YEAR} (Cato Institute & Fraser Institute)`,
    data_vintage_year: YEAR,
    report_year: REPORT_YEAR,
    scale: "0-10 (higher = more free)",
    metrics: {
      human_freedom: "Human Freedom (composite of personal + economic freedom)",
      personal_freedom: "Personal Freedom sub-index",
      economic_freedom: "Economic Freedom Summary Index",
      sound_money: "C — Sound Money (monetary axis)",
      legal_system_property_rights: "B — Legal System & Property Rights (without gender adjustment)",
    },
    scope_note: "Cuba (CUB) is not covered by HFI; 24 of 25 in-scope LAC economies included.",
    coverage: `${found.length}/24 in-scope (of 25-country scope; Cuba absent from source)`,
    missing_iso3: missing,
    countries,
  };

  const outPath = resolve("public/data/democracy/human-freedom.json");
  writeFileSync(outPath, JSON.stringify(out, null, 2));

  // Citations: one per country (no per-country deep-link exists → shared Cato PDF url).
  const retrieved = new Date().toISOString().slice(0, 10);
  const citations = found.map((iso) => ({
    id: "hfi-" + iso,
    source: "HFI",
    title: `Human Freedom Index ${REPORT_YEAR} (Cato Institute & Fraser Institute) — ${YEAR} data`,
    url: "https://www.cato.org/sites/cato.org/files/2025-12/2025-human-freedom-index.pdf",
    retrieved_at: retrieved,
    year: YEAR,
  }));
  const citPath = resolve("public/data/democracy/human-freedom.citations.json");
  writeFileSync(citPath, JSON.stringify(citations, null, 2));

  console.log(`Wrote ${found.length}/24 countries. Missing: ${missing.join(", ") || "none"}`);
  console.log("Sample:", JSON.stringify(
    ["URY", "CHL", "CRI", "VEN", "NIC"].map((k) => countries[k] && {
      iso: k, hf: countries[k].human_freedom, pf: countries[k].personal_freedom,
      ef: countries[k].economic_freedom, sm: countries[k].sound_money,
    }), null, 0));
}

main();
