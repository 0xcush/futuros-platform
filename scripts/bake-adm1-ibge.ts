#!/usr/bin/env bun
/**
 * bake-adm1-ibge.ts — replace SYNTHETIC Brazilian ADM1 cells with REAL IBGE
 * state-level data, source by source. The first real-subnational slice that
 * retires the synthetic-ADM1 liability (DATA_AUDIT: 4,048 cells were modeled
 * perturbations of the national anchor).
 *
 * trabajo-economia · BRA · 27 states:
 *   PIB per capita (R$) = PIB a precios corrientes (SIDRA 5938, var 37, Mil R$)
 *                         ÷ población residente (SIDRA 4714, var 93, Censo 2022)
 *   Both series are IBGE primary; the per-capita is a transparent quotient of
 *   two real series — not a synthetic perturbation. Native BRL, so no FX
 *   assumption enters the value. The drawer compares each state to the national
 *   IBGE value within the cell, so the unit is internally consistent.
 *
 * VINTAGE (updated 2026-07-23: 2021 → 2023). PIB dos Municípios now runs to
 * 2023 at N3. The DENOMINATOR needs care: IBGE published no population estimate
 * for 2022 or 2023 (the 2022 Census replaced them — SIDRA 6579 jumps 2021 →
 * 2024), so the previous 6579 path could not move past 2021. IBGE itself uses
 * the 2022 Census count as the denominator for both the 2022 and the 2023
 * per-capita. Verified against IBGE's own published municipal base
 * (ftp.ibge.gov.br/Pib_Municipios/2022_2023/base, column "PIB per capita"):
 * summing municipal PIB and the population implied by IBGE's own per-capita
 * gives 203,080,757 for 2023 — the Census 2022 count (203,080,756) — and
 * PIB(5938, 2023) ÷ population(4714, 2022) reproduces IBGE's published
 * per-capita for ALL 27 units to the cent (and the old 2021 pairing likewise
 * reproduces R$42,247.52 national, which is what this file previously shipped).
 *
 * Effect per cell: coverage synthetic→official, confidence low→high, real
 * citation (registered in citations.json), real source_url, honest notes_es.
 * The StateDetailDrawer's "estimación modelada" badge stops firing for these.
 *
 * Idempotent: re-runs overwrite the same cells and upsert the same citations
 * by id. Honesty: a state IBGE doesn't return is left untouched (still synthetic),
 * never imputed.
 *
 * Usage: bun run bake:adm1:ibge   (network: IBGE SIDRA, ~4 calls)
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ADM1_DIR = path.join(ROOT, "public", "data", "parameter-cache-adm1");
const CITATIONS = path.join(ROOT, "public", "data", "citations.json");

const SIDRA = "https://servicodados.ibge.gov.br/api/v3/agregados";
const YEAR = 2023;                           // latest PIB dos Municípios vintage at N3
const PIB_TABLE = 5938, PIB_VAR = 37;        // PIB a preços correntes (Mil R$)
// Population denominator: Censo Demográfico 2022 — the count IBGE itself uses
// for the 2022 and 2023 per-capita (no 2022/2023 population estimate exists).
const POP_TABLE = 4714, POP_VAR = 93, POP_YEAR = 2022;

function slugifyState(s: string): string {
  return s.toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

async function fetchSidra(table: number, variable: number, loc: string, year = YEAR): Promise<Map<string, number>> {
  const url = `${SIDRA}/${table}/periodos/${year}/variaveis/${variable}?localidades=${loc}`;
  const r = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`IBGE ${table}/${variable} ${loc} → HTTP ${r.status}`);
  const j: any = await r.json();
  const series = j?.[0]?.resultados?.[0]?.series ?? [];
  const out = new Map<string, number>();
  for (const s of series) {
    const name = String(s?.localidade?.nome ?? "");
    const raw = Object.values(s?.serie ?? {})[0];
    const v = Number(raw);
    if (name && Number.isFinite(v)) out.set(name, v);
  }
  return out;
}

// IBGE deep-link: the SIDRA table view pre-filtered to the variable + year.
const sourceUrl = () =>
  `https://sidra.ibge.gov.br/tabela/${PIB_TABLE}#/n3/all/v/${PIB_VAR}/p/${YEAR}`;

/**
 * Assert the pinned YEAR is still IBGE's newest published vintage.
 *
 * `YEAR` is a constant, so nothing in this script notices when IBGE releases the
 * next Contas Regionais round: it would keep re-baking the same numbers under a
 * fresh `generated_at` forever. That is exactly what happened — 2021 stayed on
 * every Brazilian state page for two annual releases. So compare against the
 * table's own metadata and stop the bake if it has moved.
 *
 * Deliberately fails on a NEWER year too, not just a missing one: a silent
 * lag is the defect, and bumping YEAR also requires re-checking the population
 * denominator (IBGE's estimates series has a 2022-2023 census gap).
 */
async function assertNewestVintage(): Promise<void> {
  const r = await fetch(`${SIDRA}/${PIB_TABLE}/metadados`, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`IBGE ${PIB_TABLE}/metadados → HTTP ${r.status}`);
  const meta: any = await r.json();
  const published = Number(meta?.periodicidade?.fim);
  if (!Number.isFinite(published)) throw new Error(`IBGE ${PIB_TABLE}: no periodicidade.fim in metadata`);
  if (published > YEAR) {
    throw new Error(
      `IBGE ${PIB_TABLE} now publishes ${published} but this bake is pinned to ${YEAR}. ` +
      `Raise YEAR, then re-check POP_TABLE/POP_YEAR: IBGE publishes no population ` +
      `estimate for 2022-2023, so the denominator is not simply "the same year".`,
    );
  }
  if (published < YEAR) {
    throw new Error(`IBGE ${PIB_TABLE} publishes only through ${published}; YEAR=${YEAR} does not exist.`);
  }
}

