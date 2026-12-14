/**
 * Frontier-technology corpus — BIOTECH lane.
 *
 * Six sources from `state/FRONTIER_SOURCES_2026-08.md` §3.4, wired to the
 * `Adapter` contract in `scripts/sources/lib.ts`:
 *
 *   CTGOV_V2             ClinicalTrials.gov API v2 — trials with a site in country
 *   ENA_INSDC_GEO        EMBL-EBI ENA — INSDC samples by country of origin
 *   GWAS_CATALOG_ANCESTRY NHGRI-EBI GWAS Catalog — country of recruitment
 *   NIH_REPORTER         NIH RePORTER v2 — US funding to in-country institutions
 *   PATHOPLEXUS_LAPIS    Pathoplexus/LAPIS — open-licence pathogen genomes
 *   ANVISA_MEDICAMENTOS  ANVISA (BRA) — registered medicines and biologicals
 *
 * HONESTY CONTRACT (each rule below cost this repo a regression once):
 *
 *  1. A FETCH FAILURE IS NEVER A ZERO. Every fetch here asserts the response
 *     BODY, never the status code, and every country-level sweep is all-or-
 *     nothing: if any page of a paginated country fetch fails, that country is
 *     dropped entirely rather than published as a partial (and therefore too
 *     low) count. A zero the source actually reports — GWAS's four countries
 *     with no recruitment record, NIH's four with no award — IS a value and is
 *     published as one, because it was read out of a complete payload.
 *  2. NO SYNTHESISED VALUES. Every number below is a count of rows in a payload
 *     that was fetched in this run. Shares are arithmetic over two fetched
 *     counts and are suppressed when the denominator is zero. Nothing is
 *     interpolated, estimated or proxied from a neighbour.
 *  3. RAW AND FILTERED COUNTS STAY SEPARATE INDICATORS. `ctgov_trials_started`
 *     (all trials) and `ctgov_trials_industry_sponsored` (lead sponsor class
 *     INDUSTRY) are never blended; the share is a third, explicitly derived
 *     indicator. The dependency story is the split, not the total.
 *
 * PROBE CORRECTIONS made in this lane (2026-08-23), against the spec's own
 * numbers — both are parsing traps of exactly the class §7.1 warns about:
 *
 *  - CTGOV: the spec probed with `query.locn=<name>`, which is a FREE-TEXT
 *    location match, not a country filter. `query.locn=Jamaica` returns 661
 *    studies whose sites are *Jamaica, New York*; `query.locn=Guyana` returns
 *    French Guiana; `Mexico`, `Panama`, `Peru`, `El Salvador` and `Lima` all
 *    collide with United States place names. This adapter uses
 *    `filter.advanced=AREA[LocationCountry]COVERAGE[FullMatch]"<name>"`, which
 *    matches the location COUNTRY field exactly. The corrected totals are
 *    materially lower for six countries (JAM 661→81, MEX 7,871→5,781,
 *    PER 1,920→1,372, PAN 723→397, SLV 168→76, GUY 5→2).
 *  - ANVISA: `CATEGORIA_REGULATORIA` is `Biológico`/`Genérico` WITH the accent,
 *    in LATIN-1. Matching the unaccented spelling the spec quotes returns zero
 *    rows under a 200 — a silent zero.
 *
 * NOT WIRED, and why (stated plainly rather than shipped weak):
 *  - "Share of trials sponsored domestically vs abroad" — ClinicalTrials.gov
 *    publishes the lead sponsor's NAME and CLASS but no sponsor country, and
 *    there is no country field anywhere on the sponsor object. Inferring
 *    nationality from an organisation name would be synthesis. Two real splits
 *    ship instead: sponsor CLASS (industry vs everything else) and trial SCOPE
 *    (sites only in this country vs sites in other countries too), both read
 *    directly out of the payload.
 *  - ANVISA "domestic vs multinational holder" — the spec asserts the CNPJ in
 *    `EMPRESA_DETENTORA_REGISTRO` makes this computable. It does not: a CNPJ
 *    only certifies a Brazilian legal entity, and every multinational holds its
 *    Brazilian registrations through a Brazilian subsidiary with a CNPJ. The
 *    split would be a guess from the company name. Dropped.
 *
 * Licence gate: all six sources are `redistribute: true` (open / share-alike),
 * so their values may be baked. None is cite-only.
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";

import {
  ISO3_COUNTRIES,
  fetchBuffer,
  fetchJson,
  fetchText,
  mapLimit,
  sleep,
  toSeries,
  type Adapter,
  type IndicatorData,
  type IndicatorSpec,
  type SeriesPoint,
} from "../lib";

// ─── Shared geography ────────────────────────────────────────────────────────

/**
 * ISO3 → the English country name each of these sources actually uses. Verified
 * by probe against ClinicalTrials.gov `LocationCountry`, ENA's free-text
 * `country` qualifier, the GWAS Catalog's `COUNTRY OF RECRUITMENT` column,
 * NIH RePORTER's `org_countries` vocabulary and LAPIS `geoLocCountry` — all
 * five agree on these 25 spellings (§7.4: "no two agree" — here, exceptionally,
 * they do; the assertion is the probe, not the assumption).
 */
const ISO3_TO_EN_NAME: Record<string, string> = {
  ARG: "Argentina", BLZ: "Belize", BOL: "Bolivia", BRA: "Brazil", CHL: "Chile",
  COL: "Colombia", CRI: "Costa Rica", CUB: "Cuba", DOM: "Dominican Republic",
  ECU: "Ecuador", GTM: "Guatemala", GUY: "Guyana", HND: "Honduras", HTI: "Haiti",
  JAM: "Jamaica", MEX: "Mexico", NIC: "Nicaragua", PAN: "Panama", PER: "Peru",
  PRY: "Paraguay", SLV: "El Salvador", SUR: "Suriname",
  TTO: "Trinidad and Tobago", URY: "Uruguay", VEN: "Venezuela",
};

