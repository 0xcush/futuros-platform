/**
 * pncp-bra.ts · Brazil PNCP (Portal Nacional de Contratações Públicas)
 * procurement aggregates, per UF x calendar year.
 *
 * Destination: adm1_series (Brazil-only source, 27 UFs, so it can never pass
 * the 8-country country_series floor). Cells land in
 *   public/data/parameter-cache-adm1-series/gobernanza-democratica__BRA__<slug>.json
 * via scripts/bake-adm1-pncp-bra.ts, which reads the committed aggregate
 * snapshot scripts/sources/gap/wave-h/data/pncp-bra-pregao-uf.json.
 *
 * Metric: number of Pregão Eletrônico procurement processes (modalidade 6)
 * published in PNCP by public bodies located in each UF, per calendar year.
 * Counts come from the `totalRegistros` field of the keyless consulta API
 * (one annual call per UF x year, sequential and throttled because PNCP
 * rate-limits bursts; no record-level data is stored, aggregates only).
 *
 * Honesty rules:
 *   - A UF-year comes from the annual query; if that fails, from 12 monthly
 *     queries, and is dropped when any month is still unknown. No imputation,
 *     no interpolation.
 *   - Only complete calendar years are emitted (the current year is partial).
 *   - Series start at 2024: Lei 14.133/2021 became mandatory for every public
 *     body on 2024-01-01, so earlier years undercount municipalities and are a
 *     coverage artefact, not a procurement trend.
 *   - The national anchor is the sum of the 27 UF counts (same computation),
 *     and is only emitted for a year where all 27 UFs are complete. The
 *     uf-less national count is recorded alongside as a reconciliation check.
 *
 * Why counts and not values: `valorTotalEstimado` carries very large outliers
 * from price-registration (SRP) processes, and value aggregates need full
 * paging (roughly 3M contracts/year). Counts cost one call per cell.
 *
 * License: Brazilian federal open data (Lei 14.133/2021 art. 174, LAI
 * 12.527/2011, Decreto 8.777/2016). Aggregates redistributed with attribution.
 */

export const PNCP_CONSULTA_URL = "https://pncp.gov.br/api/consulta/v1/contratacoes/publicacao";
export const PNCP_SWAGGER_URL = "https://pncp.gov.br/api/consulta/swagger-ui/index.html";
export const PNCP_BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0 Safari/537.36";

/** PNCP modalidade code for Pregão Eletrônico. */
export const MODALIDADE_PREGAO_ELETRONICO = 6;
/** First year with mandatory PNCP publication for every public body. */
export const PNCP_FIRST_YEAR = 2024;

export const PNCP_INDICATOR = {
  id: "pncp_bra_pregao_count_uf",
  parameter: "gobernanza-democratica",
  label_es: "Procesos de pregón electrónico publicados en PNCP",
  label_en: "Electronic reverse-auction (pregão) processes published in PNCP",
  label_pt: "Processos de pregão eletrônico publicados no PNCP",
  unit: "procesos/año",
  source_name: "PNCP · Portal Nacional de Contratações Públicas (Brasil)",
  citation_prefix: "pncp-bra-pregao",
} as const;

export interface BraUf {
  uf: string;
  slug: string;
  name: string;
}

/** The 27 Brazilian UFs keyed to the canonical Futuros ADM1 slugs. */
export const BRA_UFS: BraUf[] = [
  { uf: "AC", slug: "acre", name: "Acre" },
  { uf: "AL", slug: "alagoas", name: "Alagoas" },
  { uf: "AP", slug: "amapa", name: "Amapá" },
  { uf: "AM", slug: "amazonas", name: "Amazonas" },
  { uf: "BA", slug: "bahia", name: "Bahia" },
  { uf: "CE", slug: "ceara", name: "Ceará" },
  { uf: "DF", slug: "distrito-federal", name: "Distrito Federal" },
  { uf: "ES", slug: "espirito-santo", name: "Espírito Santo" },
  { uf: "GO", slug: "goias", name: "Goiás" },
  { uf: "MA", slug: "maranhao", name: "Maranhão" },
  { uf: "MT", slug: "mato-grosso", name: "Mato Grosso" },
  { uf: "MS", slug: "mato-grosso-do-sul", name: "Mato Grosso do Sul" },
  { uf: "MG", slug: "minas-gerais", name: "Minas Gerais" },
  { uf: "PA", slug: "para", name: "Pará" },
  { uf: "PB", slug: "paraiba", name: "Paraíba" },
  { uf: "PR", slug: "parana", name: "Paraná" },
  { uf: "PE", slug: "pernambuco", name: "Pernambuco" },
  { uf: "PI", slug: "piaui", name: "Piauí" },
  { uf: "RJ", slug: "rio-de-janeiro", name: "Rio de Janeiro" },
  { uf: "RN", slug: "rio-grande-do-norte", name: "Rio Grande do Norte" },
  { uf: "RS", slug: "rio-grande-do-sul", name: "Rio Grande do Sul" },
  { uf: "RO", slug: "rondonia", name: "Rondônia" },
  { uf: "RR", slug: "roraima", name: "Roraima" },
  { uf: "SC", slug: "santa-catarina", name: "Santa Catarina" },
  { uf: "SP", slug: "sao-paulo", name: "São Paulo" },
  { uf: "SE", slug: "sergipe", name: "Sergipe" },
  { uf: "TO", slug: "tocantins", name: "Tocantins" },
];

