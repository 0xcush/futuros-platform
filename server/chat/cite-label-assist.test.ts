// First-use citation label assist tests (fake_cite, widened
// after remeasuring). The assist may ONLY dress a token with what a real record
// carries, so the negative space is most of the contract: no record, no
// usable source field, digits in the source, an existing nearby label, a
// fenced token — all must leave the text untouched. The assist
// fires more often (cap 28, introducer window 40 chars, corpus+external hostname
// fallback) without loosening any of those honesty gates.
// Pure fixtures, no network. Run with `bun test`.

import { test, expect } from "bun:test";
import { assistCiteLabels } from "./cite-label-assist.js";
import { verifyGrounding } from "./faithfulness.js";
import type { ChatCitation } from "./types.js";

const rec = (id: string, partial: Partial<ChatCitation> = {}): ChatCitation => ({
  id,
  source: "World Bank Open Data",
  title: "Tasa de finalización primaria",
  url: "https://data.worldbank.org/x",
  year: 2024,
  ...partial,
});

const mapOf = (...records: ChatCitation[]): Map<string, ChatCitation> =>
  new Map(records.map((r) => [r.id.toLowerCase(), r]));

test("a bare first use gains (source, year) beside the token; later uses stand alone", () => {
  const text =
    "La tasa es **95%** [[cite:wb-pry]]. Y la serie confirma la mejora: 95% otra vez [[cite:wb-pry]].";
  const out = assistCiteLabels(text, mapOf(rec("wb-pry")));
  expect(out).toContain("**95%** (World Bank Open Data, 2024) [[cite:wb-pry]]");
  // Exactly one label: the second use is untouched.
  expect(out.split("(World Bank Open Data, 2024)").length).toBe(2);
  expect(out).toContain("otra vez [[cite:wb-pry]]");
});

test("the model's own pairing wins: a nearby source name suppresses the assist", () => {
  const already = "Según World Bank SPI 2024, la puntuación subió [[cite:spi-wb]].";
  expect(assistCiteLabels(already, mapOf(rec("spi-wb", { source: "World Bank SPI" })))).toBe(already);
  // Cross-language naming counts too: "el Banco Mundial" pairs a record whose
  // source is written in English.
  const crossLang = "Según el Banco Mundial, la tasa es 95% [[cite:wb-pry]].";
  expect(assistCiteLabels(crossLang, mapOf(rec("wb-pry")))).toBe(crossLang);
});

test("no record, no usable source, or a digit-bearing source: never invent, never edit", () => {
  const text = "La tasa es 95% [[cite:mystery-id]].";
  // Id has no record at all (the [?]/salvage machinery owns it).
  expect(assistCiteLabels(text, mapOf(rec("other-id")))).toBe(text);
  // Record exists but carries neither a source nor a usable URL.
  expect(assistCiteLabels(text, mapOf(rec("mystery-id", { source: "", url: "" })))).toBe(text);
  expect(assistCiteLabels(text, mapOf(rec("mystery-id", { source: "", url: "https://futuros.xyz/x" })))).toBe(
    text,
  );
  // Non-year digits in the source would read as a new figure: skipped.
  expect(assistCiteLabels(text, mapOf(rec("mystery-id", { source: "9news portal" })))).toBe(text);
});

test("a CORPUS record with an empty or id-shaped source borrows its URL's hostname", () => {
  const text = "La tasa es 95% [[cite:wb-pry]].";
  // Empty source, public URL: the hostname is a server-side publisher field.
  expect(assistCiteLabels(text, mapOf(rec("wb-pry", { source: "" })))).toContain(
    "(data.worldbank.org, 2024) [[cite:wb-pry]]",
  );
  // Source that is just the slug again is as opaque as no source.
  expect(assistCiteLabels(text, mapOf(rec("wb-pry", { source: "wb-pry" })))).toContain(
    "(data.worldbank.org, 2024) [[cite:wb-pry]]",
  );
  // External with empty source but a public URL: hostname assist (post-or-raised).
  const ext = "El flujo cambió [[cite:web-abc]].";
  expect(
    assistCiteLabels(
      ext,
      mapOf(rec("web-abc", { source: "", external: true, url: "https://reuters.com/world/latam" })),
    ),
  ).toContain("reuters.com");
  // External empty + no URL still stays with [?]-salvage.
  expect(assistCiteLabels(ext, mapOf(rec("web-abc", { source: "", external: true, url: "" })))).toBe(ext);
  // The suppression check sees the SAME effective source: a hostname the
  // model already wrote beside the token is never doubled.
  const named = "La serie pública en data.worldbank.org respalda esta cifra puntual [[cite:wb-pry]].";
  expect(assistCiteLabels(named, mapOf(rec("wb-pry", { source: "" })))).toBe(named);
});

