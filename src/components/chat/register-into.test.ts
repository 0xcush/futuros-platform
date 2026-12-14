// Session restore keeps citation RECORDS in chatStore, but CiteRef only
// resolves through CitationRegistryProvider. registerInto is the chokepoint
// that maps one into the other — share links and the panel rehydrate path
// both call it. Pin that a restored World Bank record stops looking dangling.

import { expect, test } from "bun:test";
import type { ChatCitation } from "@server/chat/types";
import type { Citation } from "@/types/parameter";
import { resolveCiteView } from "@/components/citations/CiteRef";
import { registerInto } from "./ChatPanel";

const WB: ChatCitation = {
  id: "wb-si-pov-gini-arg-2024",
  source: "World Bank Open Data",
  title: "Coeficiente de Gini · Argentina, 2024",
  url: "https://data.worldbank.org/indicator/SI.POV.GINI?locations=AR",
  retrieved_at: "2026-08-13T20:19:35.221Z",
  year: 2024,
};

test("registerInto feeds the registry CiteRef resolves against", () => {
  const map = new Map<string, Citation>();
  const register = (cs: Citation[]) => {
    for (const c of cs) map.set(c.id.toLowerCase(), c);
  };
  const registry = { resolve: (id: string) => map.get(id.toLowerCase()) };
  const t = (k: string) => k;

  expect(resolveCiteView(WB.id, undefined, undefined, registry, t).dangling).toBe(true);

  registerInto(register, [WB]);

  const view = resolveCiteView(WB.id, undefined, undefined, registry, t);
  expect(view.dangling).toBe(false);
  expect(view.title).toBe(WB.title);
  expect(view.publisher).toBe(WB.source);
  expect(view.yr).toBe(2024);
  expect(view.url).toContain("worldbank.org");
});

test("registerInto is case-insensitive on resolve (model-upcased ISO tail)", () => {
  const map = new Map<string, Citation>();
  registerInto(
    (cs) => {
      for (const c of cs) map.set(c.id.toLowerCase(), c);
    },
    [WB],
  );
  const registry = { resolve: (id: string) => map.get(id.toLowerCase()) };
  const t = (k: string) => k;
  const view = resolveCiteView("wb-si-pov-gini-ARG-2024", undefined, undefined, registry, t);
  expect(view.dangling).toBe(false);
  expect(view.title).toBe(WB.title);
});
