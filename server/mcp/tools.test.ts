// Tests for the MCP-only tools (get_series, resolve_citations), run against the
// REAL corpus like handler.test.ts (no network), plus a stub DataSource for the
// inline-citation drift path. Run with `bun test`.

import { test, expect } from "bun:test";
import { FsDataSource } from "../chat/data-fs.js";
import type { DataSource } from "../chat/data.js";
import { executeMcpExtraTool, isMcpExtraTool, MCP_EXTRA_TOOLS } from "./tools.js";
import { handleMcpMessage, MCP_TOOLS } from "./handler.js";

const data = new FsDataSource(`${import.meta.dir}/../../public/data`);
/* eslint-disable @typescript-eslint/no-explicit-any */

// Citation ids are vintage-stamped (…-mex-<latest_year>), so a corpus rebake
// renames them. Read the expected ids from the corpus instead of hardcoding.
async function corpusCitationId(iso: string): Promise<string> {
  const env = (await data.readJson<any>(`parameter-cache/salud__${iso}.json`))!;
  return env.payload.indicators.find((i: any) => i.id === "sp_dyn_le00_in").citation_id as string;
}

test("MCP_TOOLS exposes the extra tools with the lang param injected", () => {
  const byName = new Map(MCP_TOOLS.map((t) => [t.name, t]));
  for (const extra of MCP_EXTRA_TOOLS) {
    const t = byName.get(extra.name) as any;
    expect(t).toBeDefined();
    expect(t.inputSchema.properties.lang).toBeDefined();
  }
  expect(isMcpExtraTool("get_series")).toBe(true);
  expect(isMcpExtraTool("get_parameter_data")).toBe(false);
});

test("get_series returns the FULL cited country-year panel, not a tail", async () => {
  const [mexCite, colCite] = await Promise.all([corpusCitationId("MEX"), corpusCitationId("COL")]);
  const out = await executeMcpExtraTool("get_series", { parameter: "salud", indicator: "sp_dyn_le00_in", countries: ["MEX", "COL"] }, data, "es");
  expect(out.isError).toBeFalsy();
  const r = out.result as any;
  expect(r.panel.length).toBe(2);
  const mex = r.panel.find((p: any) => p.country === "MEX");
  expect(mex.rows.length).toBeGreaterThan(15); // full series (~2000 onward), beyond any 6-point tail
  expect(mex.rows[0].year).toBeLessThanOrEqual(2001);
  expect(mex.citation_id).toBe(mexCite);
  expect(mex.source).toBeTruthy();
  expect(mex.source_url).toContain("http");
  for (const row of mex.rows) {
    expect(Number.isInteger(row.year)).toBe(true);
    expect(Number.isFinite(row.value)).toBe(true);
  }
  // Every figure travels with a resolvable citation.
  const citeIds = out.citations.map((c) => c.id);
  expect(citeIds).toContain(mexCite);
  expect(citeIds).toContain(colCite);
});

test("get_series windows the panel with from_year/to_year (inclusive)", async () => {
  const out = await executeMcpExtraTool(
    "get_series",
    { parameter: "salud", indicator: "sp_dyn_le00_in", countries: ["MEX"], from_year: 2010, to_year: 2015 },
    data,
    "es",
  );
  const rows = (out.result as any).panel[0].rows;
  expect(rows.length).toBe(6);
  expect(rows[0].year).toBe(2010);
  expect(rows[rows.length - 1].year).toBe(2015);
});

test("get_series normalizes catalog args and dedupes case variants", async () => {
  const out = await executeMcpExtraTool(
    "get_series",
    { parameter: "Salud", indicator: "sp_dyn_le00_in", countries: ["mexico", "MEX"] },
    data,
    "es",
  );
  expect(out.isError).toBeFalsy();
  expect((out.result as any).panel.length).toBe(1); // both entries resolve to MEX, deduped
  expect((out.result as any).panel[0].country).toBe("MEX");
});

test("get_series localizes the indicator label from the metrics registry for lang=en", async () => {
  const es = await executeMcpExtraTool("get_series", { parameter: "salud", indicator: "sp_dyn_le00_in", countries: ["MEX"] }, data, "es");
  const en = await executeMcpExtraTool("get_series", { parameter: "salud", indicator: "sp_dyn_le00_in", countries: ["MEX"] }, data, "en");
  const esLabel = (es.result as any).panel[0].label;
  const enLabel = (en.result as any).panel[0].label;
  expect(esLabel).toBeTruthy();
  expect(enLabel).toBeTruthy();
  expect(enLabel).not.toBe(esLabel); // registry carries a distinct EN label for this indicator
  // Numbers and citations are language-independent.
  expect((en.result as any).panel[0].rows).toEqual((es.result as any).panel[0].rows);
});

