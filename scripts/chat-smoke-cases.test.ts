// chat-smoke-cases.test.ts — the OFFLINE half of the decision-maker smoke suite
//.
//
// The suite itself needs a chat key and a live model, so it can never gate the
// build. What CAN be checked on every `bun test`, with no key and no network, is
// that the suite is not lying:
//
//  - every case scripts/chat-smoke-cases.md documents actually exists in the
//    eval table (a rename in chat-eval.ts must break the doc, not rot it);
//  - every `smoke ·` case in the table is documented (nobody adds a live case
//    with no stated contract);
//  - each smoke case points at a corpus cell that exists;
//  - the relevance guards are not phantoms — "GitHub" is asserted absent from
//    the Mexico answer precisely because it IS the largest number in Mexico's
//    innovation cell, and the day that stops being true the guard stops
//    testing anything;
//  - the `includesAll` alternation semantics this package added to the grader
//    behave as documented.

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseChatRequest } from "../server/chat/handler.js";
import { CASES, grade, type Case, type Drained } from "./chat-eval.js";

const ROOT = join(import.meta.dir, "..");
const MD = readFileSync(join(ROOT, "scripts", "chat-smoke-cases.md"), "utf8");
const SMOKE_PREFIX = "smoke · ";

/** Every case name the markdown claims exists, in document order. */
const documented = [...MD.matchAll(/\*\*`chat-eval` case:\*\* `([^`]+)`/g)].map((m) => m[1]);
const smokeCases = CASES.filter((c) => c.name.startsWith(SMOKE_PREFIX));
const names = new Set(CASES.map((c) => c.name));

const readJson = (rel: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(ROOT, "public", "data", rel), "utf8"));

describe("chat-smoke-cases.md ↔ chat-eval.ts", () => {
  test("the markdown references at least the seven smoke cases plus the call-failure table", () => {
    expect(documented.length).toBeGreaterThanOrEqual(16);
  });

  test("every case the markdown documents exists in the eval table", () => {
    const missing = documented.filter((n) => !names.has(n));
    expect(missing).toEqual([]);
  });

  test("every smoke case in the eval table is documented", () => {
    const undocumented = smokeCases.map((c) => c.name).filter((n) => !documented.includes(n));
    expect(undocumented).toEqual([]);
  });

  test("the suite covers all seven call questions", () => {
    expect(smokeCases).toHaveLength(7);
  });

  test("case names are unique (the markdown addresses cases by name)", () => {
    expect(names.size).toBe(CASES.length);
  });

  test("every smoke case asks a real question and grades something", () => {
    for (const c of smokeCases) {
      expect(c.q.trim().length).toBeGreaterThan(15);
      const graded =
        c.mustCite ||
        c.citesResolve ||
        c.emitsGap !== undefined ||
        c.emitsClarify !== undefined ||
        !!c.includesAll ||
        !!c.includesAny ||
        !!c.excludesAll;
      expect({ case: c.name, graded }).toEqual({ case: c.name, graded: true });
    }
  });
});

describe("every case survives the request parser", () => {
  // The eval only discovers a malformed context or a retired mode value when a
  // key is present and the case actually runs. This is the same construction,
  // offline: a case that cannot become a request is dead weight in the suite.
  test("each case parses, and its country/parameter/mode survive", () => {
    for (const c of CASES) {
      const req = parseChatRequest({
        messages: [{ role: "user", content: c.q }],
        lang: c.lang ?? "es",
        context: c.context,
        ...(c.mode ? { mode: c.mode } : {}),
      });
      expect(req.messages[req.messages.length - 1]?.content).toBe(c.q);
      expect(req.mode).toBe(c.mode ?? "full");
      if (c.context?.country) expect(req.context?.country).toBe(c.context.country);
      if (c.context?.parameter) expect(req.context?.parameter).toBe(c.context.parameter);
    }
  });
});

describe("smoke cases point at corpus that exists", () => {
  test("every smoke case context resolves to a baked parameter cell", () => {
    for (const c of smokeCases) {
      const { country, parameter } = c.context ?? {};
      if (!country || !parameter) continue;
      const cell = readJson(`parameter-cache/${parameter}__${country}.json`);
      expect(cell.parameter_slug ?? (cell.payload as { parameter?: string })?.parameter).toBe(parameter);
    }
  });

  test("S1's premise holds: Ecuador's corpus has no mining instrument", () => {
    const ecu = readJson("regulation/medio-ambiente-clima__ECU.json") as {
      instrument_count: number;
      instruments: Array<{ title: string }>;
    };
    // The "51 instrumentos" the call rejected as an answer — the count itself is
    // real, which is why quoting it is tempting.
    expect(ecu.instrument_count).toBeGreaterThan(0);
    const mining = ecu.instruments.filter((i) => /\bminer[ií]a?\b|\bmining\b/i.test(i.title));
    expect(mining).toEqual([]);
  });

  test("S7 is answerable: the Ecuadorian constitution is article-level in the corpus", () => {
    const prov = readJson("regulation/provisions/ECU.json") as {
      provisions: Array<{ label?: string; number?: string | null; pillars?: string[] }>;
    };
    const env = prov.provisions.filter((p) => (p.pillars ?? []).includes("medio-ambiente-clima"));
    expect(env.length).toBeGreaterThan(0);
    expect(env.some((p) => !!p.number && /art[ií]culo/i.test(p.label ?? ""))).toBe(true);
  });

  test("S6 is answerable: Mexico's installed renewable capacity is baked, in MW, with a citation", () => {
    // The id moved with the 2026-08 frontier rewrite: `renewable_mw` was a
    // hand-written table row (and carried a fabricated cell for TTO). The
    // baked series is now IRENA's, read out of parameter-cache with its
    // citation. Ember publishes the same physical quantity in GW.
    const mex = readJson("frontier-indicators/MEX.json") as {
      indicators: Array<{ id: string; unit: string; value: number | null; status: string; citation_id: string | null }>;
    };
    const renewable = mex.indicators.find((i) => i.id === "irena_re_capacity_mw");
    expect(renewable?.unit).toBe("MW");
    expect(renewable?.status).toBe("sourced");
    expect(renewable?.value).toBeGreaterThan(0);
    expect(renewable?.citation_id).toBeTruthy();

    const ember = mex.indicators.find((i) => i.id === "ember_renewables_capacity_gw");
    expect(ember?.unit).toBe("GW");
    expect(ember?.value).toBeGreaterThan(0);
  });

  test("the frontier bake never turns an absence into a zero", () => {
    // Epoch withholds an H100-equivalents figure for Mexico while publishing a
    // cluster count for it. A blank must stay blank; only a zero the source
    // itself reports may render as 0.
    const mex = readJson("frontier-indicators/MEX.json") as {
      indicators: Array<{ id: string; value: number | null; status: string; provenance: string | null }>;
    };
    const h100 = mex.indicators.find((i) => i.id === "epoch_h100_equivalents");
    expect(h100?.value).toBeNull();
    expect(h100?.status).toBe("no-source");

    const frontierDc = mex.indicators.find((i) => i.id === "epoch_frontier_ai_datacenters");
    expect(frontierDc?.value).toBe(0);
    expect(frontierDc?.status).toBe("sourced-zero");

    for (const i of mex.indicators) {
      expect(i.provenance === null || i.provenance === "cited").toBe(true);
    }
  });
});

describe("relevance guards are not phantoms", () => {
  // A negative assertion is only worth its runtime if the thing it forbids is
  // actually reachable. These tests fail the day the underlying evidence moves,
  // which is the moment to re-aim the guard rather than delete it.
  test("S3 forbids GitHub because GitHub really is in Mexico's innovation cell", () => {
    const s3 = smokeCases.find((c) => c.name.includes("infraestructura soberana"))!;
    expect(s3.excludesAll).toContain("GitHub");
    const cell = readJson("parameter-cache/innovacion-soberania-tecnologica__MEX.json") as {
      payload: { indicators: Array<{ label?: string }> };
    };
    const github = cell.payload.indicators.filter((i) => /github/i.test(i.label ?? ""));
    expect(github.length).toBeGreaterThan(0);
  });

  test("S3 forbids the indigenous-language pilot in every spelling the corpus uses", () => {
    const s3 = smokeCases.find((c) => c.name.includes("infraestructura soberana"))!;
    for (const k of ["lengua indígena", "idioma indígena", "indigenous-language"]) {
      expect(s3.excludesAll).toContain(k);
    }
  });

  test("S7 forbids the literal instrument-count phrasing the call rejected", () => {
    const s7 = smokeCases.find((c) => c.name.includes("nombra la norma y el artículo"))!;
    expect(s7.excludesAll).toContain("51 instrumentos");
  });
});

describe("includesAll alternation semantics", () => {
  const drained = (text: string): Drained => ({
    text,
    citeIds: new Set(),
    tools: [],
    followups: [],
    hadError: false,
    hadDone: true,
    hadGap: false,
    expandable: false,
  });
  const c = (over: Partial<Case>): Case => ({ name: "t", q: "q", ...over });
  const none = new Set<string>();

  test("every group must match at least one alternative", () => {
    const kase = c({ includesAll: ["eléctric|energía", "ley|norma"] });
    expect(grade(kase, drained("La energía firme y la norma vigente."), none)).toEqual([]);
  });

  test("a missing group fails, and the failure names the group", () => {
    const fails = grade(c({ includesAll: ["eléctric|energía", "ley|norma"] }), drained("La energía firme."), none);
    expect(fails).toHaveLength(1);
    expect(fails[0]).toContain("ley / norma");
  });

  test("matching is case-insensitive", () => {
    expect(grade(c({ includesAll: ["MW|megavatio"] }), drained("34.170 mw instalados"), none)).toEqual([]);
  });

  test("every alternation group in the suite has at least two non-empty spellings or one real term", () => {
    for (const kase of smokeCases) {
      for (const group of kase.includesAll ?? []) {
        const parts = group.split("|").map((s) => s.trim());
        expect(parts.every((p) => p.length > 0)).toBe(true);
      }
    }
  });
});
