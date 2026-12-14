/**
 * check-basedosdados.test.ts — proves the gate FAILS on each defect it claims to
 * catch. A gate nobody has watched fail is a gate nobody knows works.
 *
 * Each case builds a minimal store in a tmpdir, breaks exactly one thing, and
 * asserts the corresponding error. No network, no dependency on the committed
 * artifacts (which the last case does check, as a regression test on real data).
 */
import { expect, test, afterAll } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { validateBdStore } from "./check-basedosdados.ts";

const REPO = join(import.meta.dir, "..");
const made: string[] = [];
afterAll(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

const CITATION = {
  id: "bd-ibge-pib-municipio-2021",
  source: "Instituto Brasileiro de Geografia e Estatística · vía Base dos Dados",
  title: "PIB municipal — br_ibge_pib.municipio",
  url: "https://basedosdados.org/dataset/fcf025ca-8b19-4131-8e2d-5ddb12492347?table=fbbbe77e-d234-4113-8af5-98724a956943",
  origin_url: "https://sidra.ibge.gov.br/tabela/5938",
  producer: "IBGE",
  datasetId: "br_ibge_pib",
  tableId: "municipio",
  year: 2021,
  retrieved_at: "2026-09-04T00:00:00.000Z",
};

const PANEL = {
  vintages: { pib: 2021 },
  indicators: [{ key: "pib", year: 2021, citation_id: CITATION.id }],
  columns: ["id_municipio", "pib"],
  rows: [["3550308", 828980608000], ["3304557", 359634753000]],
};

const MANIFEST = {
  tables: [{
    key: "ibge-pib-municipio", producer: "IBGE", rows_read: 111400,
    citation_id: CITATION.id,
    download_url: "https://storage.googleapis.com/basedosdados-public/one-click-download/br_ibge_pib/municipio/municipio.csv.gz",
  }],
  blocked: [{
    bd_table: "br_me_siconfi.municipio_despesas_funcao",
    why_es: "Solo BigQuery. Requiere GCP_PROJECT_ID.",
    probe_sql: "SELECT COUNT(*) AS n FROM `basedosdados.br_me_siconfi.municipio_despesas_funcao`",
  }],
  artifacts: [{ path: "municipio/panel.json", rows: 2, bytes: 1 }],
};

/** Build a valid store, then apply `mutate` to break exactly one thing. */
function store(mutate?: (o: {
  manifest: any; cites: any[]; panel: any; global: any[];
}) => void): string {
  const root = mkdtempSync(join(tmpdir(), "bd-gate-"));
  made.push(root);
  const o = {
    manifest: structuredClone(MANIFEST),
    cites: [structuredClone(CITATION)],
    panel: structuredClone(PANEL),
    global: [structuredClone(CITATION)],
  };
  mutate?.(o);
  const w = (rel: string, data: unknown) => {
    const p = join(root, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, JSON.stringify(data, null, 2));
  };
  w("public/data/citations.json", o.global);
  w("public/data/basedosdados/_index.json", o.manifest);
  w("public/data/basedosdados/citations.json", o.cites);
  w("public/data/basedosdados/municipio/panel.json", o.panel);
  return root;
}

const errs = (root: string) => validateBdStore(root).errors.join(" | ");

test("an absent store is not a failure — an un-ingested checkout still builds", () => {
  const root = mkdtempSync(join(tmpdir(), "bd-gate-empty-"));
  made.push(root);
  const r = validateBdStore(root);
  expect(r.present).toBe(false);
  expect(r.errors).toEqual([]);
});

test("a correct store passes clean", () => {
  const r = validateBdStore(store());
  expect(r.present).toBe(true);
  expect(r.errors).toEqual([]);
  expect(r.citations).toBe(1);
  expect(r.refs).toBeGreaterThan(0);
});

test("FAILS when a citation does not deep-link a specific BD table", () => {
  expect(errs(store((o) => { o.cites[0].url = "https://basedosdados.org"; })))
    .toContain("deep-link");
  expect(errs(store((o) => {
    o.cites[0].url = "https://basedosdados.org/dataset/fcf025ca-8b19-4131-8e2d-5ddb12492347";
  }))).toContain("?table=");
});

test("FAILS when origin_url points back at the mirror instead of the producer", () => {
  expect(errs(store((o) => { o.cites[0].origin_url = "https://basedosdados.org/dataset/x"; })))
    .toContain("PRODUCING agency");
});

test("FAILS when origin_url is a bare landing page", () => {
  expect(errs(store((o) => { o.cites[0].origin_url = "https://sidra.ibge.gov.br/"; })))
    .toContain("bare landing");
});

test("FAILS when a citation is missing from the global catalogue", () => {
  expect(errs(store((o) => { o.global = []; }))).toContain("not merged into");
});

test("FAILS when a required citation field is absent", () => {
  expect(errs(store((o) => { delete o.cites[0].producer; }))).toContain("'producer'");
});

test("FAILS when a declared column is empty in EVERY row — the SICONFI defect", () => {
  const e = errs(store((o) => { for (const r of o.panel.rows) r[1] = null; }));
  expect(e).toContain("empty in every row");
  expect(e).toContain("selector bug");
});

test("PASSES when a column is merely sparse — a real data gap is not a bug", () => {
  expect(validateBdStore(store((o) => { o.panel.rows[0][1] = null; })).errors).toEqual([]);
});

test("FAILS when the manifest row count disagrees with the artifact", () => {
  expect(errs(store((o) => { o.manifest.artifacts[0].rows = 99; }))).toContain("manifest says 99");
});

test("FAILS when the manifest advertises an artifact that does not exist", () => {
  expect(errs(store((o) => { o.manifest.artifacts.push({ path: "uf/fantasma.json", rows: 1, bytes: 1 }); })))
    .toContain("does not exist");
});

test("FAILS when a row has the wrong number of cells for its columns", () => {
  expect(errs(store((o) => { o.panel.rows[0] = ["3550308"]; }))).toContain("cells for");
});

test("FAILS when an indicator carries no vintage or no citation", () => {
  expect(errs(store((o) => { delete o.panel.indicators[0].year; }))).toContain("no vintage year");
  expect(errs(store((o) => { delete o.panel.indicators[0].citation_id; }))).toContain("no citation_id");
});

test("FAILS when the per-indicator vintages block is missing or implausible", () => {
  expect(errs(store((o) => { o.panel.vintages = {}; }))).toContain("blended");
  expect(errs(store((o) => { o.panel.vintages.pib = 1492; }))).toContain("plausible year");
});

test("FAILS when a referenced citation_id does not resolve", () => {
  expect(errs(store((o) => { o.panel.indicators[0].citation_id = "bd-inventada-2021"; })))
    .toContain("does not resolve");
});

test("FAILS when a table's download_url is not the keyless public object", () => {
  expect(errs(store((o) => { o.manifest.tables[0].download_url = "https://example.com/x.csv"; })))
    .toContain("keyless public object");
});

test("FAILS when a blocked slice hides why it is blocked or ships no probe SQL", () => {
  expect(errs(store((o) => { o.manifest.blocked[0].why_es = "no disponible"; })))
    .toContain("GCP_PROJECT_ID");
  expect(errs(store((o) => { delete o.manifest.blocked[0].probe_sql; })))
    .toContain("probe SQL");
});

test("the COMMITTED store validates — regression test on the real artifacts", () => {
  if (!existsSync(join(REPO, "public/data/basedosdados/_index.json"))) return;
  const r = validateBdStore(REPO);
  expect(r.errors).toEqual([]);
  expect(r.tables).toBeGreaterThanOrEqual(6);
  expect(r.blocked).toBeGreaterThan(0);
});
