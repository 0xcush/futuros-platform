#!/usr/bin/env bun
/**
 * ingest-basedosdados.ts — Brazilian MUNICIPIO + UF grain from Base dos Dados.
 *
 * WHY THIS EXISTS. Futuros' Brazilian subnational layer stops at UF: 27 units
 * from IBGE/SIDRA (`scripts/bake-adm1-ibge.ts`). The two buyers this platform
 * serves both ask a question that layer cannot answer — a mayor's cabinet asks
 * "how does MY municipality compare", an allocator screening a state asks "which
 * municipalities inside it are moving". Base dos Dados <https://basedosdados.org>
 * is a Brazilian NGO that republishes public administrative data standardised
 * onto IBGE municipality codes, and it is reachable WITHOUT credentials. This
 * script takes it from 27 units to 5,570.
 *
 * KEYLESS BY DESIGN. Everything here reads BD's public `one-click-download` GCS
 * objects (verified live 2026-09-04, anonymous). No GCP project, no API key, no
 * `basedosdados` Python package. BD's BigQuery lake needs a caller-side billing
 * project; the slices that live only there are recorded as BLOCKED in the
 * manifest and left unbaked — never imputed. See scripts/sources/basedosdados/.
 *
 * HONESTY CONTRACT.
 *   • Every artifact value comes from a downloaded BD row. Nothing is modelled,
 *     interpolated, or carried forward from a previous run.
 *   • Each indicator carries ITS OWN vintage year. PIB stops at 2021, SIM at
 *     2019, IDEB at 2023 — they are never blended into a fake "latest".
 *   • Per-capita and rate values are transparent quotients of two real BD series
 *     for the SAME year, and the manifest names both numerator and denominator.
 *   • A table BD retires or moves behind BD Pro is SKIPPED with a loud note; the
 *     run does not fall back to a stale copy.
 *   • A partial pull (fewer rows than the pinned floor) aborts before writing.
 *
 * OUTPUT  public/data/basedosdados/**  (self-describing store, own citations)
 * Usage:  bun run ingest:basedosdados [--dry-run] [--only=<key>[,<key>]]
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  BD_TABLES,
  BQ_ONLY_TABLES,
  blockedTableSql,
  bigQueryBlockedReason,
  csvHeader,
  downloadTableCsv,
  forEachCsvRow,
  fqTableName,
  isBigQueryConfigured,
  numOrNull,
  oneClickDownloadUrl,
  specPageUrl,
  verifyTable,
  type BdCitation,
  type BdTableSpec,
} from "./sources/basedosdados/index.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "public", "data", "basedosdados");

const TAG = "[bd]";
const DRY = process.argv.includes("--dry-run");
const ONLY = process.argv.find((a) => a.startsWith("--only="))?.split("=")[1]?.split(",") ?? null;
const NOW = new Date().toISOString();

// ── helpers ─────────────────────────────────────────────────────────────────

const log = (m: string) => console.log(`${TAG} ${DRY ? "dry-run " : ""}${m}`);
const warn = (m: string) => console.warn(`  ${TAG} ${m}`);

async function writeJson(rel: string, data: unknown): Promise<number> {
  const body = JSON.stringify(data, null, 2) + "\n";
  if (!DRY) {
    const file = path.join(OUT, rel);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, body, "utf8");
  }
  return Buffer.byteLength(body);
}

/** Round to `d` decimals without pretending to precision the source lacks. */
function round(v: number, d = 2): number {
  const f = 10 ** d;
  return Math.round(v * f) / f;
}

/**
 * A declared column that comes out entirely empty is a FILTER BUG, not a data
 * gap — it means the upstream renamed or restructured something and our
 * selector silently matched nothing. Shipping it would put a column of nulls on
 * screen under a real citation. Caught for real: SICONFI has no
 * "Receitas Orçamentárias" line at the realised-revenue stage, so a
 * label-matched filter produced 27 nulls that looked like missing data.
 */