test("a family word far BEFORE the token no longer suppresses the assist", () => {
  // "informe" sits three clauses back, well outside the 40-char introducer
  // window; under the old full-window check it silently skipped the label.
  const text =
    "El informe regional que este análisis toma como punto de partida no cubre la brecha, y la adopción efectiva llegó a un nivel alto [[cite:odb-mex]].";
  const out = assistCiteLabels(text, mapOf(rec("odb-mex", { source: "Open Data Barometer" })));
  expect(out).toContain("(Open Data Barometer, 2024) [[cite:odb-mex]]");
  // The same family word right beside the token still counts as the model's
  // own pairing and suppresses the assist.
  const near = "Según el informe ODB la adopción subió [[cite:odb-mex]].";
  expect(assistCiteLabels(near, mapOf(rec("odb-mex", { source: "Open Data Barometer" })))).toBe(near);
});

test("a fenced occurrence does not consume first use: the prose occurrence still gains its label", () => {
  const text =
    '```futuros:viz\n{ "kind": "bar", "points": [{ "label": "x [[cite:wb-pry]]", "value": 1, "cite": "wb-pry" }] }\n```\n\nLa tasa es 95% [[cite:wb-pry]].';
  const out = assistCiteLabels(text, mapOf(rec("wb-pry")));
  expect(out).toContain("95% (World Bank Open Data, 2024) [[cite:wb-pry]]");
  // The fenced token itself stays untouched.
  expect(out).toContain('"label": "x [[cite:wb-pry]]"');
});

test("a token inside a viz fence is never edited", () => {
  const text =
    'Prose claim [[cite:wb-pry]].\n\n```futuros:viz\n{ "kind": "bar", "points": [{ "label": "x [[cite:wb-two]]", "value": 1, "cite": "wb-two" }] }\n```';
  const out = assistCiteLabels(text, mapOf(rec("wb-pry"), rec("wb-two", { source: "CEPALSTAT panel" })));
  expect(out).toContain("(World Bank Open Data, 2024) [[cite:wb-pry]]");
  expect(out).not.toContain("CEPALSTAT panel)");
});

test("table cells get the label inside the cell, and the row stays a valid row", () => {
  const text = "| País | Tasa |\n|---|---|\n| Paraguay | 95% [[cite:wb-pry]] |";
  const out = assistCiteLabels(text, mapOf(rec("wb-pry")));
  expect(out).toContain("| Paraguay | 95% (World Bank Open Data, 2024) [[cite:wb-pry]] |");
});

test("year falls back to the record date, and a year-less record labels source alone", () => {
  const dated = assistCiteLabels(
    "El flujo cambió [[cite:web-abc]].",
    mapOf(rec("web-abc", { source: "reuters.com", year: undefined, date: "2026-08-01", external: true })),
  );
  expect(dated).toContain("(reuters.com, 2026) [[cite:web-abc]]");
  const yearless = assistCiteLabels(
    "El flujo cambió [[cite:web-abc]].",
    mapOf(rec("web-abc", { source: "reuters.com", year: undefined, external: true })),
  );
  expect(yearless).toContain("(reuters.com) [[cite:web-abc]]");
});

test("the id probe is case-insensitive, like every other id set in the loop", () => {
  const out = assistCiteLabels("El índice marca 61 puntos [[cite:ICR-bra]].", mapOf(rec("icr-bra")));
  expect(out).toContain("(World Bank Open Data, 2024) [[cite:ICR-bra]]");
});

test("bounded: at most 28 labels per answer (raised from 20 post-or-raised)", () => {
  const ids = Array.from({ length: 32 }, (_, i) => `id-numero-${String.fromCharCode(97 + (i % 26))}${i}`);
  const text = ids.map((id, i) => `Claim ${i} vale mucho [[cite:${id}]].`).join(" ");
  const out = assistCiteLabels(text, mapOf(...ids.map((id) => rec(id))));
  expect(out.split("(World Bank Open Data, 2024)").length - 1).toBe(28);
});

test("figure accounting is unchanged: the label's bare year is context, not a figure", () => {
  const text = "La tasa es 95% [[cite:wb-pry]]. Un dato sin cita: 44%.";
  const out = assistCiteLabels(text, mapOf(rec("wb-pry")));
  const before = verifyGrounding(text, new Set(["wb-pry"]));
  const after = verifyGrounding(out, new Set(["wb-pry"]));
  expect(after.uncited_figures).toBe(before.uncited_figures);
  expect(after.cited_figures).toBe(before.cited_figures);
  expect(after.claims).toBe(before.claims);
});

