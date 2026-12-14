// Registry integration tests against the REAL corpus under public/data — the
// same files production serves. Two concerns: (a) structural invariants that
// keep search_corpus honest (per-record searchRefs, so RRF never collapses a
// dataset into one hit), and (b) the newly registered surfaces (regulation,
// democracy observatory, histories, documents) actually fetch, project
// compactly and carry citations. No network/key. Run with `bun test`.

import { test, expect } from "bun:test";
import { FsDataSource } from "./data-fs.js";
import { DATASETS } from "./datasets.js";
import { executeGenericTool } from "./tools-generic.js";
import type { ChatCitation } from "./types.js";

const data = new FsDataSource(`${import.meta.dir}/../../public/data`);

type Rec = Record<string, unknown>;
interface Outcome {
  result: Rec;
  citations: ChatCitation[];
  isError?: boolean;
}
const get = async (args: Rec): Promise<Outcome> => (await executeGenericTool("get_dataset", args, data, "es")) as Outcome;

test("every searchable index dataset yields a UNIQUE ref per record", async () => {
  // A constant searchRef collapses the whole dataset into one RRF key (this
  // shipped once for financing/positions) — assert it can never come back.
  for (const spec of DATASETS) {
    const a = spec.addressing;
    if (!spec.searchable || !spec.searchRef || a.mode !== "index") continue;
    const file = (await data.readJson<Rec>(a.indexPath))!;
    const array = (a.arrayKey ? file[a.arrayKey] : file) as Rec[];
    const refs = array.map((e) => JSON.stringify(spec.searchRef!(e)));
    expect(new Set(refs).size).toBe(array.length);
  }
});

test("financing and positions are re-fetchable by the ref their search hits carry", async () => {
  const fin = await get({ dataset_id: "financing", slug: "idb-investment-loan" });
  expect(fin.isError).toBeUndefined();
  expect(fin.result.total_matches).toBe(1);
  const pos = await data.readJson<{ pairs: Rec[] }>("positions/_index.json");
  const first = String(pos!.pairs[0].id);
  const out = await get({ dataset_id: "positions", id: first });
  expect(out.result.total_matches).toBe(1);
});

test("regulation cell returns cited instruments for one pillar and country", async () => {
  const out = await get({ dataset_id: "regulation", parameter: "gobernanza-democratica", country: "ARG" });
  expect(out.isError).toBeUndefined();
  const rec = out.result.record as Rec;
  expect(rec.iso3).toBe("ARG");
  expect(rec.framework_status).toBeTruthy();
  const instruments = rec.instruments as Rec[];
  expect(instruments.length).toBeGreaterThan(0);
  expect(instruments.length).toBeLessThanOrEqual(15);
  // every projected instrument row points at a minted citation
  expect(out.citations.length).toBe(instruments.length);
  expect(instruments[0].citation_id).toBe(out.citations[0].id);
  expect(String(out.citations[0].title)).toBeTruthy();
});

test("regulation caps very large cells but reports the true total", async () => {
  const out = await get({ dataset_id: "regulation", parameter: "medio-ambiente-clima", country: "BRA" });
  const rec = out.result.record as Rec;
  expect(Number(rec.instrument_count)).toBeGreaterThan(15);
  expect((rec.instruments as Rec[]).length).toBe(15);
  expect(rec.shown).toBe(15);
});

test("regulation-observatory filters the coverage map by country and pillar", async () => {
  const arg = await get({ dataset_id: "regulation-observatory", country: "ARG" });
  expect(arg.result.total_matches).toBe(10); // 10 pillars per country
  const one = await get({ dataset_id: "regulation-observatory", country: "ARG", parameter: "salud" });
  expect(one.result.total_matches).toBe(1);
  const row = (one.result.records as Rec[])[0];
  expect(row.country).toBe("ARG");
  expect(row.framework_status).toBeTruthy();
});

test("democracy-resilience returns all 25 countries with cited worst indicators", async () => {
  const out = await get({ dataset_id: "democracy-resilience" });
  expect(out.isError).toBeUndefined();
  const rec = out.result.record as Rec;
  const countries = rec.countries as Rec[];
  expect(countries.length).toBe(25);
  for (const c of countries) {
    expect(typeof c.composite).toBe("number");
    expect(c.trajectory).toBeTruthy();
  }
  // worst-indicator citation ids resolve against the global citations registry
  expect(out.citations.length).toBeGreaterThan(0);
  expect(out.citations[0].url).toBeTruthy();
});