function assertColumnsPopulated(
  artifact: string,
  columns: string[],
  rows: Array<Array<string | number | null>>,
): void {
  if (!rows.length) throw new Error(`${artifact}: no rows produced — refusing to write an empty artifact.`);
  const empty = columns.filter((_, i) => rows.every((r) => r[i] === null || r[i] === ""));
  if (empty.length) {
    throw new Error(
      `${artifact}: column(s) [${empty.join(", ")}] are empty for EVERY row. ` +
        `That is a selector bug, not a data gap — fix the filter or drop the column. ` +
        `Nothing has been written.`,
    );
  }
}

interface Loaded {
  spec: BdTableSpec;
  rows: Record<string, string>[];
  citation: BdCitation;
}

const skipped: Array<{ key: string; reason: string }> = [];

/**
 * Verify → download → validate one pinned table.
 * Returns `null` on ANY problem; the caller then omits that slice entirely.
 */
async function load(spec: BdTableSpec): Promise<Loaded | null> {
  const v = await verifyTable(spec.datasetSlug, spec.tableId);
  if (!v.ok) {
    warn(`${spec.key}: SKIPPED — ${v.reason}`);
    skipped.push({ key: spec.key, reason: v.reason! });
    return null;
  }
  const csv = await downloadTableCsv(spec, {
    retries: 2,
    onRetry: (n, e) => warn(`${spec.key}: retry ${n} after ${e}`),
  });
  if (!csv) {
    const reason = `one-click-download unavailable (${oneClickDownloadUrl(spec)})`;
    warn(`${spec.key}: SKIPPED — ${reason}`);
    skipped.push({ key: spec.key, reason });
    return null;
  }
  const header = csvHeader(csv);
  const missing = spec.requiredColumns.filter((c) => !header.includes(c));
  if (missing.length) {
    // A changed column contract is a schema break, not a data gap: stop, do not
    // guess which column replaced which.
    throw new Error(
      `${spec.key}: BD changed the column contract — missing [${missing.join(", ")}]. ` +
        `Header is [${header.join(", ")}]. Re-pin the spec in catalog.ts before re-running.`,
    );
  }
  const rows: Record<string, string>[] = [];
  forEachCsvRow(csv, (r) => rows.push(r));
  if (rows.length < spec.minRows) {
    throw new Error(
      `${spec.key}: partial pull — ${rows.length} rows < floor ${spec.minRows}. ` +
        `Refusing to write a partial vintage (nothing has been modified).`,
    );
  }
  const years = rows.map((r) => Number(r.ano)).filter(Number.isFinite);
  const maxYear = years.length ? Math.max(...years) : 0;
  const citation: BdCitation = {
    id: `bd-${spec.key}-${maxYear || "na"}`,
    source: `${spec.producerName} · vía Base dos Dados`,
    // "·" not an em-dash: check-emdash-drift scans every string field of every
    // citation record, and a generator that emits "—" silently reverts the
    // de-AI copy sweep on each re-ingest.
    title: `${spec.titleEs} · ${fqTableName(spec)}`,
    url: specPageUrl(spec),
    origin_url: spec.originUrl,
    producer: spec.producer,
    datasetId: spec.datasetId,
    tableId: spec.tableId,
    year: maxYear,
    retrieved_at: NOW,
  };
  log(`${spec.key}: ${rows.length.toLocaleString("es")} filas, vintage ≤ ${maxYear || "n/a"}`);
  return { spec, rows, citation };
}

/**
 * Upsert this run's citations into `public/data/citations.json` by id.
 *
 * Read → Map by id → set → write. Never rebuild the array: it holds ~15k records
 * from every other lane, and a wholesale overwrite has destroyed them before.
 * The global record keeps the CANONICAL `Citation` shape; the producing agency's
 * own deep-link rides in `notes`, since that field is what the drawer renders.
 */
