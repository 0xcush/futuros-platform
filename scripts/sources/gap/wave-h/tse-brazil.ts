/**
 * tse-brazil.ts · Tribunal Superior Eleitoral (TSE) open electoral data,
 * aggregated to the 27 Brazilian UFs for the adm1_series layer.
 *
 * NOT a country_series adapter: TSE covers 1 of the 25 Futuros geographies,
 * so it fails the 8-country floor by construction. It feeds
 * `parameter-cache-adm1-series/gobernanza-democratica__BRA__<slug>.json`
 * through scripts/bake-adm1-tse.ts instead.
 *
 * Upstream (CC-BY, CKAN license_id "cc-by" on resultados-YYYY):
 *   https://cdn.tse.jus.br/estatistica/sead/odsele/detalhe_votacao_munzona/detalhe_votacao_munzona_<YEAR>.zip
 *   ';'-delimited, latin1, every field double-quoted. One row per
 *   (turno, UF, municipality, zone, cargo). Members:
 *     detalhe_votacao_munzona_<YEAR>_BR.csv      national offices (Presidente)
 *     detalhe_votacao_munzona_<YEAR>_BRASIL.csv  every office, every UF
 *
 * What we compute (sums of counts, then ratios; never an average of ratios):
 *   turnout      = sum(QT_COMPARECIMENTO) / sum(QT_APTOS) x 100
 *   blank_null   = (sum(QT_VOTOS_BRANCOS) + sum(QT_TOTAL_VOTOS_NULOS)) / sum(QT_COMPARECIMENTO) x 100
 * Filters: presidential = DS_CARGO "Presidente", NR_TURNO 1, from _BR.csv.
 *          municipal    = DS_CARGO "Prefeito",   NR_TURNO 1, from _BRASIL.csv.
 * UF rows only: "ZZ" (voters abroad) and "VT" (2010 voto em transito
 * pseudo-UF) are excluded from state cells. The NATIONAL figure sums every row
 * including ZZ/VT so it reproduces the official TSE national figure
 * (2022: 156,454,011 aptos, 79.05% turnout).
 *
 * Honesty: a year the zip does not return is simply absent, never filled. Only
 * aggregates are kept; no candidate or voter microdata is stored.
 */

import { fetchBuffer, unzipFindCsv } from "../../lib";

export const TSE_CDN = "https://cdn.tse.jus.br/estatistica/sead/odsele/detalhe_votacao_munzona";
export const TSE_CKAN = "https://dadosabertos.tse.jus.br";

/** Presidential general elections with a machine-readable detalhe file. */
export const TSE_PRESIDENTIAL_YEARS = [2002, 2006, 2010, 2014, 2018, 2022] as const;
/** Municipal elections (Prefeito). DF has none: it elects no mayor. */
export const TSE_MUNICIPAL_YEARS = [2012, 2016, 2020, 2024] as const;

/**
 * CKAN resource id of "Detalhe da apuração por município e zona" per edition,
 * read from package_show?id=resultados-<YEAR> on 2026-09-30. Used for the
 * citation deep link (a specific resource, not the portal landing).
 */
export const TSE_DETALHE_RESOURCE: Record<number, string> = {
  2022: "0e59001a-3c9f-4a0d-a8db-7befdba22330",
  2024: "51f991a5-6431-426c-b3d4-b61bcdcf12ab",
};

/** UF code -> canonical ADM1 name (must match src/data/adm1-units.ts BRA). */
export const TSE_UF_NAME: Record<string, string> = {
  AC: "Acre", AL: "Alagoas", AP: "Amapá", AM: "Amazonas", BA: "Bahia",
  CE: "Ceará", DF: "Distrito Federal", ES: "Espírito Santo", GO: "Goiás",
  MA: "Maranhão", MT: "Mato Grosso", MS: "Mato Grosso do Sul",
  MG: "Minas Gerais", PA: "Pará", PB: "Paraíba", PR: "Paraná",
  PE: "Pernambuco", PI: "Piauí", RJ: "Rio de Janeiro",
  RN: "Rio Grande do Norte", RS: "Rio Grande do Sul", RO: "Rondônia",
  RR: "Roraima", SC: "Santa Catarina", SP: "São Paulo", SE: "Sergipe",
  TO: "Tocantins",
};