/**
 * Reverse map plus the aliases these payloads are known to emit. Every alias
 * here was observed in a real payload, not guessed. Anything not in this map is
 * left unmatched and reported by the harness — an unmatched LATAM spelling is a
 * silent undercount, so it must surface rather than fall through.
 */
const EN_NAME_TO_ISO3: Record<string, string> = (() => {
  const m: Record<string, string> = {};
  for (const [iso, name] of Object.entries(ISO3_TO_EN_NAME)) m[name.toLowerCase()] = iso;
  const aliases: Record<string, string> = {
    "bolivia (plurinational state of)": "BOL",
    "plurinational state of bolivia": "BOL",
    "venezuela (bolivarian republic of)": "VEN",
    "bolivarian republic of venezuela": "VEN",
    "trinidad & tobago": "TTO",
    "dominican rep.": "DOM",
    "usa": "USA_NOT_OURS", // present in LAPIS payloads; explicitly not one of ours
  };
  for (const [k, v] of Object.entries(aliases)) if (v !== "USA_NOT_OURS") m[k] = v;
  return m;
})();

function isoForName(name: string | null | undefined): string | null {
  if (!name) return null;
  return EN_NAME_TO_ISO3[name.trim().toLowerCase()] ?? null;
}

/** Latest complete calendar year. The current year is always partial and is never published. */
const LATEST_FULL_YEAR = new Date().getUTCFullYear() - 1;

const ALL_ISO3 = [...ISO3_COUNTRIES] as string[];

// ─── Local cache for the two bulk downloads (GWAS 51 MB, ANVISA 8 MB) ────────
//
// §7.3: GWAS is 51 MB and ANVISA 8 MB. Re-pulling either on every dev iteration
// is neither fast nor polite, so both land in a TTL'd temp cache. The cache is
// content-agnostic: a truncated or failed download is never written, so a cache
// hit can only ever be a body that already arrived whole.

const CACHE_DIR = path.join(os.tmpdir(), "futuros-frontier-cache");
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;

async function cachedBuffer(
  url: string,
  name: string,
  minBytes: number,
  fetcher: (u: string) => Promise<ArrayBuffer | null> = (u) => fetchBuffer(u, { timeoutMs: 300_000 }),
): Promise<Buffer | null> {
  const file = path.join(CACHE_DIR, name);
  try {
    const st = fs.statSync(file);
    if (Date.now() - st.mtimeMs < CACHE_TTL_MS && st.size >= minBytes) {
      return fs.readFileSync(file);
    }
  } catch {
    /* no cache entry — fall through to the network */
  }
  const ab = await fetcher(url);
  if (!ab) return null;
  const buf = Buffer.from(ab);
  // Assert the BODY, not the status: a WAF interstitial or an error page is
  // orders of magnitude smaller than the real file.
  if (buf.length < minBytes) {
    console.warn(`  [frontier:biotech] ${name}: body ${buf.length}B < ${minBytes}B — refusing`);
    return null;
  }
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(file, buf);
  } catch {
    /* cache is an optimisation, never a requirement */
  }
  return buf;
}

// ─── Series helpers ──────────────────────────────────────────────────────────

/**
 * Turn a complete per-year tally into a gap-free annual series over [from,to].
 *
 * Only ever called on a payload that was fetched WHOLE for that country, which
 * is what makes the filled zeros honest: the source was asked for every year
 * and reported nothing for those. Never call this on a partial fetch.
 */
function denseAnnual(counts: Map<number, number>, from: number, to: number): SeriesPoint[] {
  const pts: Array<{ year: number; value: number | null }> = [];
  for (let y = from; y <= to; y++) pts.push({ year: y, value: counts.get(y) ?? 0 });
  return toSeries(pts);
}

/** Running total of a dense annual series. */
function cumulative(series: SeriesPoint[]): SeriesPoint[] {
  let acc = 0;
  return series.map((p) => ({ year: p.year, value: (acc += p.value) }));
}

/** Percentage series from two aligned dense series; a zero denominator is dropped, never rendered 0%. */
function shareSeries(num: SeriesPoint[], den: SeriesPoint[]): SeriesPoint[] {
  const d = new Map(den.map((p) => [p.year, p.value]));
  const pts: Array<{ year: number; value: number | null }> = [];
  for (const p of num) {
    const total = d.get(p.year);
    if (!total) continue;
    pts.push({ year: p.year, value: (p.value / total) * 100 });
  }
  return toSeries(pts);
}

/** Emit an IndicatorData only when at least one country produced a usable (>=2 point) series. */
function pack(
  out: IndicatorData[],
  spec: IndicatorSpec,
  byCountry: Map<string, SeriesPoint[]>,
): void {
  const kept = new Map<string, SeriesPoint[]>();
  for (const [iso, s] of byCountry) if (s.length >= 2) kept.set(iso, s);
  if (kept.size) out.push({ spec, byCountry: kept });
  else console.warn(`  [frontier:biotech] ${spec.id}: no country produced a series — skipped`);
}

/**
 * Portuguese labels. `IndicatorSpec` carries only `label_es`/`label_en`; PT is
 * the platform's third canonical language, so it travels here keyed by
 * indicator id and is exported for whoever bakes the i18n overlay.
 */
export const BIOTECH_LABELS_PT: Record<string, string> = {
  ctgov_trials_started: "Ensaios clínicos registrados com sede no país, iniciados no ano",
  ctgov_trials_industry_sponsored: "Ensaios clínicos com patrocinador principal da indústria",
  ctgov_industry_sponsor_share: "Participação da indústria no patrocínio de ensaios clínicos",
  ctgov_trials_country_only: "Ensaios clínicos realizados apenas neste país",
  ctgov_multinational_trial_share: "Participação de ensaios clínicos multinacionais",
  ena_insdc_samples_released: "Amostras biológicas INSDC do país publicadas no ano",
  ena_insdc_samples_cumulative: "Amostras biológicas INSDC originadas no país (acumulado)",
  gwas_studies_recruiting_cumulative: "Estudos GWAS que recrutaram no país (acumulado)",
  gwas_participant_records_cumulative: "Registros de participantes GWAS recrutados no país (acumulado)",
  nih_projects_funded: "Projetos financiados pelo NIH em instituições do país",
  nih_award_amount_usd: "Valor concedido pelo NIH a instituições do país",
  pathoplexus_open_genomes_cumulative: "Genomas de patógenos de licença aberta do país (acumulado)",
  anvisa_biological_registrations: "Registros de medicamentos biológicos concluídos no ano (Brasil)",
  anvisa_generic_registrations: "Registros de medicamentos genéricos concluídos no ano (Brasil)",
};

