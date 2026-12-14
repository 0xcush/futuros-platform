// Frontier-corpus registry tests, against the REAL files under
// public/data/frontier-indicators — the same 26 files production serves.
//
// The 2026-08 rebuild replaced a hand-written 5-indicator table (four of whose
// rows were `provenance: "synthesised"` and two of which claimed to be cited
// while coming from the same table) with 97 indicators per country baked from
// parameter-cache. These tests exist to keep the CHAT side of that honest, and
// every one of them guards a specific way the old surface lied:
//
//   1. a fetch failure must never reach the model as a zero (`no-source` rows
//      are dropped from the value list and counted separately);
//   2. a zero the source REPORTS must reach the model as a value (22 countries
//      genuinely record zero operable power reactors — absence-as-signal is the
//      headline finding of the rebuild, not a gap);
//   3. every projected value carries a citation that resolves to a chip, and no
//      chip ships that no projected row points at;
//   4. only redistributable sources carry baked values (the licence gate);
//   5. the numbers that DO NOT EXIST (installed FLOPs, cable Tbps, cloud
//      regions, robot density) are reachable as an explicit verdict, so the
//      model answers "no source publishes this" from the corpus instead of
//      inventing a figure from memory.
//
// No network, no keys. Run with `bun test server/chat`.

import { test, expect } from "bun:test";
import { FsDataSource } from "./data-fs.js";
import { DATASETS, datasetsCatalog } from "./datasets.js";
import { executeGenericTool } from "./tools-generic.js";
import { DATA_CORE_DATASETS, DATASET_PILLAR } from "./completeness.js";
import type { ChatCitation, ChatLang } from "./types.js";

const data = new FsDataSource(`${import.meta.dir}/../../public/data`);

type Rec = Record<string, unknown>;
interface Outcome {
  result: Rec;
  citations: ChatCitation[];
  isError?: boolean;
}
const get = async (args: Rec, lang: ChatLang = "es"): Promise<Outcome> =>
  (await executeGenericTool("get_dataset", args, data, lang)) as Outcome;

const rowsOf = (o: Outcome): Rec[] => (o.result.record as Rec).indicators as Rec[];

/* ── the five frontier datasets are registered and advertised ───────────── */

test("all five frontier datasets are registered and reach the prompt catalog", () => {
  const catalog = datasetsCatalog();
  for (const id of ["frontier-ranking", "frontier-country", "frontier-domain", "frontier-gaps", "frontier-sources"]) {
    expect(DATASETS.some((d) => d.id === id)).toBe(true);
    expect(catalog).toContain(`\`${id}\``);
  }
});

test("the catalog lines name the domains and refuse to oversell coverage", () => {
  const line = (id: string) => datasetsCatalog().split("\n").find((l) => l.startsWith(`- \`${id}\``))!;
  // A summary that oversells coverage makes the model hallucinate coverage: the
  // ranking line must say what it ranks (observation) and what it does not.
  expect(line("frontier-ranking")).toContain("not capability");
  expect(line("frontier-ranking")).toContain("real zeros");
  // The domains a question can name have to be spellable from the catalog alone.
  for (const d of ["nuclear", "biotech", "quantum", "space", "patents"]) {
    expect(line("frontier-country")).toContain(d);
    expect(line("frontier-domain")).toContain(d);
  }
  // The four numbers that do not exist are named where the model will look.
  const gaps = line("frontier-gaps");
  for (const missing of ["compute_pflops", "cable_tbps", "cloud_regions", "pub_ai_deployments"]) {
    expect(gaps).toContain(missing);
  }
});

/* ── frontier-ranking: coverage, not capability ─────────────────────────── */

test("frontier-ranking ranks all 25 countries by OBSERVED coverage", async () => {
  const out = await get({ dataset_id: "frontier-ranking", limit: 50 });
  expect(out.isError).toBeUndefined();
  expect(out.result.total_matches).toBe(25);
  const rows = out.result.records as Rec[];
  expect(rows.length).toBe(25);
  for (const r of rows) {
    expect(r.iso3).toBeTruthy();
    expect(r.indicators).toBe(97);
    // values_fetched = sourced + sourced-zero, and the three buckets tile the roster
    expect(Number(r.values_fetched) + Number(r.no_source)).toBe(97);
    expect(Number(r.of_which_sourced_zero)).toBeLessThanOrEqual(Number(r.values_fetched));
    expect(r.means).toBe("observed coverage, not capability");
    expect(Object.keys(r.by_domain_values as Rec).length).toBe(10);
  }
  // descending by values fetched — the index's own ordering survives projection
  const vals = rows.map((r) => Number(r.values_fetched));
  expect([...vals].sort((a, b) => b - a)).toEqual(vals);
});

