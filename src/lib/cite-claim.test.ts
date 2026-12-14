import { expect, test } from "bun:test";
import { attachCiteSpans, splitTrailingClaim, stripSourceAttribution } from "./cite-claim";

test("attaches a number-plus-unit phrase like '2.171 por millón'", () => {
  const split = splitTrailingClaim("la tasa es (2.171 por millón ");
  expect(split.claim).toBe("2.171 por millón");
  expect(split.head).toContain("la tasa es (");
});

test("keeps percent, currency and arrow figures", () => {
  expect(splitTrailingClaim("subió 78,3% ").claim).toBe("78,3%");
  expect(splitTrailingClaim("alcanzó USD 21.800 M ").claim).toBe("USD 21.800 M");
  expect(splitTrailingClaim("cambio ↑ +0.3% ").claim).toBe("↑ +0.3%");
  expect(splitTrailingClaim("tasa 45.7 por 100 mil ").claim).toBe("45.7 por 100 mil");
});

test("only cites the nearest figure, not a whole clause", () => {
  const split = splitTrailingClaim("de 3,8 años frente al líder regional Chile (81,4 años) ");
  expect(split.claim).toBe("81,4 años");
  expect(split.head).toContain("Chile (");
});

test("end-anchored figures like '77,5 años' stay tight", () => {
  const split = splitTrailingClaim("la esperanza de vida es de 77,5 años ");
  expect(split.claim).toBe("77,5 años");
  expect(split.head).toContain("es de");
});

test("qualitative prose without a figure does not invent a cite span", () => {
  const split = splitTrailingClaim("En 1991 se promulgó la constitución. El régimen cerró el espacio cívico ");
  expect(split.claim).toBe("");
});

test("attachCiteSpans wraps the figure and drops the cite token", () => {
  const parts = attachCiteSpans("s (2.171 por millón [[cite:cepal-homicide-mex-2024]] ), pe");
  expect(parts).toEqual([
    { kind: "text", text: "s (" },
    { kind: "cite", ids: ["cepal-homicide-mex-2024"], claim: "2.171 por millón", trail: "" },
    { kind: "text", text: " ), pe" },
  ]);
});

test("consecutive cites on one span share ids", () => {
  const parts = attachCiteSpans("12,1 [[cite:wb-a]] [[cite:cepal-b]] después");
  const cite = parts.find((p) => p.kind === "cite");
  expect(cite).toEqual({
    kind: "cite",
    ids: ["wb-a", "cepal-b"],
    claim: "12,1",
    trail: "",
  });
});

test("two figures in one sentence each keep their own source", () => {
  const parts = attachCiteSpans("México 21,3 [[cite:src-a]] y Brasil 25,1 [[cite:src-b]].");
  const cites = parts.filter((p) => p.kind === "cite");
  expect(cites).toHaveLength(2);
  expect(cites[0]).toMatchObject({ ids: ["src-a"], claim: "21,3" });
  expect(cites[1]).toMatchObject({ ids: ["src-b"], claim: "25,1" });
});

test("a cite with nothing to attach does not invent a chip span", () => {
  const parts = attachCiteSpans("[[cite:lonely-id]]");
  expect(parts.some((p) => p.kind === "cite")).toBe(false);
});

test("inserts a space when prose runs into the cited figure (de285)", () => {
  const parts = attachCiteSpans("es de285 PFLOPs [[cite:dc-map]]");
  expect(parts).toEqual([
    { kind: "text", text: "es de " },
    { kind: "cite", ids: ["dc-map"], claim: "285 PFLOPs", trail: "" },
  ]);
});

test("inserts a space when cite token precedes a glued figure", () => {
  const parts = attachCiteSpans("es de[[cite:dc-map]]285 PFLOPs");
  expect(parts).toEqual([
    { kind: "text", text: "es de " },
    { kind: "cite", ids: ["dc-map"], claim: "285 PFLOPs", trail: "" },
  ]);
});

test("inserts a space for glued prose before figure (con380)", () => {
  const parts = attachCiteSpans("es con380 PFLOPs [[cite:dc-map]]");
  expect(parts).toEqual([
    { kind: "text", text: "es con " },
    { kind: "cite", ids: ["dc-map"], claim: "380 PFLOPs", trail: "" },
  ]);
});

test("keeps closing parentheses on the cite trail when glued to the figure", () => {
  const parts = attachCiteSpans("Chile (81,4 años) [[cite:wb-gap]]");
  expect(parts).toEqual([
    { kind: "text", text: "Chile (" },
    { kind: "cite", ids: ["wb-gap"], claim: "81,4 años", trail: ") " },
  ]);
});