async function main() {
  await assertNewestVintage();

  // National anchor (N1) — same computation, so state deltas are like-for-like.
  const [pibBR, popBR] = await Promise.all([
    fetchSidra(PIB_TABLE, PIB_VAR, "N1[all]"),
    fetchSidra(POP_TABLE, POP_VAR, "N1[all]", POP_YEAR),
  ]);
  const natPib = [...pibBR.values()][0];
  const natPop = [...popBR.values()][0];
  if (!Number.isFinite(natPib) || !Number.isFinite(natPop)) throw new Error("no national PIB/pop — aborting");
  const nationalPerCapita = (natPib * 1000) / natPop;

  // States (N3).
  const [pibUF, popUF] = await Promise.all([
    fetchSidra(PIB_TABLE, PIB_VAR, "N3[all]"),
    fetchSidra(POP_TABLE, POP_VAR, "N3[all]", POP_YEAR),
  ]);

  const citations: any[] = JSON.parse(await fs.readFile(CITATIONS, "utf8"));
  const citeById = new Map<string, any>(citations.map((c) => [c.id, c]));
  const retrievedAt = new Date().toISOString();

  let updated = 0, created = 0, skipped = 0;
  const touchedStates: string[] = [];

  for (const [stateName, pib] of pibUF) {
    const pop = popUF.get(stateName);
    if (!Number.isFinite(pop as number) || !pop) { skipped++; continue; }
    const perCapita = (pib * 1000) / pop;
    const slug = slugifyState(stateName);
    const file = path.join(ADM1_DIR, `trabajo-economia__BRA__${slug}.json`);

    // Read the existing cell to preserve its identity fields. If the correctly
    // spelled file is absent, the synthetic bake misspelled this state's slug
    // (e.g. "rio-de-jeneiro") so the drawer — which requests slugify(name) —
    // has been 404ing it. Create the correct-slug cell so the real value is
    // actually reachable; the misspelled orphan is left untouched (dead).
    let cell: any;
    try {
      cell = JSON.parse(await fs.readFile(file, "utf8"));
    } catch {
      cell = {
        parameter: "trabajo-economia",
        geography_iso: "BRA",
        state_id: `state:ibge-${slug}`,
        state_name: stateName,
        state_slug: slug,
      };
      created++;
      console.warn(`  [ibge] created correct-slug cell for ${stateName} (${slug}) — synthetic file was misspelled`);
    }

    const deltaPct = ((perCapita - nationalPerCapita) / nationalPerCapita) * 100;
    const citationId = `ibge-pib-pc-bra-${slug}-${YEAR}`;

    cell.national_value = Number(nationalPerCapita.toFixed(2));
    cell.national_unit = "R$/hab.";
    cell.state_value = Number(perCapita.toFixed(2));
    cell.state_value_display = `${perCapita.toLocaleString("es", { maximumFractionDigits: 0 })} R$/hab.`;
    cell.delta_vs_country_pct = Number(deltaPct.toFixed(1));
    cell.good_direction = "up";
    cell.coverage = "official";
    cell.confidence = "high";
    cell.generated_at = retrievedAt;
    cell.citation_id = citationId;
    cell.notes_es =
      `PIB per cápita real (IBGE, ${YEAR}): PIB a precios corrientes ${YEAR} (SIDRA ${PIB_TABLE}) ÷ población residente ` +
      `del Censo ${POP_YEAR} (SIDRA ${POP_TABLE}), ambas series primarias de IBGE. IBGE no publicó estimaciones de ` +
      `población para ${POP_YEAR}-${YEAR} (el Censo las sustituyó) y usa ese mismo denominador censal en su propio ` +
      `PIB per cápita municipal ${YEAR}. Valor nativo en reales; sin supuesto cambiario. Dato subnacional oficial.`;

    await fs.writeFile(file, JSON.stringify(cell, null, 2) + "\n");

    citeById.set(citationId, {
      id: citationId,
      source: "IBGE · PIB dos Municípios / Contas Regionais",
      title: `PIB per cápita · ${stateName} (Brasil), ${YEAR}`,
      url: sourceUrl(),
      retrieved_at: retrievedAt,
      year: YEAR,
    });
    touchedStates.push(stateName);
  }
  updated = touchedStates.length - created;

  // National per-capita citation (used as the anchor reference).
  const natCite = `ibge-pib-pc-bra-nacional-${YEAR}`;
  citeById.set(natCite, {
    id: natCite,
    source: "IBGE · PIB dos Municípios / Contas Regionais",
    title: `PIB per cápita · Brasil, ${YEAR}`,
    url: sourceUrl(),
    retrieved_at: retrievedAt,
    year: YEAR,
  });

  await fs.writeFile(CITATIONS, JSON.stringify([...citeById.values()], null, 2) + "\n");

  console.log(
    `[bake:adm1:ibge] trabajo-economia/BRA: ${touchedStates.length} states → real IBGE PIB per cápita ` +
    `(${updated} updated, ${created} created from misspelled synthetic; national R$ ` +
    `${nationalPerCapita.toFixed(0)}/hab., ${YEAR}); ${skipped} skipped (no pop); ` +
    `+${touchedStates.length + 1} citations. Coverage synthetic→official.`,
  );
}

main().catch((e) => {
  console.error("[bake:adm1:ibge] failed:", (e as Error).message);
  process.exit(1);
});