test("frontier-ranking narrows to one country, and patents coverage is a LICENCE fact", async () => {
  const one = await get({ dataset_id: "frontier-ranking", country: "BRA" });
  expect(one.result.total_matches).toBe(1);
  const bra = (one.result.records as Rec[])[0];
  expect(bra.iso3).toBe("BRA");
  // Brazil leads the region on almost everything and still has ZERO patent
  // values: WIPO/OECD/RICYT forbid republishing them. Only CHL and COL, whose
  // national registers are CC0 / CC BY-SA, carry any.
  expect((bra.by_domain_values as Rec).patents).toBe(0);
  const chl = (await get({ dataset_id: "frontier-ranking", country: "CHL" })).result.records as Rec[];
  expect(Number((chl[0].by_domain_values as Rec).patents)).toBeGreaterThan(0);
});

/* ── frontier-country: a failure is never a zero, a real zero is a value ── */

test("frontier-country returns only fetched values, each with a resolvable citation", async () => {
  const out = await get({ dataset_id: "frontier-country", country: "CHL" });
  expect(out.isError).toBeUndefined();
  const rec = out.result.record as Rec;
  const rows = rowsOf(out);
  expect(rows.length).toBe(Number(rec.values_fetched));
  expect(Number(rec.values_fetched) + Number(rec.no_source)).toBe(97);

  const ids = new Set<string>();
  for (const r of rows) {
    // Rule 1 of the honesty contract, at the projection boundary: a row that
    // reaches the model has a value the source really returned…
    expect(r.value).not.toBeNull();
    expect(r.value).toBeDefined();
    expect(["sourced", "sourced-zero"]).toContain(String(r.status));
    // …and rule 3: it carries a citation, and a vintage to state it with.
    expect(typeof r.citation_id).toBe("string");
    expect(String(r.citation_id).length).toBeGreaterThan(0);
    expect(r.as_of).toBeTruthy();
    expect(r.label).toBeTruthy();
    expect(r.source).toBeTruthy();
    ids.add(String(r.citation_id));
  }
  // Every cited id resolves to a chip, and no chip ships that no row points at.
  expect(out.citations.length).toBe(ids.size);
  for (const c of out.citations) {
    expect(ids.has(c.id)).toBe(true);
    expect(String(c.url)).toStartWith("http");
  }
});

test("a source that reports ZERO publishes a value; a source that failed publishes nothing", async () => {
  // (a) Chile has no nuclear programme and the IAEA says so — 0 MWe installed
  // is a FETCHED value and must reach the model as one.
  const chl = await get({ dataset_id: "frontier-country", country: "CHL", domain: "nuclear" });
  const zero = rowsOf(chl).find((r) => r.id === "iaea_cnpp_installed_nuclear_capacity_mwe")!;
  expect(zero).toBeTruthy();
  expect(zero.value).toBe(0);
  expect(zero.status).toBe("sourced-zero");
  expect(zero.citation_id).toBeTruthy();
  // Brazil, on the same indicator, is a positive value from the same source.
  const bra = await get({ dataset_id: "frontier-country", country: "BRA", domain: "nuclear" });
  const reactors = rowsOf(bra).find((r) => r.id === "iaea_cnpp_operable_power_reactors")!;
  expect(reactors.value).toBe(2);
  expect(reactors.status).toBe("sourced");

  // (b) Epoch withholds Mexico's H100-equivalent estimate. Absent ≠ zero: the
  // row must not appear at all, and the count of what nobody publishes for
  // Mexico must be non-zero. (The old table's fabricated cell is what this
  // assertion exists to keep out.)
  const mex = await get({ dataset_id: "frontier-country", country: "MEX", domain: "ai-compute" });
  const mexRows = rowsOf(mex);
  expect(mexRows.some((r) => r.id === "epoch_h100_equivalents")).toBe(false);
  expect(Number((mex.result.record as Rec).no_source)).toBeGreaterThan(0);
  // What Epoch DOES publish for Mexico still comes through.
  expect(mexRows.find((r) => r.id === "epoch_ai_compute_clusters")!.value).toBe(1);

  // (c) The fabricated Trinidad & Tobago renewables cell is gone — Ember
  // publishes no capacity series for TTO — while IRENA's real MW figure stays.
  const tto = await get({ dataset_id: "frontier-country", country: "TTO", domain: "energy-datacenter" });
  const ttoRows = rowsOf(tto);
  expect(ttoRows.some((r) => r.id === "ember_renewables_capacity_gw")).toBe(false);
  expect(Number(ttoRows.find((r) => r.id === "irena_re_capacity_mw")!.value)).toBeGreaterThan(0);
});