test("closing parens after the cite token stay in trailing text", () => {
  const parts = attachCiteSpans("la tasa es (2.171 por millón [[cite:cepal-homicide-mex-2024]])");
  expect(parts).toEqual([
    { kind: "text", text: "la tasa es (" },
    { kind: "cite", ids: ["cepal-homicide-mex-2024"], claim: "2.171 por millón", trail: "" },
    { kind: "text", text: ")" },
  ]);
});

/* ── Anchor the STAT, never the vintage year ─────────────────────────────
 * Regression: `**99,4** (International IDEA · Global State of Democracy,
 * 2025)[[cite:…]]` underlined `2025` — the nearest trailing number — leaving
 * the figure the claim is actually about unlinked. */

test("a vintage year inside a source parenthetical never steals the anchor", () => {
  const parts = attachCiteSpans(
    "99,4 (International IDEA · Global State of Democracy, 2025)[[cite:idea-gsod-ury-2025]]",
  );
  const cite = parts.find((p) => p.kind === "cite");
  expect(cite).toMatchObject({ claim: "99,4", ids: ["idea-gsod-ury-2025"] });
});

test("a trailing year after a stat never steals the anchor", () => {
  const split = splitTrailingClaim("el PIB creció 2,1% en 2024 ");
  expect(split.claim).toBe("2,1%");
});

test("a bare year IS the anchor when the date is the claim", () => {
  const parts = attachCiteSpans("la ley fue promulgada en 2019 [[cite:ley-x]]");
  const cite = parts.find((p) => p.kind === "cite");
  expect(cite).toMatchObject({ claim: "2019" });
});

test("bold markers around the figure ride with the cited span", () => {
  const parts = attachCiteSpans("**99,4** [[cite:idea-gsod-ury-2025]]");
  expect(parts).toEqual([
    { kind: "cite", ids: ["idea-gsod-ury-2025"], claim: "**99,4**", trail: "" },
  ]);
});

test("EN: the stat is the anchor, not the publication year", () => {
  const parts = attachCiteSpans(
    "96,1 (Transparency International · CPI, 2025)[[cite:ti-cpi-chl-2025]]",
  );
  expect(parts.find((p) => p.kind === "cite")).toMatchObject({ claim: "96,1" });
});

test("PT: the stat is the anchor, not the publication year", () => {
  const parts = attachCiteSpans(
    "72,6 (Banco Mundial · Indicadores Mundiais de Governança, 2024)[[cite:wgi-jam-2024]]",
  );
  expect(parts.find((p) => p.kind === "cite")).toMatchObject({ claim: "72,6" });
});

test("the anchor rule alone picks the stat over the parenthetical vintage", () => {
  const split = splitTrailingClaim("99,4 (International IDEA · Global State of Democracy, 2025)");
  expect(split.claim).toBe("99,4");
});

/* ── The source parenthetical is redundant with the provenance card ──────
 * prompt.ts grounding rule 2 already forbids "(V-Dem 2026)" shorthand; this
 * is the enforcement, so publisher + vintage live only in the hover card. */

test("strips a publisher·title·year attribution before a cite token", () => {
  expect(
    stripSourceAttribution(
      "99,4 (International IDEA · Global State of Democracy, 2025)[[cite:idea-gsod-ury-2025]]",
    ),
  ).toBe("99,4[[cite:idea-gsod-ury-2025]]");
});

test("strips an attribution that wraps the cite token", () => {
  expect(
    stripSourceAttribution("51,9 (V-Dem · 2026 [[cite:vdem-2026]])"),
  ).toBe("51,9[[cite:vdem-2026]]");
});

test("keeps a parenthetical carrying a figure", () => {
  const s = "Chile (81,4 años) [[cite:wb-gap]]";
  expect(stripSourceAttribution(s)).toBe(s);
});

test("keeps a parenthetical naming a law", () => {
  const s = "la norma (Ley N° 26.743 · 2012) [[cite:ley-26743]]";
  expect(stripSourceAttribution(s)).toBe(s);
});

test("keeps a parenthetical that qualifies the claim", () => {
  const s = "la cobertura urbana (excluye zonas rurales) [[cite:x]]";
  expect(stripSourceAttribution(s)).toBe(s);
});

test("strips a short publisher,year attribution after a cite token", () => {
  expect(
    stripSourceAttribution("51% [[cite:ilo-informality-guy-2021]] (ILO, 2021)"),
  ).toBe("51% [[cite:ilo-informality-guy-2021]]");
});

test("strips (ILO, 2021) even when the figure was bolded", () => {
  expect(
    stripSourceAttribution("en **51%** [[cite:ilo-b]] (ILO, 2021)."),
  ).toBe("en **51%** [[cite:ilo-b]].");
});

