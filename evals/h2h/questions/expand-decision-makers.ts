/** Build additional D3/D4 decision-maker items from traced observation API data.
 *  Skips citation_ids already used in the locked seed instrument. */
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ExpectedValue, JobTask, Lang, QuestionSet, RegulatorType } from "../types.js";

const OBS_DIR = "public/api/v1/observations";
const SEED_PATH = "evals/h2h/questions/seed.json";
const OUT_PATH = "evals/h2h/questions/expand-decision-makers.json";

const PT_COUNTRIES = new Set(["BRA", "PRT", "URY", "PRY"]);
const EN_COUNTRIES = new Set(["JAM", "TTO", "BLZ", "GUY", "HTI"]);

const REGULATOR_TYPES: RegulatorType[] = [
  "data-protection",
  "competition",
  "telecom",
  "central-bank",
  "comptroller",
  "sectoral-ministry",
];

const ALLOCATOR_INDICATORS = new Set([
  "ny_gdp_pcap_cd",
  "si_pov_gini",
  "dt_dod_dect_gn_zs",
  "bn_cab_xoka_gd_zs",
  "fp_cpi_totl_zg",
  "sl_uem_totl_zs",
]);

const REGULATOR_INDICATORS = new Set([
  "sp_dyn_le00_in",
  "eg_elc_accs_zs",
  "se_adt_litr_zs",
  "it_net_user_zs",
  "sh_sta_stnt_zs",
  "si_pov_gini",
]);

interface ObsIndicator {
  indicator_id: string;
  label_es: string;
  label_en: string;
  label_pt: string;
  unit: string;
  latest: { year: number; value: number };
  coverage?: string;
  source?: { name: string; url: string; citation_id: string };
}

interface ObsFile {
  geography: { iso3: string; name_es: string; name_en: string; name_pt: string };
  indicators: ObsIndicator[];
}

function langFor(iso3: string): Lang {
  if (PT_COUNTRIES.has(iso3)) return "pt";
  if (EN_COUNTRIES.has(iso3)) return "en";
  return "es";
}

function countryName(obs: ObsFile, lang: Lang): string {
  if (lang === "pt") return obs.geography.name_pt;
  if (lang === "en") return obs.geography.name_en;
  return obs.geography.name_es;
}

function tolerance(value: number): number {
  if (value === 0) return 0;
  return Math.max(Math.abs(value) * 0.01, 0.01);
}

function publishedPrecision(value: number): number {
  const s = String(value);
  const dot = s.indexOf(".");
  return dot === -1 ? 0 : s.length - dot - 1;
}

function buildEv(ind: ObsIndicator, iso3: string): ExpectedValue | null {
  if (!ind.source?.citation_id || ind.coverage !== "primary") return null;
  const v = ind.latest.value;
  if (!Number.isFinite(v)) return null;
  const seriesId = ind.indicator_id.toUpperCase().replace(/_/g, ".");
  return {
    value: v,
    unit: ind.unit,
    year: ind.latest.year,
    primarySource: {
      publisher: ind.source.name.includes("World Bank") ? "World Bank" : ind.source.name,
      seriesId,
      url: ind.source.url,
      retrievedAt: new Date().toISOString().slice(0, 10),
      publishedPrecision: publishedPrecision(v),
    },
    corpusCitationId: ind.source.citation_id,
    corpusAgrees: true,
    groundTruthClass: "official",
    tolerance: tolerance(v),
  };
}

function d3Question(lang: Lang, country: string, label: string, year: number): string {
  if (lang === "pt") {
    return `Para um regulador em ${country}: segundo o Banco Mundial, qual foi ${label.toLowerCase()} em ${year}? Informe cifra, ano e fonte na primeira frase e, em seguida, uma implicação regulatória concreta.`;
  }
  if (lang === "en") {
    return `For a regulator in ${country}: according to the World Bank, what was ${label.toLowerCase()} in ${year}? State the figure, year, and source in the first sentence, then one concrete regulatory implication.`;
  }
  return `Para un regulador en ${country}: según el Banco Mundial, ¿cuál fue ${label.toLowerCase()} en ${year}? Indique cifra, año y fuente en la primera frase y, después, una implicación regulatoria concreta.`;
}