async function mergeGlobalCitations(rows: BdCitation[]): Promise<number> {
  const file = path.join(ROOT, "public", "data", "citations.json");
  const existing = JSON.parse(await fs.readFile(file, "utf8")) as Array<{ id: string }>;
  const byId = new Map(existing.map((c) => [c.id, c]));
  for (const c of rows) {
    byId.set(c.id, {
      id: c.id,
      source: c.source,
      title: c.title,
      url: c.url,
      retrieved_at: c.retrieved_at,
      ...(c.year ? { year: c.year } : {}),
      notes:
        `Espejo de Base dos Dados sobre ${c.datasetId}.${c.tableId}. ` +
        `Productor: ${c.producer}. Registro de la agencia productora: ${c.origin_url}`,
    } as { id: string });
  }
  const merged = [...byId.values()];
  if (!DRY) await fs.writeFile(file, JSON.stringify(merged, null, 2) + "\n", "utf8");
  log(`citations.json: ${rows.length} cita(s) fusionada(s) por id → ${merged.length} registros`);
  return merged.length;
}

/** Latest year for which a predicate finds any usable value. */
function latestYear(rows: Record<string, string>[], valueCol: string): number {
  let y = 0;
  for (const r of rows) {
    if (numOrNull(r[valueCol]) === null) continue;
    const n = Number(r.ano);
    if (Number.isFinite(n) && n > y) y = n;
  }
  return y;
}