test("no fetched value anywhere in the corpus reaches the model without a citation", async () => {
  // The whole 25-country roster, through the same projection the chat uses.
  const isos = ((await data.readJson<Rec>("frontier-indicators/_index.json"))!
    .countries_by_sourced_values_desc as Rec[]).map((c) => String(c.iso3));
  expect(isos.length).toBe(25);
  let values = 0;
  for (const iso of isos) {
    const out = await get({ dataset_id: "frontier-country", country: iso });
    const rows = rowsOf(out);
    const chips = new Set(out.citations.map((c) => c.id));
    for (const r of rows) {
      expect(r.value).not.toBeNull();
      expect(chips.has(String(r.citation_id))).toBe(true);
      values++;
    }
  }
  // Count must match the baked country files (refresh-volatile — derive, do not hardcode).
  let baked = 0;
  for (const iso of isos) {
    const doc = (await Bun.file(
      `${import.meta.dir}/../../public/data/frontier-indicators/${iso}.json`,
    ).json()) as { indicators: Array<{ provenance?: string; value?: unknown }> };
    baked += doc.indicators.filter((r) => r.provenance === "cited" && r.value != null).length;
  }
  expect(values).toBe(baked);
});

/* ── domain narrowing: the nuclear / biotech / quantum / space / patents path ─ */

test("the domain filter narrows rows, notes and citations to that domain", async () => {
  const full = await get({ dataset_id: "frontier-country", country: "BRA" });
  const nuclear = await get({ dataset_id: "frontier-country", country: "BRA", domain: "nuclear" });
  const rec = nuclear.result.record as Rec;
  expect(rec.domain).toBe("nuclear");
  const rows = rowsOf(nuclear);
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.length).toBeLessThan(rowsOf(full).length);
  for (const r of rows) expect(r.domain).toBe("nuclear");
  // one domain note, in the answer's language, carried with the rows
  const domains = rec.domains as Rec[];
  expect(domains.length).toBe(1);
  expect(domains[0].domain).toBe("nuclear");
  expect(String(domains[0].note).length).toBeGreaterThan(80);
  // citations narrow with the rows: no chip for a row that is not on screen
  expect(nuclear.citations.length).toBeLessThan(full.citations.length);
  expect(nuclear.citations.length).toBe(new Set(rows.map((r) => r.citation_id)).size);
  // …and the payload shrinks, which is the point of the filter
  expect(JSON.stringify(nuclear.result).length).toBeLessThan(JSON.stringify(full.result).length);
});

test("every one of the ten domains is addressable for every country", async () => {
  const ids = ((await data.readJson<Rec>("frontier-indicators/_index.json"))!.domains as Rec[]).map((d) => String(d.id));
  expect(ids.length).toBe(10);
  for (const d of ids) {
    const out = await get({ dataset_id: "frontier-country", country: "COL", domain: d });
    expect(out.isError).toBeUndefined();
    const rec = out.result.record as Rec;
    expect(rec.error).toBeUndefined();
    expect((rec.domains as Rec[])[0].domain).toBe(d);
    for (const r of rowsOf(out)) expect(r.domain).toBe(d);
  }
});