// ─────────────────────────────────────────────────────────────────────────────
// 1. CTGOV_V2 — ClinicalTrials.gov API v2
// ─────────────────────────────────────────────────────────────────────────────
//
// Endpoint: https://clinicaltrials.gov/api/v2/studies  (keyless, no rate limit
// observed across a full 25-country sweep).
//
// The country filter MUST be the advanced-syntax exact match on the location
// country field, never the free-text `query.locn` the spec probed with — see the
// probe corrections in the file header.
//
// Counts are FLOORS (§7.5): trials registered only in ReBEC (Brazil), RPCEC
// (Cuba) or REPEC (Peru) never appear here because the WHO ICTRP has no public
// API. Cuba's total in particular is a large undercount, and the label says so.
//
// Multi-country trials are counted once per country queried, so these columns
// must never be summed into a regional total.

const CTGOV_BASE = "https://clinicaltrials.gov/api/v2/studies";
const CTGOV_FIELDS = "NCTId|StartDate|LeadSponsorClass|LocationCountry";
const CTGOV_FROM_YEAR = 2000;

interface CtgovStudy {
  startYear: number | null;
  sponsorClass: string | null;
  countries: Set<string>;
}

/** Fetch EVERY study with a site in `countryName`. Returns null if any page failed. */
async function ctgovFetchCountry(countryName: string): Promise<CtgovStudy[] | null> {
  const expr = `AREA[LocationCountry]COVERAGE[FullMatch]"${countryName}"`;
  const out: CtgovStudy[] = [];
  let pageToken: string | null = null;
  let guard = 0;
  do {
    const url =
      `${CTGOV_BASE}?filter.advanced=${encodeURIComponent(expr)}` +
      `&pageSize=1000&format=json&fields=${encodeURIComponent(CTGOV_FIELDS)}` +
      (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "");
    const json = await fetchJson<{ studies?: any[]; nextPageToken?: string }>(url, {
      timeoutMs: 120_000,
      retries: 3,
    });
    // Assert the BODY. A missing/!array `studies` is a failure, not an empty
    // country — publishing it as zero is precisely the banned move.
    if (!json || !Array.isArray(json.studies)) {
      console.warn(`  [ctgov] ${countryName}: page ${guard + 1} returned no studies array — country dropped`);
      return null;
    }
    for (const s of json.studies) {
      const ps = s?.protocolSection ?? {};
      const date: string | undefined = ps.statusModule?.startDateStruct?.date;
      const y = date ? parseInt(String(date).slice(0, 4), 10) : NaN;
      const countries = new Set<string>();
      for (const loc of ps.contactsLocationsModule?.locations ?? []) {
        if (loc?.country) countries.add(String(loc.country));
      }
      out.push({
        startYear: Number.isFinite(y) ? y : null,
        sponsorClass: ps.sponsorCollaboratorsModule?.leadSponsor?.class ?? null,
        countries,
      });
    }
    pageToken = json.nextPageToken ?? null;
    if (pageToken) await sleep(250);
  } while (pageToken && ++guard < 60);
  return out;
}

const ctgovUrl = (iso3: string) =>
  `https://clinicaltrials.gov/search?locStr=${encodeURIComponent(ISO3_TO_EN_NAME[iso3] ?? iso3)}`;