test("pure and idempotent: a labeled answer is not labeled twice", () => {
  const text = "La tasa es 95% [[cite:wb-pry]].";
  const records = mapOf(rec("wb-pry"));
  const once = assistCiteLabels(text, records);
  expect(assistCiteLabels(once, records)).toBe(once);
});

// ── External ids: labelled on EVERY use, not just the first ──────────────────
// Grounding rule 2 says a bare [[cite:web-…]] "standing alone, in prose or in a
// table cell, is forbidden" — on EVERY use, not only the first. The backstop
// enforced first-use only, so it skipped exactly what the contract forbids: the
// full 50-question eval set carries 103 repeat `web-` uses, 54 of them bare.

test("an external repeat use is labelled too — the first-use rule does not apply to web- ids", () => {
  const text =
    "El pipeline llega a **4.705 MW** [[cite:web-grtoip]]. En un párrafo distinto la meta original era otra: **2.000 MW** [[cite:web-grtoip]].";
  const out = assistCiteLabels(text, mapOf(rec("web-grtoip", { source: "ess-news.com", external: true, year: 2026 })));
  expect(out.split("(ess-news.com, 2026)").length - 1).toBe(2);
});

test("a CORPUS repeat use still stands alone — every-use pairing is an external rule only", () => {
  const text = "La tasa es **95%** [[cite:wb-pry]]. En otra frase, la misma serie: **95%** [[cite:wb-pry]].";
  const out = assistCiteLabels(text, mapOf(rec("wb-pry")));
  expect(out.split("(World Bank Open Data, 2024)").length - 1).toBe(1);
});

test("the `web-` namespace alone is enough when the record arrived without the external flag", () => {
  const text = "Uno: **10** [[cite:web-abc]]. Dos: **20** [[cite:web-abc]].";
  const out = assistCiteLabels(text, mapOf(rec("web-abc", { source: "ess-news.com", year: 2026 })));
  expect(out.split("(ess-news.com, 2026)").length - 1).toBe(2);
});

test("a repeat use whose window already names the source is still left alone", () => {
  const text =
    "Uno: **10** [[cite:web-abc]]. Dos, según ess-news.com: **20** [[cite:web-abc]].";
  const out = assistCiteLabels(text, mapOf(rec("web-abc", { source: "ess-news.com", external: true, year: 2026 })));
  expect(out.split("(ess-news.com, 2026)").length - 1).toBe(1);
});

test("each table cell repeating one external id gets its own pointer", () => {
  const text = [
    "| País | Capacidad | Fuente |",
    "|---|---|---|",
    "| Chile | **4.705 MW** [[cite:web-abc]] | externa |",
    "| México | **5.000 MW** [[cite:web-abc]] | externa |",
  ].join("\n");
  const out = assistCiteLabels(text, mapOf(rec("web-abc", { source: "ess-news.com", external: true, year: 2026 })));
  expect(out.split("(ess-news.com, 2026)").length - 1).toBe(2);
});

test("external repeats have their OWN budget and never starve a corpus id's first use", () => {
  // 20 repeat uses of one external id (budget 16), then a fresh corpus id.
  const repeats = Array.from({ length: 21 }, (_, i) => `Dato ${i} vale **${i}0 MW** [[cite:web-abc]].`).join(" ");
  const text = `${repeats} Y al final el dato oficial fue **95%** [[cite:wb-pry]].`;
  const out = assistCiteLabels(
    text,
    mapOf(rec("web-abc", { source: "ess-news.com", external: true, year: 2026 }), rec("wb-pry")),
  );
  // first use + 16 budgeted repeats, and the corpus first use still lands.
  expect(out.split("(ess-news.com, 2026)").length - 1).toBe(17);
  expect(out).toContain("(World Bank Open Data, 2024)");
});

test("external every-use labelling stays idempotent", () => {
  const text = "Uno: **10** [[cite:web-abc]]. Dos: **20** [[cite:web-abc]].";
  const records = mapOf(rec("web-abc", { source: "ess-news.com", external: true, year: 2026 }));
  const once = assistCiteLabels(text, records);
  expect(assistCiteLabels(once, records)).toBe(once);
});

test("external labels add no figures for the grounding scan to count", () => {
  const text = "Uno: 10% [[cite:web-abc]]. Dos: 20% [[cite:web-abc]]. Sin cita: 44%.";
  const out = assistCiteLabels(text, mapOf(rec("web-abc", { source: "ess-news.com", external: true, year: 2026 })));
  const before = verifyGrounding(text, new Set(["web-abc"]));
  const after = verifyGrounding(out, new Set(["web-abc"]));
  expect(after.uncited_figures).toBe(before.uncited_figures);
  expect(after.cited_figures).toBe(before.cited_figures);
});