test("an EMPTY domain and an UNKNOWN domain are different answers", async () => {
  // `industry` is a real domain with zero baked values (no registry of public
  // AI deployments exists; IFR's robot density covers no country of ours). It
  // must answer with its own note and an empty value list…
  const industry = await get({ dataset_id: "frontier-country", country: "BRA", domain: "industry" });
  expect(industry.isError).toBeUndefined();
  const rec = industry.result.record as Rec;
  expect(rowsOf(industry).length).toBe(0);
  expect(rec.values_fetched).toBe(0);
  expect((rec.domains as Rec[])[0].domain).toBe("industry");
  expect(String((rec.domains as Rec[])[0].note)).toContain("IFR");
  expect(industry.citations.length).toBe(0);

  // …while a typo must NOT produce that same "we measured it and found nothing"
  // shape. It names itself as unknown and lists what is valid.
  const typo = await get({ dataset_id: "frontier-country", country: "BRA", domain: "nucler" });
  const bad = typo.result.record as Rec;
  expect(String(bad.error)).toContain("unknown domain");
  expect(bad.indicators).toBeUndefined();
  expect(bad.values_fetched).toBeUndefined();
  expect((bad.valid_domains as string[]).length).toBe(10);
});

test("frontier-country projects the answer's language, not always Spanish", async () => {
  const es = await get({ dataset_id: "frontier-country", country: "ARG", domain: "quantum" }, "es");
  const en = await get({ dataset_id: "frontier-country", country: "ARG", domain: "quantum" }, "en");
  const pt = await get({ dataset_id: "frontier-country", country: "ARG", domain: "quantum" }, "pt");
  const label = (o: Outcome) => String(rowsOf(o)[0].label);
  const note = (o: Outcome) => String(((o.result.record as Rec).domains as Rec[])[0].note);
  expect(label(en)).not.toBe(label(es));
  expect(note(en)).not.toBe(note(es));
  expect(note(pt)).not.toBe(note(es));
  expect(note(pt)).not.toBe(note(en));
  // the values themselves are language-independent
  expect(rowsOf(en).map((r) => r.value)).toEqual(rowsOf(es).map((r) => r.value));
});

test("frontier-country batches up to 8 countries in one call", async () => {
  const out = await get({ dataset_id: "frontier-country", countries: ["BRA", "ARG", "MEX"], domain: "space" });
  const recs = out.result.records as Rec[];
  expect(recs.length).toBe(3);
  for (const r of recs) expect((r.indicators as Rec[]).every((i) => i.domain === "space")).toBe(true);
  expect(out.citations.length).toBeGreaterThan(0);
});

/* ── frontier-domain: what each domain can and cannot measure ────────────── */

test("frontier-domain returns the ten domains with a quotable limits note", async () => {
  const out = await get({ dataset_id: "frontier-domain" });
  expect(out.isError).toBeUndefined();
  expect(out.result.total_matches).toBe(10);
  const rows = out.result.records as Rec[];
  for (const r of rows) {
    expect(r.domain).toBeTruthy();
    expect(r.label).toBeTruthy();
    expect(r.of_countries).toBe(25);
    expect(Number(r.countries_with_a_value)).toBeLessThanOrEqual(25);
    expect(String(r.measures_and_does_not).length).toBeGreaterThan(80);
  }
  const by = Object.fromEntries(rows.map((r) => [String(r.domain), r]));
  // The three facts a frontier answer most often gets wrong, straight from the corpus.
  expect(String(by["ai-compute"].measures_and_does_not)).toContain("FLOPs");
  expect(by.patents.countries_with_a_value).toBe(2); // a licence fact, not a gap
  expect(by.industry.countries_with_a_value).toBe(0);
  expect(by.quantum.countries_with_a_value).toBe(25);
});

test("frontier-domain filters to one domain and is keyword-searchable per record", async () => {
  const out = await get({ dataset_id: "frontier-domain", domain: "quantum" });
  expect(out.result.total_matches).toBe(1);
  const row = (out.result.records as Rec[])[0];
  expect(row.domain).toBe("quantum");
  expect(String(row.measures_and_does_not)).toContain("máquina"); // ES by default
  const en = await get({ dataset_id: "frontier-domain", domain: "quantum" }, "en");
  expect(String((en.result.records as Rec[])[0].measures_and_does_not)).toContain("machine");
  // search hits must carry a per-record ref (the registry-wide uniqueness test
  // covers collisions; this asserts the ref actually re-fetches)
  const spec = DATASETS.find((d) => d.id === "frontier-domain")!;
  expect(spec.searchable).toBe(true);
  const ref = spec.searchRef!({ id: "nuclear" });
  const back = await get({ dataset_id: "frontier-domain", ...ref });
  expect(back.result.total_matches).toBe(1);
  expect((back.result.records as Rec[])[0].domain).toBe("nuclear");
});