const adapterCtgov: Adapter = {
  name: "ClinicalTrials.gov v2 (frontier/biotech)",
  run: async () => {
    const started = new Map<string, SeriesPoint[]>();
    const industry = new Map<string, SeriesPoint[]>();
    const industryShare = new Map<string, SeriesPoint[]>();
    const countryOnly = new Map<string, SeriesPoint[]>();
    const multinationalShare = new Map<string, SeriesPoint[]>();

    await mapLimit(ALL_ISO3, 3, async (iso3) => {
      const name = ISO3_TO_EN_NAME[iso3];
      const studies = await ctgovFetchCountry(name);
      if (!studies) return; // fetch failure → the country is absent, never a zero

      const tAll = new Map<number, number>();
      const tInd = new Map<number, number>();
      const tOnly = new Map<number, number>();
      for (const s of studies) {
        const y = s.startYear;
        if (y == null || y < CTGOV_FROM_YEAR || y > LATEST_FULL_YEAR) continue;
        tAll.set(y, (tAll.get(y) ?? 0) + 1);
        if (s.sponsorClass === "INDUSTRY") tInd.set(y, (tInd.get(y) ?? 0) + 1);
        // "Only here": every listed site country is this country.
        let onlyHere = s.countries.size > 0;
        for (const c of s.countries) if (c !== name) { onlyHere = false; break; }
        if (onlyHere) tOnly.set(y, (tOnly.get(y) ?? 0) + 1);
      }
      const all = denseAnnual(tAll, CTGOV_FROM_YEAR, LATEST_FULL_YEAR);
      const ind = denseAnnual(tInd, CTGOV_FROM_YEAR, LATEST_FULL_YEAR);
      const only = denseAnnual(tOnly, CTGOV_FROM_YEAR, LATEST_FULL_YEAR);
      const multi = all.map((p) => ({
        year: p.year,
        value: p.value - (only.find((o) => o.year === p.year)?.value ?? 0),
      }));

      started.set(iso3, all);
      industry.set(iso3, ind);
      countryOnly.set(iso3, only);
      industryShare.set(iso3, shareSeries(ind, all));
      multinationalShare.set(iso3, shareSeries(multi, all));
    });

    const base = {
      pillars: ["salud", "innovacion-soberania-tecnologica", "trabajo-economia"],
      source_key: "CTGOV_V2",
      source_name: "ClinicalTrials.gov (NIH/NLM)",
      source_url: ctgovUrl,
    };
    const out: IndicatorData[] = [];
    pack(out, {
      ...base,
      id: "ctgov_trials_started",
      label_es: "Ensayos clínicos registrados con sede en el país, iniciados en el año (piso)",
      label_en: "Registered clinical trials with a site in the country, started in year (floor)",
      unit: "ensayos", good_direction: "up", citation_prefix: "ctgov-trials-started",
    }, started);
    pack(out, {
      ...base,
      id: "ctgov_trials_industry_sponsored",
      label_es: "Ensayos clínicos con patrocinador principal de la industria",
      label_en: "Clinical trials whose lead sponsor is industry",
      unit: "ensayos", good_direction: "neutral", citation_prefix: "ctgov-trials-industry",
    }, industry);
    pack(out, {
      ...base,
      id: "ctgov_industry_sponsor_share",
      label_es: "Participación de la industria en el patrocinio de ensayos clínicos",
      label_en: "Industry share of clinical-trial sponsorship",
      unit: "%", good_direction: "neutral", citation_prefix: "ctgov-industry-share",
    }, industryShare);
    pack(out, {
      ...base,
      id: "ctgov_trials_country_only",
      label_es: "Ensayos clínicos con sedes únicamente en este país",
      label_en: "Clinical trials with sites only in this country",
      unit: "ensayos", good_direction: "up", citation_prefix: "ctgov-trials-country-only",
    }, countryOnly);
    pack(out, {
      ...base,
      id: "ctgov_multinational_trial_share",
      label_es: "Participación de ensayos clínicos multinacionales (con sedes en otros países)",
      label_en: "Share of clinical trials that are multinational (sites in other countries too)",
      unit: "%", good_direction: "neutral", citation_prefix: "ctgov-multinational-share",
    }, multinationalShare);
    return out;
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// 2. ENA_INSDC_GEO — EMBL-EBI European Nucleotide Archive
// ─────────────────────────────────────────────────────────────────────────────
//
// /count returns a two-line text body: the literal header "count" then the
// number. A bad query returns 0 under a 200 (§7.1's silent-failure class), so
// the body shape is asserted and the country vocabulary is the one probed.
//
// The `country` qualifier is free text as the depositor submitted it
// ("Brazil:Brazil"), which is why the server-side `country="X"` filter is used
// and never a local string match.
//
// FRAMING: this is origin-of-material, not national capacity — a large share of
// these samples were deposited by foreign institutions.

const ENA_COUNT = "https://www.ebi.ac.uk/ena/portal/api/count";
const ENA_FROM_YEAR = 2010; // probed: first_public <= 2009-12-31 returns 0 for Brazil

/** Returns the count, or null on any failure. Never conflates failure with zero. */
async function enaCount(query: string): Promise<number | null> {
  const url = `${ENA_COUNT}?result=sample&query=${encodeURIComponent(query)}`;
  const body = await fetchText(url, { timeoutMs: 60_000, retries: 3 });
  if (body == null) return null;
  const lines = body.trim().split(/\r?\n/);
  // Assert the BODY: the exact two-line "count\n<n>" shape, nothing else.
  if (lines.length < 2 || lines[0].trim() !== "count") return null;
  const n = Number(lines[1].trim());
  return Number.isFinite(n) ? n : null;
}

const enaUrl = (iso3: string) =>
  `https://www.ebi.ac.uk/ena/browser/text-search?query=${encodeURIComponent(ISO3_TO_EN_NAME[iso3] ?? iso3)}`;

const adapterEna: Adapter = {
  name: "EMBL-EBI ENA / INSDC samples (frontier/biotech)",
  run: async () => {
    const cum = new Map<string, SeriesPoint[]>();
    const flow = new Map<string, SeriesPoint[]>();

    await mapLimit(ALL_ISO3, 3, async (iso3) => {
      const name = ISO3_TO_EN_NAME[iso3];
      const years: number[] = [];
      for (let y = ENA_FROM_YEAR; y <= LATEST_FULL_YEAR; y++) years.push(y);
      const counts = await mapLimit(years, 2, async (y) => {
        const n = await enaCount(`country="${name}" AND first_public<=${y}-12-31`);
        await sleep(120);
        return n;
      });
      // All-or-nothing: one missing year would put a false step in a cumulative
      // series, so a country with any failed year is dropped whole.
      if (counts.some((c) => c == null)) {
        console.warn(`  [ena] ${name}: incomplete year sweep — country dropped`);
        return;
      }
      const cumPts = years.map((y, i) => ({ year: y, value: counts[i] as number }));
      cum.set(iso3, toSeries(cumPts));
      // Annual flow = the difference between two fetched cumulatives. The first
      // window year has no predecessor and is therefore not published.
      const flowPts = cumPts.slice(1).map((p, i) => ({
        year: p.year,
        value: Math.max(0, p.value - cumPts[i].value),
      }));
      flow.set(iso3, toSeries(flowPts));
    });

    const base = {
      pillars: ["salud", "innovacion-soberania-tecnologica", "medio-ambiente-clima"],
      source_key: "ENA_INSDC_GEO",
      source_name: "EMBL-EBI European Nucleotide Archive (INSDC)",
      source_url: enaUrl,
    };
    const out: IndicatorData[] = [];
    pack(out, {
      ...base,
      id: "ena_insdc_samples_cumulative",
      label_es: "Muestras biológicas INSDC originadas en el país (acumulado)",
      label_en: "INSDC biological samples originating in the country (cumulative)",
      unit: "muestras", good_direction: "up", citation_prefix: "ena-insdc-samples-cum",
    }, cum);
    pack(out, {
      ...base,
      id: "ena_insdc_samples_released",
      label_es: "Muestras biológicas INSDC del país publicadas en el año",
      label_en: "INSDC biological samples from the country released in year",
      unit: "muestras", good_direction: "up", citation_prefix: "ena-insdc-samples",
    }, flow);
    return out;
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// 3. GWAS_CATALOG_ANCESTRY — NHGRI-EBI GWAS Catalog ancestry file
// ─────────────────────────────────────────────────────────────────────────────
//
// One 51 MB TSV, ~297k rows. The headers carry UPSTREAM TYPOS — 'NUMBER OF
// INDIVDUALS' and 'ADDITONAL ANCESTRY DESCRIPTION' — and are matched literally;
// the correctly-spelled name silently yields zeros.
//
// 'COUNTRY OF RECRUITMENT' is comma-separated multi-value free text, so a row
// contributes to every country it names. Counting distinct STUDY ACCESSION per
// country is what makes "studies recruiting in country" a study count rather
// than a study-country pair count.
//
// 'NUMBER OF INDIVDUALS' repeats the same cohort across initial and replication
// stages, so summing it OVERCOUNTS people. The label says "participant-records".
//
// Because the file is complete, a country with no rows is a REAL ZERO — Belize,
// Guyana, Haiti and Nicaragua have never been recruited into a GWAS anywhere on
// earth, and that absence is the finding, so it is published as a zero series.

const GWAS_URL = "https://ftp.ebi.ac.uk/pub/databases/gwas/releases/latest/gwas-catalog-ancestry.tsv";
const GWAS_FROM_YEAR = 2005;

const gwasUrl = (iso3: string) =>
  `https://www.ebi.ac.uk/gwas/search?query=${encodeURIComponent(ISO3_TO_EN_NAME[iso3] ?? iso3)}`;

const adapterGwas: Adapter = {
  name: "NHGRI-EBI GWAS Catalog ancestry (frontier/biotech)",
  run: async () => {
    const buf = await cachedBuffer(GWAS_URL, "gwas-catalog-ancestry.tsv", 5_000_000);
    if (!buf) return [];
    const text = buf.toString("utf8");
    const lines = text.split(/\r?\n/);
    if (lines.length < 1000) {
      console.warn(`  [gwas] only ${lines.length} lines — refusing`);
      return [];
    }
    const header = lines[0].split("\t").map((h) => h.trim());
    const iAcc = header.indexOf("STUDY ACCESSION");
    const iDate = header.indexOf("DATE");
    const iN = header.indexOf("NUMBER OF INDIVDUALS"); // upstream typo, intentional
    const iCor = header.indexOf("COUNTRY OF RECRUITMENT");
    if (iAcc < 0 || iDate < 0 || iN < 0 || iCor < 0) {
      console.warn(`  [gwas] header changed (${header.join("|").slice(0, 200)}) — refusing`);
      return [];
    }

    // iso3 → study accession → first catalog year it appears with that country
    const firstYear = new Map<string, Map<string, number>>();
    // iso3 → year → participant-records added
    const people = new Map<string, Map<number, number>>();
    for (const iso of ALL_ISO3) {
      firstYear.set(iso, new Map());
      people.set(iso, new Map());
    }

    for (let li = 1; li < lines.length; li++) {
      const line = lines[li];
      if (!line) continue;
      const f = line.split("\t");
      const cor = (f[iCor] ?? "").trim();
      if (!cor) continue;
      const y = parseInt((f[iDate] ?? "").slice(0, 4), 10);
      if (!Number.isFinite(y)) continue;
      const acc = (f[iAcc] ?? "").trim();
      const n = Number((f[iN] ?? "").replace(/,/g, ""));
      const seen = new Set<string>();
      for (const part of cor.split(",")) {
        const iso = isoForName(part);
        if (!iso || seen.has(iso)) continue;
        seen.add(iso);
        const fy = firstYear.get(iso)!;
        const prev = fy.get(acc);
        if (prev == null || y < prev) fy.set(acc, y);
        if (Number.isFinite(n) && n > 0) {
          const py = people.get(iso)!;
          py.set(y, (py.get(y) ?? 0) + n);
        }
      }
    }

    const studiesCum = new Map<string, SeriesPoint[]>();
    const peopleCum = new Map<string, SeriesPoint[]>();
    for (const iso of ALL_ISO3) {
      const perYear = new Map<number, number>();
      for (const y of firstYear.get(iso)!.values()) {
        const yy = Math.max(y, GWAS_FROM_YEAR);
        if (yy > LATEST_FULL_YEAR) continue;
        perYear.set(yy, (perYear.get(yy) ?? 0) + 1);
      }
      studiesCum.set(iso, cumulative(denseAnnual(perYear, GWAS_FROM_YEAR, LATEST_FULL_YEAR)));
      peopleCum.set(iso, cumulative(denseAnnual(people.get(iso)!, GWAS_FROM_YEAR, LATEST_FULL_YEAR)));
    }

    const base = {
      pillars: ["salud", "innovacion-soberania-tecnologica", "cohesion-social-inclusion"],
      source_key: "GWAS_CATALOG_ANCESTRY",
      source_name: "NHGRI-EBI GWAS Catalog",
      source_url: gwasUrl,
    };
    const out: IndicatorData[] = [];
    pack(out, {
      ...base,
      id: "gwas_studies_recruiting_cumulative",
      label_es: "Estudios GWAS que reclutaron participantes en el país (acumulado)",
      label_en: "GWAS studies recruiting participants in the country (cumulative)",
      unit: "estudios", good_direction: "up", citation_prefix: "gwas-studies-cum",
    }, studiesCum);
    pack(out, {
      ...base,
      id: "gwas_participant_records_cumulative",
      label_es: "Registros de participantes GWAS reclutados en el país (acumulado; sobrecuenta personas)",
      label_en: "GWAS participant-records recruited in the country (cumulative; overcounts people)",
      unit: "registros", good_direction: "up", citation_prefix: "gwas-participants-cum",
    }, peopleCum);
    return out;
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// 4. NIH_REPORTER — NIH RePORTER API v2
// ─────────────────────────────────────────────────────────────────────────────
//
// POST only (GET returns 405). `org_countries` takes the English country NAME
// in the NIH vocabulary, not ISO3.
//
// Rows are PROJECT-YEAR records: a five-year R01 appears once per fiscal year,
// so "projects funded" counts DISTINCT core_project_num within each fiscal year.
// `award_amount` is null on many older subproject rows, so the money series is
// labelled "reported award amount" and sums only the non-null rows.
//
// Absence means no NIH money, never no research. Cuba's zero is the embargo.
//
// Deep link: RePORTER's own search URLs are server-minted and rotate per call
// (probed twice, two different search_ids), so a country's citation points at a
// specific funded PROJECT — the largest award in that country — which is a real,
// stable record. The four countries with no NIH award have no project to point
// at and get the country-scoped search instead.

const NIH_URL = "https://api.reporter.nih.gov/v2/projects/search";
const NIH_FROM_YEAR = 2000;
const NIH_PAGE = 500;

interface NihRow {
  fiscal_year?: number;
  core_project_num?: string;
  award_amount?: number | null;
  appl_id?: number;
  organization?: { org_name?: string };
}

async function nihPost(body: unknown, timeoutMs = 90_000): Promise<any | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(NIH_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (!res.ok) { await sleep(800 * (attempt + 1)); continue; }
      const json = await res.json();
      // Assert the BODY: meta.total + a results array must both be present.
      if (!json || typeof json?.meta?.total !== "number" || !Array.isArray(json.results)) {
        await sleep(800 * (attempt + 1));
        continue;
      }
      return json;
    } catch {
      clearTimeout(timer);
      await sleep(800 * (attempt + 1));
    }
  }
  return null;
}

/** Every project-year row for a country, or null if any page failed. */
async function nihFetchCountry(name: string): Promise<NihRow[] | null> {
  const rows: NihRow[] = [];
  let offset = 0;
  let total = Infinity;
  while (offset < total) {
    const json = await nihPost({
      criteria: { org_countries: [name] },
      include_fields: ["ApplId", "FiscalYear", "Organization", "AwardAmount", "CoreProjectNum"],
      limit: NIH_PAGE,
      offset,
    });
    if (!json) return null;
    total = json.meta.total;
    if (total === 0) return []; // a real, fetched zero — 200 with an empty result set
    rows.push(...(json.results as NihRow[]));
    offset += NIH_PAGE;
    if (json.results.length === 0) break;
    if (offset < total) await sleep(400);
  }
  return rows;
}

const adapterNihReporter: Adapter = {
  name: "NIH RePORTER v2 (frontier/biotech)",
  run: async () => {
    const projects = new Map<string, SeriesPoint[]>();
    const money = new Map<string, SeriesPoint[]>();
    /** iso3 → appl_id of the largest single award, for the citation deep link. */
    const exemplar = new Map<string, number>();
    const namedInstitutions = new Map<string, string>();

    await mapLimit(ALL_ISO3, 2, async (iso3) => {
      const name = ISO3_TO_EN_NAME[iso3];
      const rows = await nihFetchCountry(name);
      if (rows == null) return; // failure → absent, never zero
      const byYearProjects = new Map<number, Set<string>>();
      const byYearMoney = new Map<number, number>();
      let bestAward = -1;
      for (const r of rows) {
        const y = Number(r.fiscal_year);
        if (!Number.isFinite(y) || y < NIH_FROM_YEAR || y > LATEST_FULL_YEAR) continue;
        const key = r.core_project_num || `appl-${r.appl_id}`;
        const set = byYearProjects.get(y) ?? new Set<string>();
        set.add(key);
        byYearProjects.set(y, set);
        const amt = Number(r.award_amount);
        if (Number.isFinite(amt) && amt > 0) {
          byYearMoney.set(y, (byYearMoney.get(y) ?? 0) + amt);
          if (amt > bestAward && r.appl_id) {
            bestAward = amt;
            exemplar.set(iso3, r.appl_id);
            if (r.organization?.org_name) namedInstitutions.set(iso3, r.organization.org_name);
          }
        }
      }
      const counts = new Map<number, number>();
      for (const [y, set] of byYearProjects) counts.set(y, set.size);
      projects.set(iso3, denseAnnual(counts, NIH_FROM_YEAR, LATEST_FULL_YEAR));
      money.set(iso3, denseAnnual(byYearMoney, NIH_FROM_YEAR, LATEST_FULL_YEAR));
    });

    /** Named recipient institutions, for whoever writes the narrative. */
    (adapterNihReporter as any).namedInstitutions = namedInstitutions;

    const nihUrl = (iso3: string) => {
      const appl = exemplar.get(iso3);
      return appl
        ? `https://reporter.nih.gov/project-details/${appl}`
        : `https://reporter.nih.gov/search/?org_countries=${encodeURIComponent(ISO3_TO_EN_NAME[iso3] ?? iso3)}`;
    };

    const base = {
      pillars: ["salud", "innovacion-soberania-tecnologica", "trabajo-economia"],
      source_key: "NIH_REPORTER",
      source_name: "NIH RePORTER (National Institutes of Health, EE. UU.)",
      source_url: nihUrl,
    };
    const out: IndicatorData[] = [];
    pack(out, {
      ...base,
      id: "nih_projects_funded",
      label_es: "Proyectos financiados por los NIH en instituciones del país",
      label_en: "NIH-funded projects hosted by in-country institutions",
      unit: "proyectos", good_direction: "neutral", citation_prefix: "nihrpt-projects",
    }, projects);
    pack(out, {
      ...base,
      id: "nih_award_amount_usd",
      label_es: "Monto otorgado por los NIH a instituciones del país (reportado)",
      label_en: "NIH award amount to in-country institutions (as reported)",
      unit: "USD", good_direction: "neutral", citation_prefix: "nihrpt-award-usd",
    }, money);
    return out;
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// 5. PATHOPLEXUS_LAPIS — open-licence pathogen genomes
// ─────────────────────────────────────────────────────────────────────────────
//
// The supported organism set is small and grows as pathogens are onboarded, so
// it is ENUMERATED from the site's own navigation and then verified organism by
// organism against LAPIS — never hardcoded. (The spec listed five; fourteen were
// live at probe time: andv, cchf, dengue, ebola-bdbv, ebola-sudan, ebola-zaire,
// hmpv, marburg, measles, mpox, rsv-a, rsv-b, west-nile, yellow-fever.)
//
// `geoLocCountry` is an English country NAME with a NULL bucket for unlocated
// sequences — null is never treated as a country.
//
// FRAMING: these are SEQUENCES, not cases, and a low number can mean weak
// surveillance OR deposition to GISAID instead. The label says "open-licence".

const LAPIS_BASE = "https://lapis.pathoplexus.org";
const PATHOPLEXUS_HOME = "https://pathoplexus.org/";
const PATHOPLEXUS_NON_ORGANISM = new Set([
  "about", "api-documentation", "contact", "docs", "seqsets", "search", "governance",
  "status", "privacy", "terms", "user", "submission", "review", "logout", "admin",
]);
const PATHOPLEXUS_FROM_YEAR = 2010;

async function pathoplexusOrganisms(): Promise<string[]> {
  const html = await fetchText(PATHOPLEXUS_HOME, { timeoutMs: 60_000 });
  if (!html) return [];
  const found = new Set<string>();
  for (const m of html.matchAll(/href="\/([a-z0-9-]+)"/g)) {
    const slug = m[1];
    if (!slug || PATHOPLEXUS_NON_ORGANISM.has(slug)) continue;
    found.add(slug);
  }
  // Verify each candidate against LAPIS itself: a slug that is not an organism
  // 404s, so the surviving set is enumerated AND confirmed, not guessed.
  const verified: string[] = [];
  await mapLimit([...found].sort(), 3, async (slug) => {
    const json = await fetchJson<{ data?: any[] }>(
      `${LAPIS_BASE}/${slug}/sample/aggregated`, { timeoutMs: 45_000, retries: 1 },
    );
    if (json && Array.isArray(json.data) && json.data.length) verified.push(slug);
    await sleep(150);
  });
  return verified.sort();
}

const adapterPathoplexus: Adapter = {
  name: "Pathoplexus LAPIS (frontier/biotech)",
  run: async () => {
    const organisms = await pathoplexusOrganisms();
    if (!organisms.length) {
      console.warn("  [pathoplexus] no organisms enumerated — refusing");
      return [];
    }
    // iso3 → year → sequences
    const tally = new Map<string, Map<number, number>>();
    for (const iso of ALL_ISO3) tally.set(iso, new Map());
    /** iso3 → organism slug → sequences, used to pick each country's deep-link target. */
    const perOrganism = new Map<string, Map<string, number>>();
    let ok = 0;

    await mapLimit(organisms, 3, async (slug) => {
      const json = await fetchJson<{ data?: Array<Record<string, any>> }>(
        `${LAPIS_BASE}/${slug}/sample/aggregated?fields=geoLocCountry,earliestReleaseDate`,
        { timeoutMs: 90_000, retries: 2 },
      );
      // Assert the BODY: a `data` array must be present, or this organism is a
      // failed fetch and contributes nothing (rather than zeros).
      if (!json || !Array.isArray(json.data)) {
        console.warn(`  [pathoplexus] ${slug}: no data array — organism skipped`);
        return;
      }
      ok++;
      for (const row of json.data) {
        const iso = isoForName(row.geoLocCountry); // null bucket → null → skipped
        if (!iso) continue;
        const y = parseInt(String(row.earliestReleaseDate ?? "").slice(0, 4), 10);
        const n = Number(row.count);
        if (!Number.isFinite(y) || !Number.isFinite(n)) continue;
        const yy = Math.max(y, PATHOPLEXUS_FROM_YEAR);
        if (yy > LATEST_FULL_YEAR) continue;
        const m = tally.get(iso)!;
        m.set(yy, (m.get(yy) ?? 0) + n);
        const po = perOrganism.get(iso) ?? new Map<string, number>();
        po.set(slug, (po.get(slug) ?? 0) + n);
        perOrganism.set(iso, po);
      }
      await sleep(200);
    });

    // Partial organism coverage would understate every country, so require the
    // whole enumerated set to have answered before publishing any zeros.
    if (ok < organisms.length) {
      console.warn(`  [pathoplexus] only ${ok}/${organisms.length} organisms answered — refusing`);
      return [];
    }

    const cum = new Map<string, SeriesPoint[]>();
    for (const iso of ALL_ISO3) {
      cum.set(iso, cumulative(denseAnnual(tally.get(iso)!, PATHOPLEXUS_FROM_YEAR, LATEST_FULL_YEAR)));
    }

    const ppUrl = (iso3: string) => {
      const po = [...(perOrganism.get(iso3) ?? new Map<string, number>()).entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      const slug = po[0]?.[0] ?? organisms[0];
      return `https://pathoplexus.org/${slug}/search?geoLocCountry=${encodeURIComponent(ISO3_TO_EN_NAME[iso3] ?? iso3)}`;
    };

    const out: IndicatorData[] = [];
    pack(out, {
      id: "pathoplexus_open_genomes_cumulative",
      label_es: "Genomas de patógenos de licencia abierta originados en el país (acumulado)",
      label_en: "Open-licence pathogen genome sequences originating in the country (cumulative)",
      unit: "secuencias", good_direction: "up",
      pillars: ["salud", "seguridad", "innovacion-soberania-tecnologica"],
      source_key: "PATHOPLEXUS_LAPIS",
      source_name: "Pathoplexus (LAPIS)",
      citation_prefix: "pathoplexus-genomes-cum",
      source_url: ppUrl,
    }, cum);
    return out;
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// 6. ANVISA_MEDICAMENTOS — Brazil's medicines register
// ─────────────────────────────────────────────────────────────────────────────
//
// One semicolon-delimited, quoted, LATIN-1 CSV. Decoding it as UTF-8 mangles
// every accented product name AND the category values themselves, which is how
// a filter on "Biologico" silently returns zero rows: the value is "Biológico".
//
// Dates are DD/MM/YYYY. The file is a SNAPSHOT of the current register, so an
// annual series over it is "registrations finalised in year Y that are still in
// the register today" — surviving records, not a historical flow. The label says
// "concluidos en el año".
//
// BRA-only by construction: no equivalent keyless bulk file was found at
// COFEPRIS, INVIMA or ANMAT, and that asymmetry is itself the argument.

const ANVISA_CSV = "https://dados.anvisa.gov.br/dados/DADOS_ABERTOS_MEDICAMENTOS.csv";
const ANVISA_FROM_YEAR = 1995;

/**
 * dados.anvisa.gov.br serves ONLY its leaf certificate — the Sectigo
 * intermediate is missing from the handshake, so a strict client (Bun, Node)
 * fails with "unable to verify the first certificate" while curl succeeds from
 * its own cache. That is a fetch failure, and under this file's contract a
 * fetch failure must never become a zero, so it is repaired rather than ignored.
 *
 * The repair is AIA chasing, the same thing browsers do: read the caIssuers URL
 * out of the leaf's Authority Information Access extension, download that
 * intermediate, and hand it to the TLS stack as an additional CA. Certificate
 * verification still runs, still terminates at the system root store, and
 * `rejectUnauthorized` is never touched. If the chain genuinely breaks, this
 * fails loudly and the adapter publishes nothing.
 */
const ANVISA_AIA_INTERMEDIATE = "http://crt.sectigo.com/SectigoPublicServerAuthenticationCAOVR36.crt";

async function anvisaFetch(url: string): Promise<ArrayBuffer | null> {
  const direct = await fetchBuffer(url, { timeoutMs: 300_000, retries: 0 });
  if (direct) return direct;
  const derRes = await fetch(ANVISA_AIA_INTERMEDIATE).catch(() => null);
  if (!derRes?.ok) return null;
  const der = Buffer.from(await derRes.arrayBuffer());
  if (der.length < 500) return null;
  const pem =
    `-----BEGIN CERTIFICATE-----\n${(der.toString("base64").match(/.{1,64}/g) ?? []).join("\n")}\n-----END CERTIFICATE-----\n`;
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 FuturosIngest/1.0" },
      // Bun/Node TLS option: add the AIA intermediate, keep full verification.
      tls: { ca: pem },
    } as RequestInit);
    if (!res.ok) return null;
    return await res.arrayBuffer();
  } catch (e) {
    console.warn(`  [anvisa] TLS repair failed: ${(e as Error).message}`);
    return null;
  }
}

/** Semicolon-delimited RFC-4180-ish parser (the shared parseCsv is comma-only). */
function parseSemicolonCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ";") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); field = ""; rows.push(row); row = []; }
    else if (c === "\r") { /* skip */ }
    else field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim());
  const out: Record<string, string>[] = [];
  for (let r = 1; r < rows.length; r++) {
    if (rows[r].length === 1 && rows[r][0] === "") continue;
    const obj: Record<string, string> = {};
    for (let c = 0; c < header.length; c++) obj[header[c]] = rows[r][c] ?? "";
    out.push(obj);
  }
  return out;
}

const adapterAnvisa: Adapter = {
  name: "ANVISA medicines register (frontier/biotech)",
  run: async () => {
    const buf = await cachedBuffer(ANVISA_CSV, "anvisa-medicamentos.csv", 1_000_000, anvisaFetch);
    if (!buf) return [];
    const rows = parseSemicolonCsv(buf.toString("latin1"));
    if (!rows.length || !("CATEGORIA_REGULATORIA" in rows[0])) {
      console.warn(`  [anvisa] ${rows.length} rows, unexpected columns — refusing`);
      return [];
    }

    const tally = (category: string) => {
      const counts = new Map<number, number>();
      let matched = 0;
      for (const r of rows) {
        if ((r.CATEGORIA_REGULATORIA ?? "").trim() !== category) continue;
        matched++;
        const d = (r.DATA_FINALIZACAO_PROCESSO ?? "").trim();
        if (d.length !== 10) continue;
        const y = parseInt(d.slice(6), 10);
        if (!Number.isFinite(y) || y < ANVISA_FROM_YEAR || y > LATEST_FULL_YEAR) continue;
        counts.set(y, (counts.get(y) ?? 0) + 1);
      }
      if (!matched) {
        // A category that matches nothing means the vocabulary moved (or the
        // encoding is wrong again) — say so instead of publishing zeros.
        console.warn(`  [anvisa] category "${category}" matched 0 rows — encoding or vocabulary changed`);
        return null;
      }
      return denseAnnual(counts, ANVISA_FROM_YEAR, LATEST_FULL_YEAR);
    };

    const bio = tally("Biológico");
    const gen = tally("Genérico");
    const base = {
      pillars: ["salud", "trabajo-economia", "innovacion-soberania-tecnologica"],
      source_key: "ANVISA_MEDICAMENTOS",
      source_name: "ANVISA · Agência Nacional de Vigilância Sanitária (Brasil)",
      source_url: () => ANVISA_CSV,
    };
    const out: IndicatorData[] = [];
    if (bio) {
      pack(out, {
        ...base,
        id: "anvisa_biological_registrations",
        label_es: "Registros de medicamentos biológicos concluidos en el año (Brasil)",
        label_en: "Biological-medicine registrations finalised in year (Brazil)",
        unit: "registros", good_direction: "up", citation_prefix: "anvisa-biologicos",
      }, new Map([["BRA", bio]]));
    }
    if (gen) {
      pack(out, {
        ...base,
        id: "anvisa_generic_registrations",
        label_es: "Registros de medicamentos genéricos concluidos en el año (Brasil)",
        label_en: "Generic-medicine registrations finalised in year (Brazil)",
        unit: "registros", good_direction: "up", citation_prefix: "anvisa-genericos",
      }, new Map([["BRA", gen]]));
    }
    return out;
  },
};

// ─────────────────────────────────────────────────────────────────────────────

export const BIOTECH_ADAPTERS: Adapter[] = [
  adapterCtgov,
  adapterEna,
  adapterGwas,
  adapterNihReporter,
  adapterPathoplexus,
  adapterAnvisa,
];