/** Same algorithm as slugifyState() in src/lib/state-adm1.ts (kept local: that module imports React). */
export function slugifyUf(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function tseDetalheZipUrl(year: number): string {
  return `${TSE_CDN}/detalhe_votacao_munzona_${year}.zip`;
}

/** Most specific human-readable record: the CKAN resource page when known, else the zip itself. */
export function tseDetalheRecordUrl(year: number): string {
  const rid = TSE_DETALHE_RESOURCE[year];
  return rid
    ? `${TSE_CKAN}/dataset/resultados-${year}/resource/${rid}`
    : tseDetalheZipUrl(year);
}

/** ';'-delimited CSV with optional "..." quoting (TSE quotes every field). */
export function parseSemicolonCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false;
      } else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ";") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (c !== "\r") field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  const head = rows[0] ?? [];
  return rows.slice(1).filter((r) => r.length === head.length).map((r) => {
    const o: Record<string, string> = {};
    head.forEach((h, i) => (o[h] = r[i] ?? ""));
    return o;
  });
}

export interface TseCounts { aptos: number; comparecimento: number; brancos: number; nulos: number }
export interface TseAggregate { byUf: Map<string, TseCounts>; national: TseCounts }

const zero = (): TseCounts => ({ aptos: 0, comparecimento: 0, brancos: 0, nulos: 0 });

function int(s: string | undefined): number | null {
  if (s == null || s.trim() === "") return null;
  const n = Number(s.trim());
  return Number.isFinite(n) ? n : null;
}

/**
 * Sum counts for one office + round. A row with an unparseable count is
 * skipped (and counted in `skipped`), never zero-filled into the total.
 */
export function aggregateDetalhe(
  rows: Record<string, string>[],
  opts: { cargo: string; turno?: number },
): TseAggregate & { skipped: number } {
  const turno = String(opts.turno ?? 1);
  const byUf = new Map<string, TseCounts>();
  const national = zero();
  let skipped = 0;
  for (const r of rows) {
    if (r.DS_CARGO !== opts.cargo || r.NR_TURNO !== turno) continue;
    const a = int(r.QT_APTOS), c = int(r.QT_COMPARECIMENTO);
    const b = int(r.QT_VOTOS_BRANCOS), n = int(r.QT_TOTAL_VOTOS_NULOS);
    if (a == null || c == null || b == null || n == null) { skipped++; continue; }
    national.aptos += a; national.comparecimento += c; national.brancos += b; national.nulos += n;
    const uf = (r.SG_UF ?? "").trim().toUpperCase();
    if (!(uf in TSE_UF_NAME)) continue; // ZZ (abroad), VT (in-transit), BR
    const t = byUf.get(uf) ?? zero();
    t.aptos += a; t.comparecimento += c; t.brancos += b; t.nulos += n;
    byUf.set(uf, t);
  }
  return { byUf, national, skipped };
}

const r2 = (x: number) => Math.round(x * 100) / 100;

export function turnoutPct(c: TseCounts): number | null {
  return c.aptos > 0 ? r2((c.comparecimento / c.aptos) * 100) : null;
}
export function blankNullPct(c: TseCounts): number | null {
  return c.comparecimento > 0 ? r2(((c.brancos + c.nulos) / c.comparecimento) * 100) : null;
}

// ── snapshot (committed derived aggregate, SESNSP pattern) ──────────────────

export interface Pt { year: number; value: number }
export interface TseStateRecord {
  uf: string;
  slug: string;
  name: string;
  presidential_turnout: Pt[];
  presidential_blank_null: Pt[];
  municipal_turnout: Pt[];
  counts: Record<string, { presidential?: TseCounts; municipal?: TseCounts }>;
}
export interface TseSnapshot {
  source_name: string;
  retrieved_at: string;
  license: string;
  presidential_years: number[];
  municipal_years: number[];
  zip_urls: Record<string, string>;
  national: {
    presidential_turnout: Pt[];
    presidential_blank_null: Pt[];
    municipal_turnout: Pt[];
    counts: Record<string, { presidential?: TseCounts; municipal?: TseCounts }>;
  };
  states: TseStateRecord[];
}

export const TSE_SOURCE_NAME = "Tribunal Superior Eleitoral (TSE) · Portal de Dados Abertos";

/**
 * Build the snapshot from per-year aggregates. Pure: the network lives in
 * fetchTseSnapshot(). A UF/year the aggregate lacks is absent from its series.
 */