test("keeps a parenthetical AFTER a cite when it is not an attribution", () => {
  const s = "tasa 12% [[cite:x]] (excluye zonas rurales)";
  expect(stripSourceAttribution(s)).toBe(s);
});

test("keeps the word break when the cite token is glued to the next word", () => {
  const parts = attachCiteSpans("En 2006 [[cite:evo]]**Evo Morales** asumió");
  const rebuilt = parts.map((p) => (p.kind === "text" ? p.text : p.claim + p.trail)).join("");
  expect(rebuilt).toBe("En 2006 **Evo Morales** asumió");
});

test("an English date anchors on its year, not on the day number", () => {
  const parts = attachCiteSpans("took office on May 8, 2026 [[cite:npr-fernandez]].");
  const rebuilt = parts.map((p) => (p.kind === "text" ? p.text : p.claim + p.trail)).join("");
  expect(rebuilt).toBe("took office on May 8, 2026.");
  expect(parts.find((p) => p.kind === "cite")).toMatchObject({ claim: "2026" });
});

test("a figure followed by a comma keeps the space that follows it", () => {
  const parts = attachCiteSpans("descubierta en 1545 [[cite:potosi]], financió el imperio");
  const rebuilt = parts.map((p) => (p.kind === "text" ? p.text : p.claim + p.trail)).join("");
  expect(rebuilt).toBe("descubierta en 1545, financió el imperio");
});

test("keeps the space before the figure when the head ends in punctuation", () => {
  const parts = attachCiteSpans("El total. 285 PFLOPs [[cite:dc-map]] hoy");
  const rebuilt = parts.map((p) => (p.kind === "text" ? p.text : p.claim + p.trail)).join("");
  expect(rebuilt).toBe("El total. 285 PFLOPs hoy");
});

test("prose between two unattachable cites is never dropped", () => {
  const src =
    "Sin cifras [[cite:a]]. La villa fue fundada en 1504 por Diego Velázquez de Cuéllar [[cite:b]]. Fin";
  const parts = attachCiteSpans(src);
  const rebuilt = parts.map((p) => (p.kind === "text" ? p.text : p.claim + p.trail)).join("");
  expect(rebuilt).toBe("Sin cifras. La villa fue fundada en 1504 por Diego Velázquez de Cuéllar. Fin");
});

test("a connector word ends the cited span — never a whole clause", () => {
  const parts = attachCiteSpans("abolió el ejército en 1949 y consagró esa decisión [[cite:cri-1949]].");
  expect(parts.find((p) => p.kind === "cite")).toMatchObject({ claim: "1949" });
  const rebuilt = parts.map((p) => (p.kind === "text" ? p.text : p.claim + p.trail)).join("");
  expect(rebuilt).toBe("abolió el ejército en 1949 y consagró esa decisión.");
});

test("EN: punctuation after the number ends the cited span", () => {
  const parts = attachCiteSpans("a junta that abolished the army in 1949, enshrining that decision [[cite:cri-1949]].");
  expect(parts.find((p) => p.kind === "cite")).toMatchObject({ claim: "1949" });
  const rebuilt = parts.map((p) => (p.kind === "text" ? p.text : p.claim + p.trail)).join("");
  expect(rebuilt).toBe("a junta that abolished the army in 1949, enshrining that decision.");
});

test("a dropped cite mid-trail does not strand a space before punctuation", () => {
  const parts = attachCiteSpans(
    "La guerra de 1948 marcó el rumbo hasta la nueva Constitución [[cite:a]]. El ahorro militar [[cite:b]].",
  );
  const rebuilt = parts.map((p) => (p.kind === "text" ? p.text : p.claim + p.trail)).join("");
  expect(rebuilt).not.toContain(" .");
  expect(rebuilt).toBe("La guerra de 1948 marcó el rumbo hasta la nueva Constitución. El ahorro militar.");
});

test("real units survive the connector cut", () => {
  expect(splitTrailingClaim("tasa 45.7 por 100 mil ").claim).toBe("45.7 por 100 mil");
  expect(splitTrailingClaim("alcanzó USD 21.800 M ").claim).toBe("USD 21.800 M");
});

test("attachCiteSpans underlines the stat once the attribution is stripped", () => {
  const parts = attachCiteSpans(
    "**99,4** (International IDEA · Global State of Democracy, 2025)[[cite:idea-gsod-ury-2025]]",
  );
  expect(parts).toEqual([
    { kind: "cite", ids: ["idea-gsod-ury-2025"], claim: "**99,4**", trail: "" },
  ]);
});