test("get_series reports unavailable countries under missing, never invents them", async () => {
  const partial = await executeMcpExtraTool("get_series", { parameter: "salud", indicator: "sp_dyn_le00_in", countries: ["MEX", "XXX"] }, data, "es");
  expect(partial.isError).toBeFalsy();
  expect((partial.result as any).panel.length).toBe(1);
  expect((partial.result as any).missing.length).toBe(1);
  expect((partial.result as any).missing[0].country).toBe("XXX");

  const none = await executeMcpExtraTool("get_series", { parameter: "salud", indicator: "no_such_indicator", countries: ["MEX"] }, data, "es");
  expect(none.isError).toBe(true);
  expect((none.result as any).missing[0].note).toContain("no_such_indicator");
});

test("get_series rejects malformed calls with structured errors", async () => {
  const emptyWindow = await executeMcpExtraTool(
    "get_series",
    { parameter: "salud", indicator: "sp_dyn_le00_in", countries: ["MEX"], from_year: 2020, to_year: 2010 },
    data,
    "es",
  );
  expect(emptyWindow.isError).toBe(true);

  const noCountries = await executeMcpExtraTool("get_series", { parameter: "salud", indicator: "sp_dyn_le00_in", countries: [] }, data, "es");
  expect(noCountries.isError).toBe(true);

  const tooMany = await executeMcpExtraTool(
    "get_series",
    { parameter: "salud", indicator: "sp_dyn_le00_in", countries: ["MEX", "COL", "BRA", "ARG", "CHL", "PER", "ECU", "BOL", "URY"] },
    data,
    "es",
  );
  expect(tooMany.isError).toBe(true);

  const badId = await executeMcpExtraTool("get_series", { parameter: "salud", indicator: "DROP TABLE;", countries: ["MEX"] }, data, "es");
  expect(badId.isError).toBe(true);
});

test("get_series resolves an inline-only citation_id (registry drift) from payload.citations", async () => {
  // A cell whose citation record exists ONLY inline, not in citations.json —
  // the drift chat's get_parameter_data compensates for; get_series must too.
  const stub: DataSource = {
    readJson: async <T,>(rel: string): Promise<T | null> => {
      if (rel === "parameter-cache/salud__MEX.json") {
        return {
          status: "ready",
          payload: {
            geography_label: "México",
            indicators: [
              {
                id: "sp_dyn_le00_in",
                label: "Esperanza de vida",
                unit: "años",
                value: 75,
                citation_id: "inline-only-id",
                vintage_year: 2024,
                series: [
                  { year: 2023, value: 74.9 },
                  { year: 2024, value: 75 },
                ],
              },
            ],
            citations: [{ id: "inline-only-id", source: "World Bank", title: "LE MEX", url: "https://example.org/le" }],
          },
        } as T;
      }
      if (rel === "citations.json") return [] as T; // global registry lacks the id
      return null; // catalog + registry unavailable → normalization no-op
    },
  };
  const out = await executeMcpExtraTool("get_series", { parameter: "salud", indicator: "sp_dyn_le00_in", countries: ["MEX"] }, stub, "es");
  expect(out.isError).toBeFalsy();
  expect(out.citations.length).toBe(1);
  expect(out.citations[0].id).toBe("inline-only-id");
  expect(out.citations[0].url).toBe("https://example.org/le");
});

test("resolve_citations splits resolved vs unresolved and never fabricates a record", async () => {
  const mexCite = await corpusCitationId("MEX");
  const out = await executeMcpExtraTool("resolve_citations", { ids: [mexCite, "news-fake-xyz-0"] }, data, "es");
  expect(out.isError).toBeFalsy();
  const r = out.result as any;
  expect(r.resolved.length).toBe(1);
  expect(r.resolved[0].id).toBe(mexCite);
  expect(r.resolved[0].url).toContain("http");
  expect(r.resolved[0].source).toBeTruthy();
  expect(r.unresolved).toEqual(["news-fake-xyz-0"]);
  expect(r.note).toContain("global registry");
  expect(out.citations.length).toBe(1);
});

test("resolve_citations rejects empty and oversized id lists", async () => {
  expect((await executeMcpExtraTool("resolve_citations", { ids: [] }, data, "es")).isError).toBe(true);
  expect((await executeMcpExtraTool("resolve_citations", { ids: [42, "  "] }, data, "es")).isError).toBe(true);
  const oversized = Array.from({ length: 51 }, (_, i) => `id-${i}`);
  expect((await executeMcpExtraTool("resolve_citations", { ids: oversized }, data, "es")).isError).toBe(true);
});

test("tools/call dispatches the MCP-only tools end-to-end through the handler", async () => {
  const r = (await handleMcpMessage(
    {
      jsonrpc: "2.0",
      id: 10,
      method: "tools/call",
      params: { name: "get_series", arguments: { parameter: "salud", indicator: "sp_dyn_le00_in", countries: ["MEX"] } },
    },
    data,
  )) as any;
  expect(r.result.isError).toBeFalsy();
  const payload = JSON.parse(r.result.content[0].text);
  expect(payload.result.panel[0].rows.length).toBeGreaterThan(15);
  expect(payload.citations.length).toBeGreaterThan(0);
});