function d4Question(lang: Lang, country: string, label: string, year: number): string {
  if (lang === "pt") {
    return `Para um allocador avaliando ${country}: segundo o Banco Mundial, qual foi ${label.toLowerCase()} em ${year}? Use a cifra exata na primeira frase e explique em uma frase o que isso implica para risco soberano ou bankability.`;
  }
  if (lang === "en") {
    return `For an allocator underwriting ${country}: according to the World Bank, what was ${label.toLowerCase()} in ${year}? Put the exact figure in the first sentence and explain sovereign risk or bankability in one sentence.`;
  }
  return `Para un allocador que evalúa ${country}: según el Banco Mundial, ¿cuál fue ${label.toLowerCase()} en ${year}? Ponga la cifra exacta en la primera frase y explique en una frase qué implica para riesgo soberano o bankability.`;
}

export async function buildExpandSet(opts: {
  maxPerDimension?: number;
  usedCitationIds: ReadonlySet<string>;
}): Promise<JobTask[]> {
  const max = opts.maxPerDimension ?? 45;
  const files = (await readdir(OBS_DIR)).filter((f) => f.endsWith(".json") && !f.includes("__LATAM"));
  const tasks: JobTask[] = [];
  let d3 = 0;
  let d4 = 0;
  let regIdx = 0;

  for (const file of files.sort()) {
    const iso3 = file.split("__")[1]?.replace(".json", "") ?? "";
    if (!iso3 || iso3 === "LATAM") continue;
    const obs = JSON.parse(await readFile(join(OBS_DIR, file), "utf8")) as ObsFile;
    const lang = langFor(iso3);
    const country = countryName(obs, lang);

    for (const ind of obs.indicators) {
      const idNorm = ind.indicator_id.toLowerCase();
      const ev = buildEv(ind, iso3);
      if (!ev || opts.usedCitationIds.has(ev.corpusCitationId)) continue;

      const label = lang === "pt" ? ind.label_pt : lang === "en" ? ind.label_en : ind.label_es;

      if (REGULATOR_INDICATORS.has(idNorm) && d3 < max) {
        tasks.push({
          id: `exp-d3-${iso3.toLowerCase()}-${idNorm.slice(0, 12)}-${ev.year}`,
          dimension: "D3",
          audience: "regulator",
          lang,
          question: d3Question(lang, country, label, ev.year),
          category: "macro-governance",
          homeTurfSlice: false,
          expectedValues: [ev],
          mustMention: [],
          expectAbstention: false,
          rubric: ["decision_usefulness", "actionability", "jurisdictional_specificity", "epistemic_calibration"],
          regulatorType: REGULATOR_TYPES[regIdx++ % REGULATOR_TYPES.length],
        });
        d3++;
      } else if (ALLOCATOR_INDICATORS.has(idNorm) && d4 < max) {
        tasks.push({
          id: `exp-d4-${iso3.toLowerCase()}-${idNorm.slice(0, 12)}-${ev.year}`,
          dimension: "D4",
          audience: "allocator",
          lang,
          question: d4Question(lang, country, label, ev.year),
          category: "sovereign-risk",
          homeTurfSlice: false,
          expectedValues: [ev],
          mustMention: [],
          expectAbstention: false,
          rubric: ["decision_usefulness", "actionability", "jurisdictional_specificity", "epistemic_calibration"],
        });
        d4++;
      }
      if (d3 >= max && d4 >= max) break;
    }
    if (d3 >= max && d4 >= max) break;
  }
  return tasks;
}

async function main(): Promise<void> {
  const seed = JSON.parse(await readFile(SEED_PATH, "utf8")) as QuestionSet;
  const used = new Set<string>();
  for (const t of seed.jobTasks) for (const ev of t.expectedValues) used.add(ev.corpusCitationId);

  const jobTasks = await buildExpandSet({ maxPerDimension: 45, usedCitationIds: used });
  const set: QuestionSet = {
    version: "expand-1",
    seed: 20260824,
    anchors: [],
    jobTasks,
  };
  await writeFile(OUT_PATH, `${JSON.stringify(set, null, 2)}\n`);
  console.log(JSON.stringify({ out: OUT_PATH, d3: jobTasks.filter((t) => t.dimension === "D3").length, d4: jobTasks.filter((t) => t.dimension === "D4").length, total: jobTasks.length }, null, 2));
}

if (import.meta.main) await main();