/* ── frontier-gaps: the numbers that do not exist ───────────────────────── */

test("frontier-gaps carries the eight verdicts, so a missing number has an answer", async () => {
  const out = await get({ dataset_id: "frontier-gaps", limit: 20 });
  expect(out.isError).toBeUndefined();
  expect(out.result.total_matches).toBe(8);
  const by = Object.fromEntries((out.result.records as Rec[]).map((r) => [String(r.indicator_id), r]));
  for (const id of ["compute_pflops", "dc_announcements_12mo", "ai_talent_stock", "semi_imports_musd", "pub_ai_deployments", "renewable_mw", "cable_tbps", "cloud_regions"]) {
    expect(by[id]).toBeTruthy();
    expect(String(by[id].why).length).toBeGreaterThan(40);
  }
  // The four a user is most likely to ask for by name: retired, with a reason.
  expect(by.compute_pflops.verdict).toBe("retired");
  expect(String(by.compute_pflops.why)).toContain("FLOPs");
  expect(by.cable_tbps.verdict).toBe("retired");
  expect(by.pub_ai_deployments.verdict).toBe("retired");
  expect(by.cloud_regions.verdict).toBe("retired-pending-licence");
  // A retirement points at the real series that replaced it, where one exists.
  expect(by.compute_pflops.replaced_by).toEqual(["epoch_ai_compute_clusters", "epoch_h100_equivalents", "epoch_frontier_ai_datacenters"]);
  expect(by.cable_tbps.replaced_by).toEqual([]);
  // …and the one that survived says so rather than being quietly dropped.
  expect(by.renewable_mw.verdict).toBe("kept");
});

test("frontier-gaps: every replaced_by id is a real indicator in the live corpus", async () => {
  const out = await get({ dataset_id: "frontier-gaps", limit: 20 });
  const chl = (await data.readJson<Rec>("frontier-indicators/CHL.json"))!;
  const live = new Set((chl.indicators as Rec[]).map((i) => String(i.id)));
  for (const r of out.result.records as Rec[]) {
    for (const id of (r.replaced_by as string[]) ?? []) {
      // A pointer to a series that does not exist would send the model looking
      // for a number it can never fetch — and invite it to supply one.
      expect(live.has(id)).toBe(true);
    }
  }
  const one = await get({ dataset_id: "frontier-gaps", id: "cable_tbps" });
  expect(one.result.total_matches).toBe(1);
});

/* ── frontier-sources + the licence gate ────────────────────────────────── */

test("frontier-sources lists all cited sources with a licence and a deep link", async () => {
  const out = await get({ dataset_id: "frontier-sources", limit: 50 });
  expect(out.isError).toBeUndefined();
  expect(out.result.total_matches).toBe(42);
  const noTemplate: string[] = [];
  for (const r of out.result.records as Rec[]) {
    expect(r.source_key).toBeTruthy();
    expect(r.name).toBeTruthy();
    expect(["open", "cc-by", "share-alike"]).toContain(String(r.license));
    expect(String(r.counts).length).toBeGreaterThan(30);
    // A card's deep_link is a per-record URL TEMPLATE. Two sources publish no
    // per-record URL at all (Ember, IRENA), so the field is null rather than a
    // guessed landing page — and the assertion below proves their values are
    // still deep-linked at the CITATION level, which is what a reader clicks.
    if (r.deep_link == null) noTemplate.push(String(r.source_key));
    else expect(String(r.deep_link)).toStartWith("http");
  }
  expect(noTemplate.sort()).toEqual(["EMBER", "IRENA"]);
  const bra = (await data.readJson<Rec>("frontier-indicators/BRA.json"))!;
  const chips = new Map((bra.citations as ChatCitation[]).map((c) => [c.id, c]));
  const fromThose = (bra.indicators as Rec[]).filter((i) => noTemplate.includes(String(i.source_key)) && i.citation_id);
  expect(fromThose.length).toBeGreaterThan(0);
  for (const i of fromThose) expect(String(chips.get(String(i.citation_id))!.url)).toStartWith("http");
  const filtered = await get({ dataset_id: "frontier-sources", source: "EPOCH" });
  expect(Number(filtered.result.total_matches)).toBeGreaterThan(0);
  for (const r of filtered.result.records as Rec[]) expect(String(r.source_key)).toContain("EPOCH");
});