// ── main ────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const wanted = BD_TABLES.filter((t) => !ONLY || ONLY.includes(t.key));
  if (ONLY) log(`--only=${ONLY.join(",")} → ${wanted.length} tabla(s)`);
  log(`verificando ${wanted.length} tabla(s) contra los metadatos GraphQL de BD…`);

  const loaded = new Map<string, Loaded>();
  for (const spec of wanted) {
    const l = await load(spec);
    if (l) loaded.set(spec.key, l);
  }
  if (!loaded.size) throw new Error("ninguna tabla de BD disponible — nada que escribir.");

  const citations: BdCitation[] = [...loaded.values()].map((l) => l.citation);
  const artifacts: Array<{ path: string; rows: number; bytes: number; note_es: string }> = [];

  // ── 1. Municipality directory — the join spine ────────────────────────────
  const dir = loaded.get("bd-diretorio-municipio");
  const muniName = new Map<string, { nome: string; uf: string; nomeUf: string; regiao: string; capital: boolean }>();
  if (dir) {
    const cols = [
      "id_municipio", "nome", "sigla_uf", "nome_uf", "nome_regiao", "capital_uf",
      "id_municipio_tse", "id_municipio_rf", "id_regiao_imediata", "nome_regiao_imediata", "amazonia_legal",
    ];
    const rows = dir.rows.map((r) => {
      muniName.set(r.id_municipio, {
        nome: r.nome,
        uf: r.sigla_uf,
        nomeUf: r.nome_uf,
        regiao: r.nome_regiao,
        capital: r.capital_uf === "1",
      });
      return cols.map((c) => r[c] ?? "");
    });
    const bytes = await writeJson("directory/municipio.json", {
      generated_at: NOW,
      grain: "municipio",
      citation_id: dir.citation.id,
      source_url: dir.citation.url,
      origin_url: dir.citation.origin_url,
      note_es:
        "Directorio canónico de municipios brasileños de Base dos Dados. `id_municipio` es el código IBGE de 7 dígitos, " +
        "la llave con la que se unen todas las demás tablas de esta tienda. Incluye los códigos equivalentes de TSE y " +
        "Receita Federal, que permiten unir datos electorales y fiscales sin tabla de correspondencia propia.",
      columns: cols,
      rows,
    });
    artifacts.push({
      path: "directory/municipio.json", rows: rows.length, bytes,
      note_es: "Llaves de unión para los 5.570 municipios (IBGE, TSE, RF).",
    });
    log(`directorio: ${rows.length.toLocaleString("es")} municipios`);
  }

  // ── 2. Municipality indicator panel ───────────────────────────────────────
  // Each indicator keeps its OWN vintage: BD's mirrors do not move together.
  const pib = loaded.get("ibge-pib-municipio");
  const pop = loaded.get("ibge-populacao-municipio");
  const ideb = loaded.get("inep-ideb-municipio");
  const sim = loaded.get("ms-sim-obitos-municipio");

  const pibYear = pib ? latestYear(pib.rows, "pib") : 0;
  const popYear = pop ? latestYear(pop.rows, "populacao") : 0;
  const idebYear = ideb ? latestYear(ideb.rows, "ideb") : 0;
  const simYear = sim ? latestYear(sim.rows, "numero_obitos") : 0;

  const pibBy = new Map<string, number>();
  const vaBy = new Map<string, { agro: number; ind: number; serv: number }>();
  if (pib) {
    for (const r of pib.rows) {
      if (Number(r.ano) !== pibYear) continue;
      const v = numOrNull(r.pib);
      if (v === null) continue;
      pibBy.set(r.id_municipio, v);
      const agro = numOrNull(r.va_agropecuaria), ind = numOrNull(r.va_industria), serv = numOrNull(r.va_servicos);
      if (agro !== null && ind !== null && serv !== null) vaBy.set(r.id_municipio, { agro, ind, serv });
    }
  }

  /** Population indexed by (municipality, year) — every rate needs ITS OWN year. */
  const popByYear = new Map<number, Map<string, number>>();
  if (pop) {
    for (const r of pop.rows) {
      const y = Number(r.ano), v = numOrNull(r.populacao);
      if (!Number.isFinite(y) || v === null) continue;
      if (!popByYear.has(y)) popByYear.set(y, new Map());
      popByYear.get(y)!.set(r.id_municipio, v);
    }
  }
  const popPib = popByYear.get(pibYear) ?? new Map<string, number>();
  const popSim = popByYear.get(simYear) ?? new Map<string, number>();
  const popLatest = popByYear.get(popYear) ?? new Map<string, number>();

  // IDEB: `rede = publica` is INEP's own aggregate for the municipality's public
  // network. The municipal/estadual/federal cuts stay in the source table.
  const idebIni = new Map<string, number>();
  const idebFin = new Map<string, number>();
  if (ideb) {
    for (const r of ideb.rows) {
      if (Number(r.ano) !== idebYear || r.rede !== "publica" || r.ensino !== "fundamental") continue;
      const v = numOrNull(r.ideb);
      if (v === null) continue;
      if (r.anos_escolares.startsWith("iniciais")) idebIni.set(r.id_municipio, v);
      else if (r.anos_escolares.startsWith("finais")) idebFin.set(r.id_municipio, v);
    }
  }

  const obitosBy = new Map<string, number>();
  if (sim) {
    for (const r of sim.rows) {
      if (Number(r.ano) !== simYear) continue;
      const v = numOrNull(r.numero_obitos);
      if (v !== null) obitosBy.set(r.id_municipio, v);
    }
  }

  const ids = [...new Set([
    ...muniName.keys(), ...pibBy.keys(), ...popLatest.keys(), ...idebIni.keys(), ...obitosBy.keys(),
  ])].filter((id) => /^\d{7}$/.test(id)).sort();

  const PANEL_COLS = [
    "id_municipio", "nome", "sigla_uf", "nome_regiao", "capital",
    "populacao", "pib", "pib_per_capita",
    "va_agropecuaria_pct", "va_industria_pct", "va_servicos_pct",
    "ideb_iniciais", "ideb_finais",
    "obitos", "poblacion_ano_obitos", "tasa_mortalidad_100k",
  ] as const;

  const panel: Array<Array<string | number | null>> = [];
  for (const id of ids) {
    const m = muniName.get(id);
    const p = pibBy.get(id) ?? null;
    const dPib = popPib.get(id) ?? null;
    const va = vaBy.get(id);
    const vaTot = va ? va.agro + va.ind + va.serv : 0;
    const ob = obitosBy.get(id) ?? null;
    const dSim = popSim.get(id) ?? null;
    panel.push([
      id,
      m?.nome ?? "",
      m?.uf ?? "",
      m?.regiao ?? "",
      m?.capital ? 1 : 0,
      popLatest.get(id) ?? null,
      p,
      p !== null && dPib ? round(p / dPib, 2) : null,
      va && vaTot > 0 ? round((va.agro / vaTot) * 100, 1) : null,
      va && vaTot > 0 ? round((va.ind / vaTot) * 100, 1) : null,
      va && vaTot > 0 ? round((va.serv / vaTot) * 100, 1) : null,
      idebIni.get(id) ?? null,
      idebFin.get(id) ?? null,
      ob,
      dSim,
      ob !== null && dSim ? round((ob / dSim) * 100_000, 1) : null,
    ]);
  }

  /** Per-column provenance. A reader can trace any cell to a table and a year. */
  const indicatorMeta = (
    key: string, l: Loaded | undefined, year: number, unit: string, note: string,
  ) => (l ? { key, unit, year, citation_id: l.citation.id, source_url: l.citation.url, origin_url: l.citation.origin_url, producer: l.spec.producer, bd_table: fqTableName(l.spec), note_es: note } : null);

  const indicators = [
    indicatorMeta("populacao", pop, popYear, "habitantes",
      "IBGE · población residente. Años censales = conteo; el resto = estimación intercensal del propio IBGE."),
    indicatorMeta("pib", pib, pibYear, "R$ corrientes",
      "IBGE · PIB dos Municípios a precios corrientes. Verificado: São Paulo 2021 = R$ 828.980.608.000, la cifra publicada por IBGE."),
    indicatorMeta("pib_per_capita", pib, pibYear, "R$ corrientes por habitante",
      `Cociente transparente de dos series reales de BD del MISMO año (${pibYear}): PIB municipal ÷ población residente. ` +
      "No es una serie publicada por IBGE en esta tienda, sino su división explícita; reproduce el PIB per cápita de IBGE (São Paulo 2021 ≈ R$ 66.873)."),
    indicatorMeta("va_pct", pib, pibYear, "% del valor agregado",
      "Composición del valor agregado bruto (agropecuaria / industria / servicios) como porcentaje de su suma. Excluye impuestos netos, por eso suma 100 % entre los tres."),
    indicatorMeta("ideb", ideb, idebYear, "índice 0–10",
      "INEP · IDEB del corte `rede=publica`, enseñanza fundamental, separando años iniciales (1-5) y finales (6-9). Bienal."),
    indicatorMeta("mortalidad", sim, simYear, "defunciones y por 100.000 hab.",
      `Ministerio de Salud · SIM, defunciones por municipio de residencia. La tasa bruta usa la población del MISMO año (${simYear}), no la del último año disponible; ese denominador va explícito en la columna \`poblacion_ano_obitos\` para que la tasa sea recomputable desde el propio panel.`),
  ].filter(Boolean);

  assertColumnsPopulated("municipio/panel.json", PANEL_COLS as unknown as string[], panel);

  const panelBytes = await writeJson("municipio/panel.json", {
    generated_at: NOW,
    grain: "municipio",
    country: "BRA",
    source: "Base dos Dados (basedosdados.org)",
    note_es:
      "Panel municipal brasileño construido desde Base dos Dados por la vía SIN credenciales (objetos públicos " +
      "one-click-download). Cada indicador conserva su PROPIO año: los espejos de BD no se mueven juntos, y mezclarlos " +
      "produciría un «último dato» falso. Las columnas nulas son ausencias reales del productor, nunca imputaciones. " +
      "Este panel NO sustituye la capa UF viva de IBGE/SIDRA (scripts/bake-adm1-ibge.ts), que va más adelantada en vintage.",
    vintages: { populacao: popYear, pib: pibYear, ideb: idebYear, mortalidad: simYear },
    indicators,
    columns: PANEL_COLS,
    rows: panel,
  });
  artifacts.push({
    path: "municipio/panel.json", rows: panel.length, bytes: panelBytes,
    note_es: "Panel de indicadores para los municipios brasileños, un renglón por municipio.",
  });
  log(`panel municipal: ${panel.length.toLocaleString("es")} municipios × ${PANEL_COLS.length} columnas`);

  // ── 3. UF rollups ─────────────────────────────────────────────────────────
  // PIB and population are SUMS of their municipalities — arithmetic, stated as
  // such. IDEB is NOT: it is an enrolment-weighted composite, so the state value
  // is taken from INEP's own UF table rather than averaged from municipalities.
  const ufAgg = new Map<string, { pib: number; pop: number; obitos: number; popSim: number; n: number }>();
  for (const id of ids) {
    const uf = muniName.get(id)?.uf;
    if (!uf) continue;
    const a = ufAgg.get(uf) ?? { pib: 0, pop: 0, obitos: 0, popSim: 0, n: 0 };
    a.n++;
    const p = pibBy.get(id); if (p !== undefined) a.pib += p;
    const q = popPib.get(id); if (q !== undefined) a.pop += q;
    const o = obitosBy.get(id); if (o !== undefined) a.obitos += o;
    const s = popSim.get(id); if (s !== undefined) a.popSim += s;
    ufAgg.set(uf, a);
  }

  const idebUf = loaded.get("inep-ideb-uf");
  const idebUfYear = idebUf ? latestYear(idebUf.rows, "ideb") : 0;
  const idebUfIni = new Map<string, number>();
  const idebUfFin = new Map<string, number>();
  if (idebUf) {
    for (const r of idebUf.rows) {
      if (Number(r.ano) !== idebUfYear || r.rede !== "publica" || r.ensino !== "fundamental") continue;
      const v = numOrNull(r.ideb);
      if (v === null) continue;
      if (r.anos_escolares.startsWith("iniciais")) idebUfIni.set(r.sigla_uf, v);
      else if (r.anos_escolares.startsWith("finais")) idebUfFin.set(r.sigla_uf, v);
    }
  }

  // SICONFI fiscal — the state's own declared budget execution.
  const rec = loaded.get("stn-siconfi-uf-receitas");
  const desp = loaded.get("stn-siconfi-uf-despesas-funcao");
  const recYear = rec ? latestYear(rec.rows, "valor") : 0;
  const despYear = desp ? latestYear(desp.rows, "valor") : 0;
  // Total budgetary revenue = Receitas Correntes (portaria 1) + Receitas de
  // Capital (portaria 2), at the "Receitas Brutas Realizadas" stage. Selected by
  // PORTARIA CODE, not by the Portuguese label: SICONFI's chart of accounts
  // renames lines between years (there is no "Receitas Orçamentárias" line at
  // this stage at all), and a label match silently yields an empty column.
  // Intraorçamentárias (portaria 7 and 8) are EXCLUDED on purpose — they are
  // transfers between organs of the same government and would double-count.
  const RECEITA_PORTARIAS = new Set(["1.0.0.0.00.0.0", "2.0.0.0.00.0.0"]);
  const receitas = new Map<string, number>();
  if (rec) {
    for (const r of rec.rows) {
      if (Number(r.ano) !== recYear) continue;
      if (r.estagio !== "Receitas Brutas Realizadas") continue;
      if (!RECEITA_PORTARIAS.has(r.portaria)) continue;
      const v = numOrNull(r.valor);
      if (v !== null) receitas.set(r.sigla_uf, (receitas.get(r.sigla_uf) ?? 0) + v);
    }
  }
  const FUNCOES: Record<string, string> = { "Saúde": "salud", "Educação": "educacion", "Segurança Pública": "seguridad" };
  const despesas = new Map<string, Record<string, number>>();
  if (desp) {
    for (const r of desp.rows) {
      if (Number(r.ano) !== despYear || r.estagio !== "Despesas Empenhadas") continue;
      const slug = FUNCOES[r.conta];
      if (!slug) continue;
      const v = numOrNull(r.valor);
      if (v === null) continue;
      const cur = despesas.get(r.sigla_uf) ?? {};
      cur[slug] = (cur[slug] ?? 0) + v;
      despesas.set(r.sigla_uf, cur);
    }
  }

  const UF_COLS = [
    "sigla_uf", "nome_uf", "municipios", "populacao", "pib", "pib_per_capita",
    "ideb_iniciais", "ideb_finais", "obitos", "poblacion_ano_obitos", "tasa_mortalidad_100k",
    "receitas_orcamentarias", "despesa_salud", "despesa_educacion", "despesa_seguridad",
  ] as const;

  const ufName = new Map<string, string>();
  for (const m of muniName.values()) ufName.set(m.uf, m.nomeUf);

  const ufRows = [...ufAgg.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([uf, a]) => {
    const d = despesas.get(uf) ?? {};
    return [
      uf, ufName.get(uf) ?? "", a.n,
      a.pop || null,
      a.pib || null,
      a.pib && a.pop ? round(a.pib / a.pop, 2) : null,
      idebUfIni.get(uf) ?? null,
      idebUfFin.get(uf) ?? null,
      a.obitos || null,
      a.popSim || null,
      a.obitos && a.popSim ? round((a.obitos / a.popSim) * 100_000, 1) : null,
      receitas.get(uf) ?? null,
      d.salud ?? null, d.educacion ?? null, d.seguridad ?? null,
    ];
  });

  assertColumnsPopulated("uf/panel.json", UF_COLS as unknown as string[], ufRows);

  const ufBytes = await writeJson("uf/panel.json", {
    generated_at: NOW,
    grain: "uf",
    country: "BRA",
    source: "Base dos Dados (basedosdados.org)",
    note_es:
      "Panel por unidad federativa. `pib`, `populacao` y `obitos` son SUMAS aritméticas de sus municipios — así se " +
      "construye el agregado estatal y se declara como tal. `ideb_*` NO se promedia: el IDEB es un índice compuesto " +
      "ponderado por matrícula, así que se toma el agregado que publica el propio INEP a nivel UF. Lo fiscal viene de " +
      "SICONFI/Tesouro Nacional, declaración de cada estado. Vintage propio por columna; ver `vintages`. " +
      "Cifra viva de PIB per cápita estatal: la capa IBGE/SIDRA de bake-adm1-ibge.ts, más reciente que este espejo.",
    vintages: {
      pib: pibYear, populacao: pibYear, ideb: idebUfYear, mortalidad: simYear,
      receitas: recYear, despesas: despYear,
    },
    indicators: [
      indicatorMeta("ideb_uf", idebUf, idebUfYear, "índice 0–10",
        "INEP · agregado UF publicado por el productor, no promedio de municipios."),
      indicatorMeta("receitas_orcamentarias", rec, recYear, "R$ corrientes",
        "SICONFI · «Receitas Brutas Realizadas» de la cuenta «Receitas Orçamentárias»: ingreso bruto declarado del estado."),
      indicatorMeta("despesas_funcao", desp, despYear, "R$ corrientes",
        "SICONFI · «Despesas Empenhadas» por función de gobierno (Saúde, Educação, Segurança Pública)."),
    ].filter(Boolean),
    columns: UF_COLS,
    rows: ufRows,
  });
  artifacts.push({
    path: "uf/panel.json", rows: ufRows.length, bytes: ufBytes,
    note_es: "Panel por unidad federativa: agregados municipales + IDEB propio de INEP + fiscal SICONFI.",
  });
  log(`panel UF: ${ufRows.length} unidades`);

  // ── 4. Citations + manifest ───────────────────────────────────────────────
  const citBytes = await writeJson("citations.json", citations);
  artifacts.push({
    path: "citations.json", rows: citations.length, bytes: citBytes,
    note_es: "Citas autocontenidas: página de tabla en BD + registro de la agencia productora.",
  });

  // ── 4b. Merge into the global citation catalogue ──────────────────────────
  // Merged BY ID into the existing array — never rebuilt from scratch: a full
  // overwrite of public/data/citations.json once dropped ~3,000 records. The
  // `bd-` prefix resolves to BASEDOSDADOS via src/lib/gap-sources-f/, so the
  // fail-closed check-source-links gate can verify these deep-links.
  const globalCitations = await mergeGlobalCitations(citations);

  const bqBlocked = bigQueryBlockedReason();
  const manifestBytes = await writeJson("_index.json", {
    generated_at: NOW,
    source: "Base dos Dados — basedosdados.org",
    source_docs: "https://basedosdados.org/docs/home",
    country: "BRA",
    note_es:
      "Manifiesto de la tienda Base dos Dados. Toda cifra aquí se descargó de un objeto público de BD sin credenciales " +
      "el día indicado en `generated_at`. Base dos Dados es un ESPEJO: la agencia productora (IBGE, INEP, Ministério da " +
      "Saúde, Tesouro Nacional) es quien mide, y cada cita apunta a las dos. Las tablas que BD publica solo por BigQuery " +
      "aparecen en `blocked` con su SQL: quedan sin hornear hasta que exista GCP_PROJECT_ID, nunca imputadas.",
    access: {
      keyless_path: "one-click-download (GCS público, anónimo)",
      bigquery_configured: isBigQueryConfigured(),
      bigquery_blocked_reason: bqBlocked,
      needs_gcp_for: BQ_ONLY_TABLES.map((t) => `${t.datasetId}.${t.tableId}`),
    },
    tables: [...loaded.values()].map((l) => ({
      key: l.spec.key,
      bd_table: fqTableName(l.spec),
      grain: l.spec.grain,
      producer: l.spec.producer,
      producer_name: l.spec.producerName,
      rows_read: l.rows.length,
      vintage_max: l.citation.year,
      bd_url: l.citation.url,
      origin_url: l.citation.origin_url,
      download_url: oneClickDownloadUrl(l.spec),
      citation_id: l.citation.id,
      note_es: l.spec.noteEs,
    })),
    skipped,
    blocked: BQ_ONLY_TABLES.map((t) => ({
      bd_table: `${t.datasetId}.${t.tableId}`,
      approx_rows: t.approxRows,
      why_es: t.whyEs,
      probe_sql: blockedTableSql(t),
    })),
    artifacts,
    citations: citations.length,
    global_citation_catalog: {
      file: "public/data/citations.json",
      records_total: globalCitations,
      note_es:
        "Las mismas citas se fusionan por id en el catálogo global para que la ficha de procedencia y la API pública " +
        "las resuelvan. El prefijo `bd-` está registrado en src/lib/gap-sources-f/basedosdados.ts.",
    },
  });
  artifacts.push({ path: "_index.json", rows: 1, bytes: manifestBytes, note_es: "Manifiesto." });

  const totalBytes = artifacts.reduce((s, a) => s + a.bytes, 0);
  log(
    `listo — ${loaded.size} tabla(s) BD, ${skipped.length} omitida(s), ${citations.length} citas, ` +
      `${artifacts.length} artefactos, ${(totalBytes / 1024 / 1024).toFixed(2)} MB en public/data/basedosdados/`,
  );
  if (bqBlocked) log(`BigQuery no configurado (${bqBlocked}) → ${BQ_ONLY_TABLES.length} slice(s) documentadas sin hornear.`);
  if (skipped.length) for (const s of skipped) warn(`omitida ${s.key}: ${s.reason}`);
}

if (import.meta.main) {
  main().catch((e) => {
    console.error(`${TAG} fatal:`, e instanceof Error ? e.message : e);
    process.exit(1);
  });
}

export { latestYear, round, assertColumnsPopulated };