const pad2 = (n: number) => String(n).padStart(2, "0");

/** Inclusive yyyymmdd window for one calendar month. */
export function monthWindow(year: number, month: number): { from: string; to: string } {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from: `${year}${pad2(month)}01`, to: `${year}${pad2(month)}${pad2(last)}` };
}

/**
 * Consulta URL whose `totalRegistros` is the count for (uf, window, modalidade).
 * `uf` omitted = national. tamanhoPagina=10 is the API minimum; only the
 * header count is read.
 */
export function pncpCountUrl(opts: {
  from: string;
  to: string;
  uf?: string;
  modalidade?: number;
}): string {
  const q = new URLSearchParams({
    dataInicial: opts.from,
    dataFinal: opts.to,
    codigoModalidadeContratacao: String(opts.modalidade ?? MODALIDADE_PREGAO_ELETRONICO),
  });
  if (opts.uf) q.set("uf", opts.uf);
  q.set("pagina", "1");
  q.set("tamanhoPagina", "10");
  return `${PNCP_CONSULTA_URL}?${q.toString()}`;
}

/**
 * Citation deep link for one UF-year: the exact annual consulta query whose
 * `totalRegistros` reproduces the published count.
 */
export function pncpUfYearUrl(uf: string, year: number): string {
  return pncpCountUrl({ from: `${year}0101`, to: `${year}1231`, uf });
}

/**
 * Parse a consulta response into a count. HTTP 204 (empty body) is the API's
 * documented "no records" reply and counts as 0; anything else malformed is
 * null (unknown), never 0.
 */
export function parsePncpTotal(status: number, body: string): number | null {
  if (status === 204) return 0;
  if (status !== 200) return null;
  if (body.trim() === "") return null;
  try {
    const j = JSON.parse(body) as { totalRegistros?: unknown };
    const t = j.totalRegistros;
    if (typeof t !== "number" || !Number.isInteger(t) || t < 0) return null;
    return t;
  } catch {
    return null;
  }
}

/** Sum 12 monthly counts; any missing month makes the year unknown (null). */
export function sumCompleteYear(months: Array<number | null>): number | null {
  if (months.length !== 12) return null;
  let s = 0;
  for (const m of months) {
    if (m == null) return null;
    s += m;
  }
  return s;
}

/** Complete calendar years available as of `now` (current year excluded). */
export function completeYears(now: Date, first = PNCP_FIRST_YEAR): number[] {
  const out: number[] = [];
  for (let y = first; y < now.getUTCFullYear(); y++) out.push(y);
  return out;
}

export interface PncpSnapshot {
  indicator_id: string;
  modalidade: number;
  label_es: string;
  unit: string;
  source_name: string;
  retrieved_at: string; // YYYY-MM-DD
  years: number[];
  /** Sum of the 27 UF counts, only for years where all 27 are complete. */
  national_series: Array<{ year: number; value: number }>;
  /** uf-less national count per year (reconciliation check only). */
  national_unfiltered: Array<{ year: number; value: number }>;
  entities: Array<{ uf: string; slug: string; name: string; series: Array<{ year: number; value: number }> }>;
}