test("the licence gate: every source behind a baked value is redistributable", async () => {
  // Rule 4 of the honesty contract, asserted from the chat's own projection: a
  // `redistribute:false` provider may be cited but never baked. If one ever
  // reaches a value, it shows up here as a source_key with no licence card.
  const sources = (await get({ dataset_id: "frontier-sources", limit: 50 })).result.records as Rec[];
  const licensed = new Map(sources.map((s) => [String(s.source_key), String(s.license)]));
  const idx = (await data.readJson<Rec>("frontier-indicators/_index.json"))!;
  const used = new Set<string>();
  for (const iso of (idx.countries_by_sourced_values_desc as Rec[]).map((c) => String(c.iso3))) {
    const f = (await data.readJson<Rec>(`frontier-indicators/${iso}.json`))!;
    for (const i of f.indicators as Rec[]) {
      if (i.status === "sourced" || i.status === "sourced-zero") used.add(String(i.source_key));
    }
  }
  expect(used.size).toBeGreaterThan(0);
  for (const key of used) {
    expect(licensed.has(key)).toBe(true);
    expect(["open", "cc-by", "share-alike"]).toContain(licensed.get(key)!);
  }
  // The cite-only providers named in the rebuild carry no licence card and so
  // can never appear above.
  for (const provider of ["AWS", "AZURE", "GCP", "TELEGEO", "WIPO", "OECD", "RICYT"]) {
    expect([...used].some((k) => k.includes(provider))).toBe(false);
  }
});

/* ── routing: the model finds these without being told the id ───────────── */

test("search_corpus routes a frontier question to the corpus, and a missing number to its verdict", async () => {
  // No key, so this is the BM25 path — the same one that serves every request
  // when the semantic index is cold or drifting.
  const search = async (query: string) => {
    const o = (await executeGenericTool("search_corpus", { query, limit: 8 }, data, "es")) as { result: Rec };
    return ((o.result.hits ?? []) as Rec[]).map((h) => String(h.dataset_id ?? ""));
  };
  expect(await search("reactores nucleares operables")).toContain("frontier-domain");
  expect(await search("computadoras cuánticas en la región")).toContain("frontier-domain");
  // The one that matters most: a user asking for submarine-cable capacity has to
  // land on the record saying the figure does not exist. Before this dataset the
  // nearest hits were press signals about cable LANDINGS, from which a model
  // will happily manufacture a Tbps number.
  expect(await search("capacidad de cable submarino Tbps")).toContain("frontier-gaps");
});

/* ── completeness wiring ────────────────────────────────────────────────── */

test("the value-bearing frontier datasets are core; the metadata siblings are not", () => {
  // frontier-ranking / frontier-country ground a data diagnosis, so they keep
  // enforcing the depth contract…
  expect(DATA_CORE_DATASETS.has("frontier-ranking")).toBe(true);
  expect(DATA_CORE_DATASETS.has("frontier-country")).toBe(true);
  expect(DATASET_PILLAR["frontier-country"]).toBe("innovacion-soberania-tecnologica");
  // …while the three metadata surfaces carry no cited VALUE. An answer resting
  // on one of them ("no source publishes installed FLOPs") is a coverage
  // statement, and fencing it with pilots and a money read nobody asked for is
  // exactly the F5 overshoot the core set exists to avoid.
  for (const id of ["frontier-domain", "frontier-gaps", "frontier-sources"]) {
    expect(DATA_CORE_DATASETS.has(id)).toBe(false);
    expect(DATASET_PILLAR[id]).toBeUndefined();
  }
});