test("country-history projects one language and passes citations through", async () => {
  const es = await get({ dataset_id: "country-history", country: "ARG" });
  const rec = es.result.record as Rec;
  expect(String(rec.narrative_md).length).toBeGreaterThan(500);
  expect((rec.events as Rec[]).length).toBeGreaterThan(0);
  expect(es.citations.length).toBeGreaterThan(0);
  // the projection is single-language: no _en/_pt siblings ride along
  expect(rec.narrative_md_en).toBeUndefined();
  const en = (await executeGenericTool("get_dataset", { dataset_id: "country-history", country: "ARG" }, data, "en")) as Outcome;
  expect((en.result.record as Rec).arc).not.toBe(rec.arc);
});

test("state-history addresses by country + ADM1 code, case-insensitively", async () => {
  const out = await get({ dataset_id: "state-history", country: "ARG", state: "a" });
  const rec = out.result.record as Rec;
  expect(rec.state).toBe("Salta");
  expect(String(rec.narrative_md).length).toBeGreaterThan(200);
  expect(out.citations.length).toBeGreaterThan(0);
});

test("documents returns the source layer with one citation per item", async () => {
  const out = await get({ dataset_id: "documents", parameter: "gobernanza-democratica", country: "ARG" });
  const rows = out.result.record as Rec[];
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.length).toBeLessThanOrEqual(10);
  expect(out.citations.length).toBe(rows.length);
  expect(rows[0].citation_id).toBe(out.citations[0].id);
  expect(String(out.citations[0].url)).toStartWith("http");
});

test("persona projection stays compact and cited even for deepened profiles", async () => {
  // jud-corte-suprema-arg is a ~73 KB deepened file; the projection must not
  // ship it verbatim into the model context.
  const out = await get({ dataset_id: "persona", id: "jud-corte-suprema-arg" });
  expect(out.isError).toBeUndefined();
  const size = JSON.stringify(out.result).length;
  expect(size).toBeLessThan(30_000);
  const rec = out.result.record as Rec;
  expect(rec.name).toBeTruthy();
  expect(String(rec.bio).length).toBeGreaterThan(100);
  expect(out.citations.length).toBeGreaterThan(0);
  expect(out.citations[0].id).toStartWith("persona-jud-corte-suprema-arg");
});

test("a capped persona list reports what it hid, so absence is never implied", async () => {
  const out = await get({ dataset_id: "persona", id: "jud-corte-suprema-arg" });
  const rec = out.result.record as Rec;
  const truncated = rec.truncated as Record<string, { shown: number; total: number }> | undefined;
  // This profile is deepened, so at least one list must have lost rows.
  expect(truncated).toBeTruthy();
  const fields = Object.keys(truncated!);
  expect(fields.length).toBeGreaterThan(0);
  for (const f of fields) {
    // The pair must be internally honest: we only claim truncation when total
    // really exceeds shown, and `shown` must match the array actually returned.
    expect(truncated![f].total).toBeGreaterThan(truncated![f].shown);
    expect((rec[f] as unknown[]).length).toBe(truncated![f].shown);
  }
  expect(String(rec.truncated_note)).toContain("ausencia");
});

test("a profile with nothing hidden carries no truncation noise", async () => {
  // Driven through the registry's own projection with a shallow record, so the
  // assertion does not depend on which real profiles happen to be deepened
  // today. Every list is within its cap, so the keys must be ABSENT rather than
  // present-and-empty: an index-tier persona should pay no context for them.
  const { DATASETS } = await import("./datasets.js");
  const spec = DATASETS.find((d) => d.id === "persona");
  const out = spec!.project!({
    id: "test-shallow",
    name: "Nombre Apellido",
    iso3: "ARG",
    positions: [{ parameter: "salud", sentiment: "apoya", excerpt: "corta", source: "x" }],
    public_record: [{ date: "2025-01-01", kind: "discurso", title: "t", source: "s" }],
  } as unknown as Parameters<NonNullable<typeof spec.project>>[0]);
  const rec = (out as { data: Rec }).data;
  expect(rec.truncated).toBeUndefined();
  expect(rec.truncated_note).toBeUndefined();
  // The kept rows still come through, so absence of `truncated` means "nothing
  // was hidden", never "the projection dropped everything".
  expect((rec.positions as unknown[]).length).toBe(1);
  expect((rec.public_record as unknown[]).length).toBe(1);
});