export function buildSnapshot(
  presidential: Map<number, TseAggregate>,
  municipal: Map<number, TseAggregate>,
  retrievedAt: string,
): TseSnapshot {
  const pYears = [...presidential.keys()].sort((a, b) => a - b);
  const mYears = [...municipal.keys()].sort((a, b) => a - b);
  const push = (arr: Pt[], year: number, v: number | null) => { if (v != null) arr.push({ year, value: v }); };

  const nat: TseSnapshot["national"] = {
    presidential_turnout: [], presidential_blank_null: [], municipal_turnout: [], counts: {},
  };
  for (const y of pYears) {
    const n = presidential.get(y)!.national;
    push(nat.presidential_turnout, y, turnoutPct(n));
    push(nat.presidential_blank_null, y, blankNullPct(n));
    (nat.counts[y] ??= {}).presidential = n;
  }
  for (const y of mYears) {
    const n = municipal.get(y)!.national;
    push(nat.municipal_turnout, y, turnoutPct(n));
    (nat.counts[y] ??= {}).municipal = n;
  }

  const states: TseStateRecord[] = [];
  for (const [uf, name] of Object.entries(TSE_UF_NAME).sort((a, b) => a[1].localeCompare(b[1]))) {
    const rec: TseStateRecord = {
      uf, slug: slugifyUf(name), name,
      presidential_turnout: [], presidential_blank_null: [], municipal_turnout: [], counts: {},
    };
    for (const y of pYears) {
      const c = presidential.get(y)!.byUf.get(uf);
      if (!c) continue;
      push(rec.presidential_turnout, y, turnoutPct(c));
      push(rec.presidential_blank_null, y, blankNullPct(c));
      (rec.counts[y] ??= {}).presidential = c;
    }
    for (const y of mYears) {
      const c = municipal.get(y)!.byUf.get(uf);
      if (!c) continue;
      push(rec.municipal_turnout, y, turnoutPct(c));
      (rec.counts[y] ??= {}).municipal = c;
    }
    states.push(rec);
  }

  const zip_urls: Record<string, string> = {};
  for (const y of [...new Set([...pYears, ...mYears])].sort()) zip_urls[y] = tseDetalheZipUrl(y);

  return {
    source_name: TSE_SOURCE_NAME,
    retrieved_at: retrievedAt,
    license: "CC-BY (CKAN license_id cc-by, resultados-<YEAR>) · atribución TSE",
    presidential_years: pYears,
    municipal_years: mYears,
    zip_urls,
    national: nat,
    states,
  };
}

async function loadMember(year: number, suffix: string): Promise<Record<string, string>[] | null> {
  const ab = await fetchBuffer(tseDetalheZipUrl(year), { retries: 2, timeoutMs: 240_000 });
  if (!ab) { console.warn(`  [tse] ${year}: zip fetch failed`); return null; }
  const member = `detalhe_votacao_munzona_${year}_${suffix}.csv`;
  const csv = unzipFindCsv(Buffer.from(ab), (n) => n === member);
  if (!csv) { console.warn(`  [tse] ${year}: member ${member} missing`); return null; }
  return parseSemicolonCsv(new TextDecoder("latin1").decode(csv));
}

/** Live fetch. Never throws; a failed edition is left out and logged. */
export async function fetchTseSnapshot(now = new Date()): Promise<TseSnapshot | null> {
  const pres = new Map<number, TseAggregate>();
  const muni = new Map<number, TseAggregate>();
  for (const y of TSE_PRESIDENTIAL_YEARS) {
    const rows = await loadMember(y, "BR");
    if (!rows) continue;
    const agg = aggregateDetalhe(rows, { cargo: "Presidente", turno: 1 });
    if (agg.byUf.size < 27) console.warn(`  [tse] ${y} presidential: only ${agg.byUf.size} UFs`);
    if (agg.skipped) console.warn(`  [tse] ${y} presidential: ${agg.skipped} rows with unparseable counts skipped`);
    if (agg.byUf.size) pres.set(y, agg);
  }
  for (const y of TSE_MUNICIPAL_YEARS) {
    const rows = await loadMember(y, "BRASIL");
    if (!rows) continue;
    const agg = aggregateDetalhe(rows, { cargo: "Prefeito", turno: 1 });
    if (agg.skipped) console.warn(`  [tse] ${y} municipal: ${agg.skipped} rows with unparseable counts skipped`);
    if (agg.byUf.size) muni.set(y, agg);
  }
  if (!pres.size) return null;
  return buildSnapshot(pres, muni, now.toISOString().slice(0, 10));
}

// ── adm1_series cell + citation (pure; written by scripts/bake-adm1-tse.ts) ──

export const TSE_PARAMETER = "gobernanza-democratica";
export const TSE_CITATION_PREFIX = "tse-br-";

export function tseCitationId(slug: string, lastYear: number): string {
  return `${TSE_CITATION_PREFIX}turnout-bra-${slug}-${lastYear}`;
}

