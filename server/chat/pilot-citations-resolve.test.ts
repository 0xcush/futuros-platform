// resolveGlobal must be case-insensitive: an upcased ISO tail in a [[cite:]]
// token still has to pull the catalog record, or CiteRef (post letter F) shows
// "Referencia no disponible" for data that is sitting in citations.json.

import { expect, test } from "bun:test";
import type { DataSource } from "./data.js";
import { resolveGlobal } from "./pilot-citations.js";

const CATALOG = [
  {
    id: "wb-si-pov-gini-arg-2024",
    source: "World Bank Open Data",
    title: "Coeficiente de Gini · Argentina, 2024",
    url: "https://data.worldbank.org/indicator/SI.POV.GINI?locations=AR",
    year: 2024,
  },
];

const data: DataSource = {
  readJson: async (path: string) => (path === "citations.json" ? CATALOG : null),
} as DataSource;

test("resolveGlobal finds a catalog row despite an upcased ISO tail", async () => {
  const hits = await resolveGlobal(data, ["wb-si-pov-gini-ARG-2024"]);
  expect(hits).toHaveLength(1);
  expect(hits[0]!.id).toBe("wb-si-pov-gini-arg-2024");
  expect(hits[0]!.source).toBe("World Bank Open Data");
});

test("resolveGlobal dedupes case variants of the same id", async () => {
  const hits = await resolveGlobal(data, [
    "wb-si-pov-gini-arg-2024",
    "wb-si-pov-gini-ARG-2024",
  ]);
  expect(hits).toHaveLength(1);
});

test("resolveGlobal returns nothing for an unknown id", async () => {
  expect(await resolveGlobal(data, ["zzz-not-a-source"])).toEqual([]);
});