test("a bold PHRASE keeps the underline on the number alone", () => {
  const parts = attachCiteSpans(
    "captura el **52% del ingreso antes de impuestos** [[cite:wb-top10-guy]]",
  );
  // The cited span is the figure, not the clause the model chose to bold. The
  // bold still renders: `lib/inline-emphasis` carries it across the split.
  expect(parts.find((p) => p.kind === "cite")).toMatchObject({
    claim: "52%",
    ids: ["wb-top10-guy"],
  });
  // Nothing is dropped — the prose between the figure and the token survives.
  const rebuilt = parts.map((p) => (p.kind === "text" ? p.text : p.claim + p.trail)).join("");
  expect(rebuilt.trimEnd()).toBe("captura el **52% del ingreso antes de impuestos**");
  expect(rebuilt.match(/\*\*/g)?.length).toBe(2);
});

test("markers that HUG the figure still ride with it", () => {
  const parts = attachCiteSpans("y se mantiene en **51%** [[cite:ilo-b]]");
  expect(parts.find((p) => p.kind === "cite")).toMatchObject({ claim: "**51%**" });
});

test("Guyana-shaped answer strips the ILO shorthand and loses no bold", () => {
  const src =
    "el **52% del ingreso antes de impuestos** [[cite:wb-a]], y se mantiene en **51%** [[cite:ilo-b]] (ILO, 2021).";
  const parts = attachCiteSpans(src);
  const rebuilt = parts.map((p) => (p.kind === "text" ? p.text : p.claim + p.trail)).join("");
  expect(rebuilt).not.toContain("ILO");
  expect(rebuilt).toContain("**52% del ingreso antes de impuestos**");
  expect(rebuilt).toContain("**51%**");
});

/* ── the cited span is the number plus its unit, and nothing else ──────── */

const claimOf = (src: string): string =>
  attachCiteSpans(src).find((p) => p.kind === "cite")?.claim ?? "";

test("a verb after the number never joins the cited span", () => {
  // The live /atlas/ARG history underlined `1810 depuso`.
  expect(claimOf("La Revolución de Mayo de 1810 depuso al virrey [[cite:hist]]")).toBe("1810");
  for (const [src, want] of [
    ["Creada en 1776 bajo la Corona [[cite:c]]", "1776"],
    ["El default de 2001 tras la crisis [[cite:c]]", "2001"],
    ["O governo declarou em 1988 a nova carta [[cite:c]]", "1988"],
    ["Founded in 1535, it brought settlers [[cite:c]]", "1535"],
  ] as const) {
    expect(claimOf(src)).toBe(want);
  }
});

test("a real unit still rides with its number, in ES / PT / EN", () => {
  for (const [src, want] of [
    ["Esperanza de vida 77,5 años [[cite:c]]", "77,5 años"],
    ["Tasa de 2.171 por millón [[cite:c]]", "2.171 por millón"],
    ["Homicidios 45.7 por 100 mil [[cite:c]]", "45.7 por 100 mil"],
    ["Exportó USD 21.800 M [[cite:c]]", "USD 21.800 M"],
    ["Capacidad de 285 PFLOPs [[cite:c]]", "285 PFLOPs"],
    ["Potência de 48 MW [[cite:c]]", "48 MW"],
    ["Cobertura de 88,4% [[cite:c]]", "88,4%"],
    ["Cerró en 60.1/100 [[cite:c]]", "60.1/100"],
    ["Superávit de −5.1 puntos [[cite:c]]", "−5.1 puntos"],
    ["A população é de 12,3 milhões [[cite:c]]", "12,3 milhões"],
    ["Across 3.500 km² of forest [[cite:c]]", "3.500 km²"],
  ] as const) {
    expect(claimOf(src)).toBe(want);
  }
});

test("a unit word is never matched as the head of a longer word", () => {
  // `m` (metros) used to match the "m" of "mayo", `k` the "k" of anything.
  expect(claimOf("El 25 mayo de 1810 [[cite:c]]")).toBe("1810");
  expect(claimOf("Los 12 kilos de arroz [[cite:c]]")).toBe("12");
});

test("a proper noun that starts with a unit word stays out", () => {
  expect(claimOf("Independencia en 1776, Estados Unidos [[cite:c]]")).toBe("1776");
  expect(claimOf("En 1851 Ciudad de México creció [[cite:c]]")).toBe("1851");
});

/* ── the citation must belong to the clause it sits in ────────────────── */

test("a cite one clause later attaches to nothing rather than to a stale figure", () => {
  expect(attachCiteSpans(
    "En 1991 se promulgó la constitución. El régimen cerró el espacio cívico [[cite:c]]",
  ).some((p) => p.kind === "cite")).toBe(false);
});

test("a cite just past its own sentence's period still attaches", () => {
  expect(claimOf("El PIB creció 3,2%. [[cite:c]]")).toBe("3,2%");
});