test("new dataset ids are advertised through the prompt catalog", async () => {
  const { datasetsCatalog } = await import("./datasets.js");
  const catalog = datasetsCatalog();
  for (const id of ["regulation", "regulation-observatory", "regulation-icr", "democracy-resilience", "country-history", "state-history", "documents", "markets-screener"]) {
    expect(catalog).toContain(`\`${id}\``);
  }
});

test("markets-screener slices one country's panel with cited indicators", async () => {
  const out = await get({ dataset_id: "markets-screener", country: "BRA" });
  expect(out.isError).toBeUndefined();
  const rec = out.result.record as Rec;
  expect(rec.country).toBe("BRA");
  const indicators = rec.indicators as Rec[];
  expect(indicators.length).toBeGreaterThan(20); // 29 curated, minus per-country gaps
  for (const i of indicators) {
    expect(i.value).not.toBeNull();
    expect(i.label).toBeTruthy();
    expect(i.s).toBeUndefined(); // the s series is dropped
  }
  // every projected citation_id resolves to a chip (global registry record or
  // minted fallback), and no chip appears that no indicator points at
  const ids = new Set(indicators.filter((i) => i.citation_id).map((i) => String(i.citation_id)));
  expect(ids.size).toBeGreaterThan(20);
  expect(out.citations.length).toBe(ids.size);
  for (const c of out.citations) expect(ids.has(c.id)).toBe(true);
  // where the global registry has the record, its deep link wins over /mercados
  expect(out.citations.some((c) => c.url.startsWith("http"))).toBe(true);
});

test("markets-screener flags projection-year values and errs on unknown countries", async () => {
  const out = await get({ dataset_id: "markets-screener", country: "BRA" });
  const indicators = (out.result.record as Rec).indicators as Rec[];
  // WEO series bake their final (projection) year as latest — the projection
  // flag must mark them so the model never sells 2031 as an observed value
  const weo = indicators.find((i) => i.id === "imf_gdp_growth");
  expect(weo).toBeTruthy();
  expect(Number(weo!.vintage_year)).toBeGreaterThan(2026);
  expect(weo!.projection).toBe(true);
  const unknown = await get({ dataset_id: "markets-screener", country: "ZZZ" });
  expect(unknown.isError).toBe(true);
});

test("regulation-icr projects scores with a minted citation per row", async () => {
  const out = await get({ dataset_id: "regulation-icr", country: "BRA" });
  expect(out.isError).toBeUndefined();
  expect(out.result.total_matches).toBe(1);
  const row = (out.result.records as Rec[])[0];
  expect(row.country).toBe("BRA");
  expect(typeof row.icr).toBe("number");
  expect(typeof row.rank).toBe("number");
  expect(typeof row.amplitud).toBe("number");
  expect(Array.isArray(row.gap_pillars)).toBe(true);
  // the minted citation matches the row's citation_id and points at the observatory
  expect(row.citation_id).toBe("icr-bra");
  expect(out.citations.length).toBe(1);
  expect(out.citations[0].id).toBe("icr-bra");
  expect(out.citations[0].url).toBe("/governance/regulacion");
  expect(out.citations[0].source).toContain("Observatorio regulatorio");
});

test("regulation-icr covers all 25 countries when unfiltered", async () => {
  const out = await get({ dataset_id: "regulation-icr", limit: 50 });
  expect(out.result.total_matches).toBe(25);
  expect((out.result.records as Rec[]).length).toBe(25);
  expect(out.citations.length).toBe(25);
});

