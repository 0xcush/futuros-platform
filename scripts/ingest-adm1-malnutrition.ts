/**
 * ingest-adm1-malnutrition.ts — attach DHS StatCompiler Region rows to
 * existing `parameter-cache-adm1/salud__*` cells.
 *
 * HONEST by construction:
 *   - Never creates an ADM1 cell. If `salud__{ISO}__{slug}.json` does not
 *     already exist, the DHS row is logged and dropped.
 *   - Never replaces the GDL health-index headline (`state_value`). Those
 *     cells measure a different metric; overwriting them would destroy a
 *     cited series. Malnutrition lands in a `malnutrition` sidecar.
 *   - `Región natural:*` aggregates are skipped (not ADM1).
 *   - One citation per country × latest survey year (not per department).
 *
 * Peru's latest *department* stunting in STATcompiler is currently 2012 —
 * later ENDES rounds are not in this API. The vintage is stated on the
 * sidecar, not filled.
 *
 * Usage: bun run scripts/ingest-adm1-malnutrition.ts [--dry-run]
 */
import { existsSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { DHS_ISO3_TO_CODE, dhsRecordUrl } from "./sources/gap/wave-f/dhs-nutrition";
import { fetchJson } from "./sources/lib";

const ROOT = resolve(import.meta.dir, "..");
const CACHE = resolve(ROOT, "public/data/parameter-cache-adm1");
const CITATIONS = resolve(ROOT, "public/data/citations.json");

const DRY = process.argv.includes("--dry-run");

export function slugifyAdm1(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** DHS Region label → existing platform slug. Only real 1:1 ADM1 slugs.
 *  Macro-regions, metro cuts, and combined departments stay unmatched. */
export const DHS_ADM1_ALIASES: Record<string, Record<string, string>> = {
  PER: { Lambayaque: "lambayeque" },
  BRA: {
    "Rio de Janeiro": "rio-de-jeneiro",
    "Rio Grande do Norte": "rio-granda-do-norte",
  },
  MEX: {
    "Mexico": "mexico",
    "Coahuila": "coahuila-de-zaragoza",
    "Queretaro": "queretaro-de-arteaga",
    "Veracruz": "veracruz-de-ignacio-de-la-llave",
    "Michoacan": "michoacan",
    "Nuevo Leon": "nuevo-leon",
    "San Luis Potosi": "san-luis-potosi",
    "Baja California Sur": "baja-california-sur",
    "Baja California": "baja-california",
    "Distrito Federal": "distrito-federal",
  },
  COL: {
    "Bogota": "bogota-capital-district",
    "Bogotá": "bogota-capital-district",
    "San Andres y Providencia": "san-andres-y-providencia",
    "San Andrés": "san-andres-y-providencia",
    "Norte de Santander": "norte-de-santander",
    "Valle del Cauca": "valle-del-cauca",
    "La Guajira": "la-guajira",
  },
  HND: { "Islas de Bahía": "islas-de-la-bahia" },
  NIC: {
    Jinotega: "jinotega-departamento",
    "Atlántico Norte (Raan)": "costa-caribe-norte",
    "Atlántico Sur (Raas)": "costa-caribe-sur",
  },
  // Official 10 administrative regions; StatCompiler labels them Region N.
  GUY: {
    "Region 1": "barima-waini",
    "Region 2": "pomeroon-supenaam",
    "Region 3": "essequibo-islands-west-demerara",
    "Region 4": "demerara-mahaica",
    "Region 5": "mahaica-berbice",
    "Region 6": "east-berbice-corentyne",
    "Region 7": "cuyuni-mazaruni",
    "Region 8": "potaro-siparuni",
    "Region 9": "upper-takutu-upper-essequibo",
    "Region 10": "upper-demerara-berbice",
  },
  // English StatCompiler labels → existing Spanish/Haiti slugs. Skip
  // Metropolitan area / Rest of West / Grande-Anse/Nippes / Camps (not 1:1).
  HTI: {
    "South-East": "sureste",
    North: "norte",
    "North-East": "noreste",
    Artibonite: "artibonito",
    Centre: "centro",
    South: "sur",
    "North-West": "noroeste",
    "..Grande-Anse": "grandanse",
    "..Nippes": "departement-des-nippes",
  },
};

function isNaturalRegion(label: string): boolean {
  return /^regi[oó]n natural\s*:/i.test(label.trim());
}

interface DhsRow {
  DHS_CountryCode?: string;
  SurveyYear?: number | string;
  Value?: number | string;
  CharacteristicCategory?: string;
  CharacteristicLabel?: string;
  IndicatorId?: string;
}

interface DhsPage { Data?: DhsRow[]; TotalPages?: number }

async function fetchPages(url: string): Promise<DhsRow[]> {
  const first = await fetchJson<DhsPage>(url + "&perpage=5000&page=1", { timeoutMs: 60_000 });
  const rows = [...(first?.Data ?? [])];
  const pages = Number(first?.TotalPages ?? 1);
  for (let p = 2; p <= pages && p <= 20; p++) {
    const next = await fetchJson<DhsPage>(`${url}&perpage=5000&page=${p}`, { timeoutMs: 60_000 });
    rows.push(...(next?.Data ?? []));
  }
  return rows;
}

function resolveSlug(iso: string, label: string, existing: Set<string>): string | null {
  if (isNaturalRegion(label)) return null;
  const alias = DHS_ADM1_ALIASES[iso]?.[label];
  if (alias && existing.has(alias)) return alias;
  const slug = slugifyAdm1(label);
  if (existing.has(slug)) return slug;
  return null;
}

function existingSlugs(iso: string): Set<string> {
  const prefix = `salud__${iso}__`;
  const out = new Set<string>();
  for (const f of readdirSync(CACHE)) {
    if (f.startsWith(prefix) && f.endsWith(".json")) {
      out.add(f.slice(prefix.length, -5));
    }
  }
  return out;
}

const INDICATOR_FIELD: Record<string, "stunting_pct" | "wasting_pct" | "overweight_pct"> = {
  CN_NUTS_C_HA2: "stunting_pct",
  CN_NUTS_C_WH2: "wasting_pct",
  CN_NUTS_C_WHP: "overweight_pct",
};

async function main() {
  const now = new Date().toISOString();
  let updated = 0;
  let unmatched = 0;
  let skippedNatural = 0;
  const citations: Array<{
    id: string; source: string; title: string; url: string; retrieved_at: string; year: number;
  }> = [];

  for (const [iso, code] of Object.entries(DHS_ISO3_TO_CODE)) {
    const slugs = existingSlugs(iso);
    if (!slugs.size) {
      console.warn(`  [dhs-adm1] ${iso}: no existing salud cells — skip`);
      continue;
    }
    const url =
      `https://api.dhsprogram.com/rest/dhs/data?countryIds=${code}` +
      `&indicatorIds=CN_NUTS_C_HA2,CN_NUTS_C_WH2,CN_NUTS_C_WHP&breakdown=subnational`;
    const rows = await fetchPages(url);

    // slug → year → field → value. Keep the newest survey year per slug.
    const bySlug = new Map<string, { year: number; stunting_pct?: number; wasting_pct?: number; overweight_pct?: number }>();
    for (const r of rows) {
      if (String(r.CharacteristicCategory ?? "") !== "Region") continue;
      const label = String(r.CharacteristicLabel ?? "").trim();
      if (!label) continue;
      if (isNaturalRegion(label)) { skippedNatural++; continue; }
      const slug = resolveSlug(iso, label, slugs);
      if (!slug) { unmatched++; continue; }
      const year = Number(r.SurveyYear);
      const value = Number(r.Value);
      const field = INDICATOR_FIELD[String(r.IndicatorId ?? "")];
      if (!field || !Number.isFinite(year) || !Number.isFinite(value)) continue;
      const prev = bySlug.get(slug);
      if (!prev || year > prev.year) {
        bySlug.set(slug, { year, [field]: value });
      } else if (year === prev.year) {
        prev[field] = value;
      }
    }

    const years = [...new Set([...bySlug.values()].map((v) => v.year))].sort((a, b) => b - a);
    const latestYear = years[0];
    if (!latestYear) {
      console.warn(`  [dhs-adm1] ${iso}: no matching Region rows`);
      continue;
    }
    const citeId = `dhs-stunting-${iso.toLowerCase()}-adm1-${latestYear}`;
    const sourceUrl = dhsRecordUrl("CN_NUTS_C_HA2", code, "subnational");
    citations.push({
      id: citeId,
      source: "DHS Program · STATCompiler",
      title: `Desnutrición crónica en menores de 5 años · departamentos/estados, ${iso}, ${latestYear}`,
      url: sourceUrl,
      retrieved_at: now,
      year: latestYear,
    });

    for (const [slug, rec] of bySlug) {
      if (rec.stunting_pct == null) continue;
      const file = resolve(CACHE, `salud__${iso}__${slug}.json`);
      if (!existsSync(file)) continue;
      const cell = JSON.parse(readFileSync(file, "utf8"));
      cell.malnutrition = {
        stunting_pct: rec.stunting_pct,
        wasting_pct: rec.wasting_pct ?? null,
        overweight_pct: rec.overweight_pct ?? null,
        vintage_year: rec.year,
        citation_id: citeId,
        source_url: sourceUrl,
        coverage: "primary",
        source: "DHS Program · STATCompiler",
        notes_es:
          `Prevalencia de desnutrición crónica (talla para la edad < −2 DE) en menores de 5 años, ` +
          `ronda DHS ${rec.year}. No sustituye el índice de salud GDL de esta celda — es la ` +
          `serie de encuesta, no un relleno anual. Fuente: STATcompiler, desglose Region.`,
      };
      if (!DRY) writeFileSync(file, JSON.stringify(cell, null, 2) + "\n");
      updated++;
    }
    console.log(`  [dhs-adm1] ${iso}: ${bySlug.size} matched units, latest survey ${latestYear}`);
  }

  if (!DRY && citations.length) {
    let all: Array<Record<string, unknown>> = [];
    try { all = JSON.parse(readFileSync(CITATIONS, "utf8")); } catch { all = []; }
    const byId = new Map(all.map((c) => [String(c.id), c]));
    for (const c of citations) byId.set(c.id, c);
    writeFileSync(CITATIONS, JSON.stringify([...byId.values()], null, 2) + "\n");
  }

  console.log(
    `[dhs-adm1] ${DRY ? "dry-run " : ""}updated ${updated} existing salud cells; ` +
    `${unmatched} unmatched labels; ${skippedNatural} natural-region aggregates skipped; ` +
    `${citations.length} country-year citations.`,
  );
}

if (import.meta.main) {
  main().catch((e) => {
    console.error("[dhs-adm1] fatal:", e);
    process.exit(1);
  });
}