function cagr(a: number, b: number, yrs: number): number {
  if (yrs <= 0 || a <= 0) return 0;
  return Math.round((Math.pow(b / a, 1 / yrs) - 1) * 1000) / 10;
}

/**
 * One series cell per UF. Primary metric = presidential 1st-round turnout
 * (comparable office across 2002-2022). Blank+null share and municipal
 * (Prefeito) turnout ride in `detail[]` as separate, labelled series: the
 * offices differ, so they are never spliced into the primary series.
 * Returns null when the UF has < 2 presidential points (no imputation).
 */
export function buildTseCell(snap: TseSnapshot, st: TseStateRecord) {
  const s = st.presidential_turnout;
  if (s.length < 2) return null;
  const natBy = new Map(snap.national.presidential_turnout.map((p) => [p.year, p.value]));
  const national_series: Pt[] = [];
  const delta_series: Pt[] = [];
  for (const p of s) {
    const nv = natBy.get(p.year);
    if (nv == null || nv <= 0) continue;
    national_series.push({ year: p.year, value: nv });
    delta_series.push({ year: p.year, value: Math.round(((p.value - nv) / nv) * 1000) / 10 });
  }
  const first = s[0]!, last = s[s.length - 1]!;
  const detail: Array<{ col: string; label_es: string; unit: string; series: Pt[]; source_url: string }> = [];
  const bn = st.presidential_blank_null;
  if (bn.length >= 2) {
    detail.push({
      col: "tse_blank_null_share",
      label_es: "Votos blancos y nulos, 1ª vuelta presidencial (% de los votantes)",
      unit: "%",
      series: bn,
      source_url: tseDetalheRecordUrl(bn[bn.length - 1]!.year),
    });
  }
  const mt = st.municipal_turnout;
  if (mt.length >= 2) {
    detail.push({
      col: "tse_turnout_municipal_r1",
      label_es: "Participación electoral, 1ª vuelta municipal para prefecto (% del electorado apto)",
      unit: "%",
      series: mt,
      source_url: tseDetalheRecordUrl(mt[mt.length - 1]!.year),
    });
  }
  const muniNote = mt.length
    ? ` Detalle: participación municipal (prefecto) ${mt.map((p) => p.year).join(", ")}.`
    : " Sin elección municipal de prefecto (el Distrito Federal no elige alcalde).";
  return {
    parameter: TSE_PARAMETER,
    geography_iso: "BRA",
    state_slug: st.slug,
    state_name: st.name,
    metric_label_es: "Participación electoral, 1ª vuelta presidencial (% del electorado apto)",
    unit: "%",
    source: snap.source_name,
    source_url: tseDetalheRecordUrl(last.year),
    citation_id: tseCitationId(st.slug, last.year),
    coverage: "official" as const,
    confidence: "high" as const,
    first_year: first.year,
    last_year: last.year,
    state_first: first.value,
    state_last: last.value,
    state_cagr_pct: cagr(first.value, last.value, last.year - first.year),
    national_first: national_series[0]?.value ?? null,
    national_last: national_series[national_series.length - 1]?.value ?? null,
    national_series,
    state_series: s,
    delta_series,
    detail,
    notes_es:
      `Comparecimiento / electores aptos, 1ª vuelta presidencial, ${st.name} (UF ${st.uf}), ` +
      `${first.year}-${last.year}; suma de filas municipio x zona del archivo detalhe_votacao_munzona_<año>_BR.csv del TSE. ` +
      `El promedio nacional incluye el voto en el exterior (ZZ), igual que la cifra oficial del TSE.` + muniNote,
    provenance: "cited" as const,
    vintage_year: last.year,
  };
}

export function buildTseCitation(snap: TseSnapshot, st: TseStateRecord) {
  const s = st.presidential_turnout;
  if (s.length < 2) return null;
  const last = s[s.length - 1]!;
  return {
    id: tseCitationId(st.slug, last.year),
    source: snap.source_name,
    title:
      `Participación electoral, 1ª vuelta presidencial (Voter turnout, presidential 1st round) · ` +
      `${st.name}, Brasil, ${s[0]!.year}-${last.year}`,
    url: tseDetalheRecordUrl(last.year),
    retrieved_at: `${snap.retrieved_at}T12:00:00.000Z`,
    year: last.year,
    note:
      "Detalhe da apuração por município e zona (CC-BY, TSE). Archivos: " +
      snap.presidential_years.map((y) => tseDetalheZipUrl(y)).join(" · "),
  };
}