/** True when the body is PNCP's HTML "Limite de requisições excedido" page. */
export function isRateLimited(status: number, body: string): boolean {
  return status === 429 || /Limite de requisi/i.test(body);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Throttled sequential fetcher. PNCP rate-limits bursts (HTML "Limite de
 * requisições excedido" page); a limited reply triggers a long cool-down and a
 * retry, never a zero.
 */
export function makePncpFetcher(opts: { minIntervalMs?: number; timeoutMs?: number; retries?: number; log?: (s: string) => void } = {}) {
  const minInterval = opts.minIntervalMs ?? 1500;
  const timeoutMs = opts.timeoutMs ?? 60_000;
  const retries = opts.retries ?? 4;
  const log = opts.log ?? (() => {});
  let last = 0;
  return async function fetchCount(url: string): Promise<number | null> {
    for (let attempt = 0; attempt <= retries; attempt++) {
      const wait = last + minInterval - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      try {
        const res = await fetch(url, {
          headers: { Accept: "application/json", "User-Agent": PNCP_BROWSER_UA },
          signal: AbortSignal.timeout(timeoutMs),
        });
        const body = await res.text();
        if (isRateLimited(res.status, body)) {
          log(`  rate-limited; cooling down ${30 * (attempt + 1)}s`);
          await sleep(30_000 * (attempt + 1));
          continue;
        }
        const n = parsePncpTotal(res.status, body);
        if (n != null) return n;
      } catch {
        // timeout / network: retry
      }
      await sleep(3000 * (attempt + 1));
    }
    return null;
  };
}

/**
 * Count for one (uf, year): the annual query first (1 call); if it fails
 * (the API times out on large windows under load), sum 12 monthly queries,
 * dropping the year if any month is still unknown.
 */
export async function fetchUfYear(
  fetchCount: (url: string) => Promise<number | null>,
  uf: string | undefined,
  year: number,
): Promise<{ value: number | null; method: "annual" | "monthly" }> {
  const annual = await fetchCount(pncpCountUrl({ from: `${year}0101`, to: `${year}1231`, uf }));
  if (annual != null) return { value: annual, method: "annual" };
  const months: Array<number | null> = [];
  for (let m = 1; m <= 12; m++) {
    const w = monthWindow(year, m);
    const n = await fetchCount(pncpCountUrl({ from: w.from, to: w.to, uf }));
    months.push(n);
    if (n == null) break;
  }
  while (months.length < 12) months.push(null);
  return { value: sumCompleteYear(months), method: "monthly" };
}

/**
 * Live fetch: one annual call per (UF, year) plus one uf-less call per year,
 * sequential and throttled. Never throws; failed cells simply drop out.
 */
export async function fetchPncpSnapshot(opts: {
  years: number[];
  ufs?: BraUf[];
  minIntervalMs?: number;
  now?: Date;
  log?: (s: string) => void;
}): Promise<PncpSnapshot> {
  const ufs = opts.ufs ?? BRA_UFS;
  const log = opts.log ?? (() => {});
  const fetchCount = makePncpFetcher({ minIntervalMs: opts.minIntervalMs, log });

  const entities: PncpSnapshot["entities"] = [];
  for (const u of ufs) {
    const series: Array<{ year: number; value: number }> = [];
    for (const year of opts.years) {
      const r = await fetchUfYear(fetchCount, u.uf, year);
      if (r.value == null) log(`  WARN no count for ${u.uf} ${year} (dropped)`);
      else series.push({ year, value: r.value });
    }
    log(`  ${u.uf}: ${series.map((p) => `${p.year}=${p.value}`).join(" ")}`);
    entities.push({ uf: u.uf, slug: u.slug, name: u.name, series });
  }
  const national_series = nationalFromEntities(entities, opts.years, ufs.length);
  const national_unfiltered: Array<{ year: number; value: number }> = [];
  for (const year of opts.years) {
    const r = await fetchUfYear(fetchCount, undefined, year);
    if (r.value != null) national_unfiltered.push({ year, value: r.value });
  }

  return {
    indicator_id: PNCP_INDICATOR.id,
    modalidade: MODALIDADE_PREGAO_ELETRONICO,
    label_es: PNCP_INDICATOR.label_es,
    unit: PNCP_INDICATOR.unit,
    source_name: PNCP_INDICATOR.source_name,
    retrieved_at: (opts.now ?? new Date()).toISOString().slice(0, 10),
    years: opts.years,
    national_series,
    national_unfiltered,
    entities,
  };
}

/** National anchor = sum of UF counts, only for years complete in every UF. */
export function nationalFromEntities(
  entities: Array<{ series: Array<{ year: number; value: number }> }>,
  years: number[],
  expectedUfs = 27,
): Array<{ year: number; value: number }> {
  const out: Array<{ year: number; value: number }> = [];
  for (const year of years) {
    const vals = entities.map((e) => e.series.find((p) => p.year === year)?.value);
    if (entities.length !== expectedUfs || vals.some((v) => v == null)) continue;
    out.push({ year, value: vals.reduce<number>((a, b) => a + (b as number), 0) });
  }
  return out;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

function cagr(a: number, b: number, yrs: number): number {
  if (yrs <= 0 || a <= 0) return 0;
  return round1((Math.pow(b / a, 1 / yrs) - 1) * 100);
}

export function pncpCitationId(slug: string, year: number): string {
  return `${PNCP_INDICATOR.citation_prefix}-${slug}-${year}`;
}

export interface PncpSeriesCell {
  parameter: string;
  geography_iso: "BRA";
  state_slug: string;
  state_name: string;
  metric_label_es: string;
  unit: string;
  source: string;
  source_url: string;
  citation_id: string;
  coverage: "official";
  confidence: "high";
  first_year: number;
  last_year: number;
  state_first: number;
  state_last: number;
  state_cagr_pct: number;
  national_first: number | null;
  national_last: number | null;
  national_series: Array<{ year: number; value: number }>;
  state_series: Array<{ year: number; value: number }>;
  delta_series: Array<{ year: number; value: number }>;
  detail: unknown[];
  notes_es: string;
  provenance: "cited";
  vintage_year: number;
}

export interface PncpCitation {
  id: string;
  source: string;
  title: string;
  url: string;
  retrieved_at: string;
  year: number;
  note: string;
}

/**
 * Pure: snapshot -> adm1 series cells + citations. A UF with fewer than 2
 * complete years is skipped (the series layer requires >= 2 points).
 * delta_series = UF share of the national total (%), since a raw count vs a
 * national total has no meaningful "gap" reading.
 */
export function buildPncpCells(snap: PncpSnapshot): { cells: PncpSeriesCell[]; citations: PncpCitation[] } {
  const nat = new Map(snap.national_series.map((p) => [p.year, p.value]));
  const cells: PncpSeriesCell[] = [];
  const citations: PncpCitation[] = [];
  for (const e of snap.entities) {
    const state = [...e.series].sort((a, b) => a.year - b.year);
    if (state.length < 2) continue;
    const national = state
      .filter((p) => nat.has(p.year))
      .map((p) => ({ year: p.year, value: nat.get(p.year)! }));
    const delta = state
      .filter((p) => (nat.get(p.year) ?? 0) > 0)
      .map((p) => ({ year: p.year, value: round1((p.value / nat.get(p.year)!) * 100) }));
    const first = state[0]!;
    const last = state[state.length - 1]!;
    const citation_id = pncpCitationId(e.slug, last.year);
    const url = pncpUfYearUrl(e.uf, last.year);
    cells.push({
      parameter: PNCP_INDICATOR.parameter,
      geography_iso: "BRA",
      state_slug: e.slug,
      state_name: e.name,
      metric_label_es: snap.label_es,
      unit: snap.unit,
      source: snap.source_name,
      source_url: url,
      citation_id,
      coverage: "official",
      confidence: "high",
      first_year: first.year,
      last_year: last.year,
      state_first: first.value,
      state_last: last.value,
      state_cagr_pct: cagr(first.value, last.value, last.year - first.year),
      national_first: national[0]?.value ?? null,
      national_last: national[national.length - 1]?.value ?? null,
      national_series: national,
      state_series: state,
      delta_series: delta,
      detail: [],
      notes_es:
        `${snap.label_es} (modalidad ${snap.modalidade}), órganos públicos con sede en ${e.name} (UF ${e.uf}), ` +
        `serie ${first.year}-${last.year} por fecha de publicación en PNCP. Conteo totalRegistros de la API de consulta (consulta anual por UF; ` +
        `si falla, suma de 12 meses, y un año con algún mes sin respuesta se omite). ` +
        `delta_series = participación de la UF en el total nacional (%). Desde 2024 (Lei 14.133/2021 obligatoria). ` +
        `Consultado ${snap.retrieved_at}.`,
      provenance: "cited",
      vintage_year: last.year,
    });
    citations.push({
      id: citation_id,
      source: snap.source_name,
      title: `${snap.label_es} (${PNCP_INDICATOR.label_en}) · ${e.name}, BRA, ${first.year}-${last.year}`,
      url,
      retrieved_at: `${snap.retrieved_at}T12:00:00.000Z`,
      year: last.year,
      note:
        `Conteo de procesos de pregón electrónico (modalidade ${snap.modalidade}) publicados en PNCP por órganos de ${e.uf}; ` +
        `la URL es la consulta anual exacta cuyo totalRegistros reproduce la cifra ${last.year}.`,
    });
  }
  return { cells, citations };
}
