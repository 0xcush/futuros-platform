#!/usr/bin/env bun
/**
 * bake-adm1-denue.ts · Mexico ADM1 cells from INEGI DENUE establishment counts.
 *
 * Two steps, kept separate so the bake itself is offline and reproducible:
 *
 *   bun run scripts/sources/adm1/bake-denue.ts --fetch      # network: ~8 editions x 32 states
 *     → scripts/sources/gap/wave-h/data/denue-establishments.json
 *       (aggregates only: counts by state x SCIAN 2-digit x personal-ocupado band;
 *        no business name, address or phone ever reaches disk)
 *
 *   bun run scripts/sources/adm1/bake-denue.ts [--dry-run]  # offline, reads the snapshot
 *     → public/data/parameter-cache-adm1/innovacion-soberania-tecnologica__MEX__<slug>.json
 *     → public/data/parameter-cache-adm1-series/innovacion-soberania-tecnologica__MEX__<slug>.json
 *     → public/data/citations.json (upsert by id)
 *
 * Which eje: DENUE yields several state metrics (see DENUE_INDICATORS), but a
 * point cell holds ONE metric per (eje, state). trabajo-economia, salud,
 * educacion and cohesion MEX slots already carry real GDL/INEGI measurements;
 * innovacion-soberania-tecnologica is still a synthetic perturbation of a
 * national World Bank figure. So only the information + professional services
 * share (SCIAN 51 + 54) is baked, into that eje, and only over a cell that is
 * synthetic, missing, or a previous DENUE bake. A real measurement is never
 * overwritten. The other metrics stay in the committed snapshot.
 *
 * National anchor: the same share computed on the sum of all 32 states.
 * An edition missing any state is dropped by the fetch step, never filled.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ADM1_BY_ISO3 } from "../../../src/data/adm1-units";
import {
  CVE_ENT_TO_ISO,
  DENUE_BAKED_INDICATOR,
  DENUE_CURRENT,
  DENUE_EDITIONS,
  DENUE_LANDING,
  fetchDenueEdition,
  nationalAgg,
  type DenueSnapshot,
  type DenueSnapshotEdition,
} from "../gap/wave-h/denue-establishments";

const ROOT = resolve(import.meta.dir, "../../..");
export const DENUE_SNAPSHOT = resolve(ROOT, "scripts/sources/gap/wave-h/data/denue-establishments.json");
const ADM1_DIR = resolve(ROOT, "public/data/parameter-cache-adm1");
const SERIES_DIR = resolve(ROOT, "public/data/parameter-cache-adm1-series");
const CITATIONS = resolve(ROOT, "public/data/citations.json");

const SOURCE_NAME = "INEGI · DENUE (Directorio Estadístico Nacional de Unidades Económicas)";
const CAVEAT_ES =
  "El DENUE es un directorio: sus conteos reflejan la cobertura del registro, actualizado sobre todo en el " +
  "segmento de establecimientos grandes entre operativos censales. Una variación entre ediciones no es una " +
  "tasa de natalidad empresarial.";

/** Byte-identical to slugifyState in src/lib/state-adm1.ts. */
export function slugifyState(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['']/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function mexUnitFor(cveEnt: string): { name: string; slug: string } | null {
  const code = CVE_ENT_TO_ISO[cveEnt];
  const unit = (ADM1_BY_ISO3 as Record<string, Array<{ code: string; name: string }>>).MEX?.find((u) => u.code === code);
  return unit ? { name: unit.name, slug: slugifyState(unit.name) } : null;
}

const fmtPct = (v: number) => `${v.toLocaleString("es", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
const edHuman = (label: string) => label.replace("_", "/");

async function fetchSnapshot(): Promise<void> {
  // INEGI serves ~250 KB/s per connection, so editions run side by side:
  // DENUE_EDITION_PAR editions x DENUE_CONCURRENCY states (default 4 x 4).
  const perEd = Number(process.env.DENUE_CONCURRENCY ?? 4);
  const edPar = Number(process.env.DENUE_EDITION_PAR ?? 4);
  const results: Array<DenueSnapshotEdition | null> = new Array(DENUE_EDITIONS.length).fill(null);
  let next = 0;
  await Promise.all(
    Array.from({ length: edPar }, async () => {
      while (next < DENUE_EDITIONS.length) {
        const i = next++;
        console.log(`[denue] edition ${DENUE_EDITIONS[i]!.label}`);
        results[i] = await fetchDenueEdition(DENUE_EDITIONS[i]!, perEd);
      }
    }),
  );
  const editions = results.filter((e): e is DenueSnapshotEdition => e != null);
  if (!editions.some((e) => e.label === DENUE_CURRENT.label)) {
    throw new Error(`current edition ${DENUE_CURRENT.label} incomplete; snapshot not written`);
  }
  const snap: DenueSnapshot = {
    source: SOURCE_NAME,
    license:
      "INEGI Términos de Libre Uso de la Información (https://www.inegi.org.mx/inegi/terminos.html). " +
      "Fuente: INEGI, DENUE. Conteos agregados y participaciones calculados por Futuros.",
    retrieved_at: new Date().toISOString(),
    landing: DENUE_LANDING,
    caveat_es: CAVEAT_ES,
    editions,
  };
  mkdirSync(resolve(DENUE_SNAPSHOT, ".."), { recursive: true });
  writeFileSync(DENUE_SNAPSHOT, JSON.stringify(snap, null, 1) + "\n");
  console.log(`[denue] snapshot: ${editions.length} editions → ${DENUE_SNAPSHOT}`);
}

function bake(dry: boolean): void {
  const snap = JSON.parse(readFileSync(DENUE_SNAPSHOT, "utf8")) as DenueSnapshot;
  const ind = DENUE_BAKED_INDICATOR;
  const eje = ind.parameter;
  const editions = [...snap.editions].sort((a, b) => a.year - b.year);
  const latest = editions[editions.length - 1]!;
  if (latest.label !== DENUE_CURRENT.label) throw new Error(`snapshot latest ${latest.label} ≠ pinned ${DENUE_CURRENT.label}`);

  // National series (same computation on the 32-state sum).
  const natByYear = new Map<number, number>();
  for (const e of editions) {
    const nat = nationalAgg(e.states);
    const v = nat ? ind.compute(nat) : null;
    if (v != null) natByYear.set(e.year, v);
  }
  const natLatest = natByYear.get(latest.year);
  if (natLatest == null) throw new Error("no national value for the current edition");

  const citations = JSON.parse(readFileSync(CITATIONS, "utf8")) as Array<Record<string, unknown>>;
  const citeById = new Map(citations.map((c) => [String(c.id), c]));
  const now = snap.retrieved_at;
  const upsert = (rec: Record<string, unknown>) => {
    const prev = citeById.get(String(rec.id));
    if (prev) Object.assign(prev, rec);
    else { citations.push(rec); citeById.set(String(rec.id), rec); }
  };

  let points = 0, series = 0, kept = 0;
  const excerpt: string[] = [];
  for (const st of latest.states) {
    const unit = mexUnitFor(st.cve_ent);
    if (!unit) { console.warn(`  [denue] no ADM1 unit for cve_ent ${st.cve_ent}`); continue; }
    const value = ind.compute(st);
    if (value == null) continue;

    // ── point cell ──
    const pointFile = resolve(ADM1_DIR, `${eje}__MEX__${unit.slug}.json`);
    let cell: Record<string, unknown> = {};
    if (existsSync(pointFile)) cell = JSON.parse(readFileSync(pointFile, "utf8"));
    const cov = String(cell.coverage ?? "");
    const ownPrior = String(cell.citation_id ?? "").startsWith("denue-");
    const pointCite = `denue-${ind.stem}-mex-${unit.slug}-${latest.year}`;
    if (cov && cov !== "synthetic" && !ownPrior) {
      kept++;
      console.warn(`  [denue] keep ${eje}__MEX__${unit.slug}: already ${cov} (${cell.citation_id})`);
    } else {
      const next = {
        parameter: eje,
        geography_iso: "MEX",
        state_id: cell.state_id ?? `state:denue-${unit.slug}`,
        state_name: cell.state_name ?? unit.name,
        state_slug: unit.slug,
        national_value: natLatest,
        national_unit: ind.unit,
        state_value: value,
        state_value_display: fmtPct(value),
        delta_vs_country_pct: Math.round(((value - natLatest) / natLatest) * 1000) / 10,
        good_direction: ind.good_direction,
        coverage: "official",
        confidence: "high",
        generated_at: now,
        citation_id: pointCite,
        metric_label_es: ind.label_es,
        notes_es:
          `${ind.label_es}, ${unit.name}, DENUE ${edHuman(latest.label)}: ${st.by_scian2["51"] ?? 0} ` +
          `establecimientos SCIAN 51 + ${st.by_scian2["54"] ?? 0} SCIAN 54 sobre ${st.total} unidades económicas. ` +
          `Nacional = misma razón sobre la suma de las 32 entidades. Cálculo de Futuros sobre conteos de INEGI. ${CAVEAT_ES}`,
        provenance: "cited",
        source_url: st.urls[0],
        source_version: `DENUE ${edHuman(latest.label)}`,
        vintage_year: latest.year,
      };
      if (!dry) writeFileSync(pointFile, JSON.stringify(next, null, 2) + "\n");
      upsert({
        id: pointCite,
        source: SOURCE_NAME,
        title: `${ind.label_es} · ${unit.name} (México), DENUE ${edHuman(latest.label)}`,
        url: st.urls[0],
        retrieved_at: now,
        year: latest.year,
        note: `Fuente: INEGI, DENUE ${edHuman(latest.label)}. Participación calculada por Futuros.`,
      });
      points++;
      if (excerpt.length < 4) excerpt.push(`${unit.name} ${latest.year}: ${fmtPct(value)} (nac. ${fmtPct(natLatest)})`);
    }

    // ── series cell (one point per edition-year, only editions that carry this state) ──
    const stateSeries: Array<{ year: number; value: number }> = [];
    const detail: Array<Record<string, unknown>> = [];
    for (const e of editions) {
      const s = e.states.find((x) => x.cve_ent === st.cve_ent);
      const v = s ? ind.compute(s) : null;
      if (!s || v == null) continue;
      stateSeries.push({ year: e.year, value: v });
      detail.push({ year: e.year, edition: `DENUE ${edHuman(e.label)}`, total: s.total, scian_51: s.by_scian2["51"] ?? 0, scian_54: s.by_scian2["54"] ?? 0, url: s.urls[0] });
    }
    if (stateSeries.length < 2) continue;
    const nationalSeries = stateSeries.flatMap((p) => (natByYear.has(p.year) ? [{ year: p.year, value: natByYear.get(p.year)! }] : []));
    const deltaSeries = stateSeries.flatMap((p) => {
      const nv = natByYear.get(p.year);
      return nv ? [{ year: p.year, value: Math.round(((p.value - nv) / nv) * 1000) / 10 }] : [];
    });
    const f = stateSeries[0]!, l = stateSeries[stateSeries.length - 1]!;
    const span = l.year - f.year;
    const seriesCite = `denue-${ind.stem}-serie-mex-${unit.slug}-${f.year}-${l.year}`;
    const seriesCell = {
      parameter: eje,
      geography_iso: "MEX",
      state_slug: unit.slug,
      state_name: unit.name,
      metric_label_es: ind.label_es,
      unit: ind.unit,
      source: SOURCE_NAME,
      source_url: st.urls[0],
      citation_id: seriesCite,
      coverage: "official",
      confidence: "high",
      first_year: f.year,
      last_year: l.year,
      state_first: f.value,
      state_last: l.value,
      state_cagr_pct: span > 0 && f.value > 0 ? Math.round((Math.pow(l.value / f.value, 1 / span) - 1) * 1000) / 10 : 0,
      national_first: nationalSeries[0]?.value ?? null,
      national_last: nationalSeries[nationalSeries.length - 1]?.value ?? null,
      national_series: nationalSeries,
      state_series: stateSeries,
      delta_series: deltaSeries,
      detail,
      notes_es:
        `${ind.label_es}, ${unit.name}, una edición del DENUE por año (${detail.map((d) => d.edition).join(", ")}). ` +
        `Cálculo de Futuros sobre conteos de INEGI. ${CAVEAT_ES}`,
      provenance: "cited",
    };
    if (!dry) writeFileSync(resolve(SERIES_DIR, `${eje}__MEX__${unit.slug}.json`), JSON.stringify(seriesCell, null, 2) + "\n");
    upsert({
      id: seriesCite,
      source: SOURCE_NAME,
      title: `${ind.label_es} · ${unit.name} (México), DENUE ${f.year}-${l.year}`,
      url: st.urls[0],
      retrieved_at: now,
      year: l.year,
      note: `Fuente: INEGI, DENUE (ediciones ${detail.map((d) => String(d.edition).replace("DENUE ", "")).join(", ")}). Serie calculada por Futuros; enlaces por edición en detail[].`,
    });
    series++;
  }

  if (!dry) writeFileSync(CITATIONS, JSON.stringify(citations, null, 2) + "\n");
  console.log(
    `[bake:adm1:denue] ${eje}/MEX ${dry ? "(dry-run) " : ""}· ${points} point cells, ${series} series cells, ` +
      `${kept} kept (already measured) · national ${fmtPct(natLatest)} DENUE ${edHuman(latest.label)} · ` +
      `national series ${[...natByYear].map(([y, v]) => `${y}:${v}`).join(" ")}`,
  );
  for (const x of excerpt) console.log(`  ${x}`);
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const run = async () => {
    if (args.includes("--fetch")) await fetchSnapshot();
    else bake(args.includes("--dry-run"));
  };
  run().catch((e) => {
    console.error("[bake:adm1:denue] failed:", (e as Error).message);
    process.exit(1);
  });
}