test("financing: a provided-but-unmatched sector never falls through to match-all", async () => {
  // Regression: the old clause OR-chained sector/parameter, so a set-but-
  // unmatched sector passed whenever parameter was unset.
  const none = await get({ dataset_id: "financing", sector: "no-such-sector" });
  expect(none.result.total_matches).toBe(0);
  const nonep = await get({ dataset_id: "financing", parameter: "no-such-sector" });
  expect(nonep.result.total_matches).toBe(0);
  // real sectors still match, via either the sector arg or the parameter alias
  const some = await get({ dataset_id: "financing", sector: "educacion" });
  expect(Number(some.result.total_matches)).toBeGreaterThan(0);
  const alias = await get({ dataset_id: "financing", parameter: "educacion" });
  expect(alias.result.total_matches).toBe(some.result.total_matches);
});

test("the resolved key record reaches spec.project as the third argument", () => {
  // Drive the projection directly with a synthetic shared file — the keys
  // param is what lets one file serve every country.
  const spec = DATASETS.find((d) => d.id === "markets-screener")!;
  const synthetic = {
    generated_at: "2026-01-01",
    note: "n",
    indicators: [
      { id: "x", label: { es: "X es", en: "X en" }, unit: "%", category: "growth", good_direction: "up", source: "S" },
      { id: "z", label: { es: "Z" }, unit: "%", category: "macro", good_direction: "down", source: "S" },
    ],
    data: { AAA: { x: { v: 1.5, y: 2024, c: "cite-x-aaa" }, z: { v: 2, y: 2031, c: "cite-z-aaa" } } },
  };
  const hit = spec.project(synthetic, "es", { country: "AAA" });
  const rec = hit.data as Rec;
  expect(rec.country).toBe("AAA");
  const inds = rec.indicators as Rec[];
  expect(inds.length).toBe(2);
  expect(inds[0].value).toBe(1.5);
  expect(inds[0].projection).toBeUndefined(); // 2024 ≤ bake year
  expect(inds[1].projection).toBe(true); // 2031 > bake year
  expect(hit.citationIds).toEqual(["cite-x-aaa", "cite-z-aaa"]);
  expect(hit.citationFallbacks?.length).toBe(2);
  expect(hit.citationFallbacks![0].id).toBe("cite-x-aaa");
  // English label picked when present, ES fallback otherwise
  const en = spec.project(synthetic, "en", { country: "AAA" }).data as Rec;
  expect((en.indicators as Rec[])[0].label).toBe("X en");
  expect((en.indicators as Rec[])[1].label).toBe("Z");
  // a key not present in the shared file projects to null (→ tool-level error)
  expect(spec.project(synthetic, "es", { country: "BBB" }).data).toBeNull();
});

test("regulation-instruments query filter is accent- and case-insensitive", async () => {
  // An unaccented query ("cambio climatico" from an EN keyboard, echoed by the
  // model into the tool arg) used to match 0 records and ship the mandated
  // "real absence" note while the accented spelling returned the laws.
  const spec = DATASETS.find((d) => d.id === "regulation-instruments")!;
  const rec = {
    iso3: "MEX",
    pillar: "medio-ambiente-clima",
    title: "Ley General de Cambio Climático",
    reference: "DOF 06-06-2012",
    authority: "Congreso de la Unión",
    summary: "Marco de mitigación y adaptación",
    tags: ["clima"],
  };
  expect(spec.match!(rec, { query: "cambio climatico" })).toBe(true); // plain query, accented text
  expect(spec.match!(rec, { query: "CAMBIO CLIMÁTICO" })).toBe(true); // case + accents
  expect(spec.match!({ ...rec, title: "Estrategia de cambio climatico" }, { query: "climático" })).toBe(true); // accented query, plain text
  expect(spec.match!(rec, { query: "identidad de genero" })).toBe(false);

  // Against the REAL corpus: both spellings must agree, and find something.
  // The >0 pin is deliberate — without it, a regression that zeroed BOTH
  // spellings would pass the equality vacuously. If it ever reds because
  // Mexico's climate laws left the corpus, that data loss is worth a look too.
  const acc = await get({ dataset_id: "regulation-instruments", country: "MEX", query: "cambio climático" });
  const plain = await get({ dataset_id: "regulation-instruments", country: "MEX", query: "cambio climatico" });
  expect(plain.result.total_matches).toBe(acc.result.total_matches);
  expect(Number(plain.result.total_matches)).toBeGreaterThan(0);
});
