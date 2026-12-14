// Rendering tests for ChatMarkdown's fence handling and inline formatting.
// react-dom/server renders the same component tree the panel mounts, without a
// DOM: paragraphs, fences, and the truncation marker are all assertable as
// markup. Plain .ts (createElement, no JSX) because the app tsconfig only
// excludes *.test.ts from the production typecheck. Run with `bun test`.

import { test, expect, mock } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CHAT_STRINGS } from "./strings";

// I18nProvider's namespace auto-loader uses Vite's import.meta.glob, which does
// not exist under bun; stub the two hooks the chat components call. The mock
// must land before the component module evaluates, hence the dynamic import.
mock.module("@/i18n/I18nProvider", () => ({
  useLang: () => ({ lang: "es", setLang: () => {}, t: (k: string) => k }),
  useT: () => (k: string) => k,
}));
const { ChatMarkdown } = await import("./ChatMarkdown");

const render = (source: string, streaming = false) =>
  renderToStaticMarkup(createElement(ChatMarkdown, { source, lang: "es", streaming }));

const renderWithLaws = (
  source: string,
  lawCitations: { id: string; title?: string }[],
) => renderToStaticMarkup(createElement(ChatMarkdown, { source, lang: "es", lawCitations }));

/* ── unclosed futuros:* fences (client Stop mid-block) ────────────────── */

// The exact shape a Stop press mid-viz leaves in the transcript: an opener,
// then partial JSON, no closing fence.
const CUT_VIZ = [
  "El homicidio bajó en la región.",
  "",
  "```futuros:viz",
  '{"kind":"bar","title":"Homicidios","points":[{"label":"BRA","va',
].join("\n");

test("unclosed viz fence on the final render never dumps the partial JSON", () => {
  const html = render(CUT_VIZ, false);
  expect(html).toContain("El homicidio bajó en la región.");
  expect(html).toContain(CHAT_STRINGS.es.truncatedContent);
  expect(html).not.toContain("&quot;kind&quot;");
  expect(html).not.toContain("futuros:viz");
});

test("unclosed fence while still streaming hides the tail silently", () => {
  const html = render(CUT_VIZ, true);
  expect(html).toContain("El homicidio bajó en la región.");
  expect(html).not.toContain(CHAT_STRINGS.es.truncatedContent);
  expect(html).not.toContain("&quot;kind&quot;");
});

test("unclosed clarify and pilots fences are swallowed the same way", () => {
  for (const fence of ["clarify", "pilots"]) {
    const html = render(`Intro.\n\n\`\`\`futuros:${fence}\n{"question":"¿Qué`, false);
    expect(html).toContain(CHAT_STRINGS.es.truncatedContent);
    expect(html).not.toContain("question");
  }
});

test("a closed viz fence still renders the chart", () => {
  const html = render(
    [
      "Comparación regional.",
      "",
      "```futuros:viz",
      '{"kind":"bar","title":"Tasa","points":[{"label":"BRA","value":21.3},{"label":"MEX","value":25.1}]}',
      "```",
    ].join("\n"),
  );
  expect(html).toContain("chat-viz");
  expect(html).toContain("Tasa");
});

test("a wrong-shape viz spec (valid JSON, points as object) renders nothing and does not crash", () => {
  const html = render(
    ["Texto.", "", "```futuros:viz", '{"kind":"bar","points":{"label":"BRA","value":7}}', "```"].join("\n"),
  );
  expect(html).toContain("Texto.");
  expect(html).not.toContain("chat-viz");
});

/* ── inline italic vs snake_case identifiers ──────────────────────────── */

test("snake_case identifiers in prose keep their underscores", () => {
  const html = render("El indicador wb_gdp_pc y el dataset cohesion-social-inclusion__SLV subieron.");
  expect(html).toContain("wb_gdp_pc");
  expect(html).toContain("cohesion-social-inclusion__SLV");
  expect(html).not.toContain("<em>");
});

test("word-boundary italics still work", () => {
  const html = render("Esto es _realmente_ importante.");
  expect(html).toContain("<em>realmente</em>");
});

test("asterisk italics render as emphasis, not as literal asterisks", () => {
  // Law titles arrive this way — a table cell read "*Ley que promueve el uso
  // de la IA*" with the asterisks on screen.
  const html = render("Ley 31814 · *Ley que promueve el uso de la IA* (2023).");
  expect(html).toContain("<em>Ley que promueve el uso de la IA</em>");
  expect(html).not.toContain("*");
});

test("bold still wins over asterisk italics", () => {
  const html = render("**Perú y El Salvador.** El resto en trámite.");
  expect(html).toContain("<strong");
  expect(html).not.toContain("<em>");
});

test("a lone asterisk between spaces is left as text", () => {
  const html = render("El cálculo es 5 * 3 * 2 por país.");
  expect(html).toContain("5 * 3 * 2");
  expect(html).not.toContain("<em>");
});

test("backtick identifiers are untouched code spans", () => {
  const html = render("Usá `wb_gdp_pc` para el PIB.");
  expect(html).toContain("<code");
  expect(html).toContain("wb_gdp_pc");
});

/* ── canonical subheaders (.subhead) ──────────────────────────────────── */

test("heading levels # through #### all render as subhead h4s", () => {
  for (const hashes of ["#", "##", "###", "####"]) {
    const html = render(`${hashes} Contexto regional`);
    expect(html).toContain("<h4");
    expect(html).toContain("subhead");
    expect(html).toContain("Contexto regional");
    expect(html).not.toContain("#");
  }
});

test("a line that is entirely one bold token renders as a subhead heading", () => {
  const html = render("**Panorama regional**");
  expect(html).toContain("<h4");
  expect(html).toContain("subhead");
  expect(html).toContain("Panorama regional");
  expect(html).not.toContain("<strong");
});

test("bold-line headings drop a trailing colon, inside or outside the token", () => {
  for (const src of ["**Panorama regional:**", "**Panorama regional**:"]) {
    const html = render(src);
    expect(html).toContain("<h4");
    expect(html).toContain("Panorama regional</h4>");
    expect(html).not.toContain("Panorama regional:");
  }
});

test("bold inside a paragraph is NOT promoted to a heading", () => {
  const html = render("El **PIB per cápita** subió 2.1% en 2024.");
  expect(html).not.toContain("<h4");
  expect(html).toContain("<strong");
  expect(html).toContain("PIB per cápita");
});

test("a bolded key figure alone on its line stays a paragraph, never a subhead", () => {
  const plain = render("**USD 21.800 M**");
  expect(plain).not.toContain("<h4");
  expect(plain).toContain("<strong");
  // A cited bold figure stays a paragraph (never a subhead). The cite token
  // is attached to the figure itself — no [SOURCE] chip.
  const cited = render("**78,3% [[cite:wb-gdp-arg]]**");
  expect(cited).not.toContain("<h4");
  expect(cited).not.toContain("subhead");
  expect(cited).toContain("cite-ref--inline");
  expect(cited).toContain("78,3%");
  expect(cited).not.toMatch(/\[[A-Z]{2,}\]/);
});

test("a cited stat is underlined and never followed by a [SOURCE] chip", () => {
  const html = render("s (2.171 por millón [[cite:cepal-homicide-mex-2024]] ), pe");
  expect(html).toContain("cite-ref--inline");
  expect(html).toContain("2.171 por millón");
  expect(html).not.toContain("[CEPAL]");
  expect(html).not.toContain("cite-ref--sup");
  expect(html).not.toMatch(/\[[A-ZÁÉÍÓÚÑ]{2,}\]/);
});

test("consecutive cites on one figure share a single underlined span", () => {
  const html = render("12,1 [[cite:wb-a]] [[cite:cepal-b]] después");
  const anchors = html.match(/<a /g) ?? [];
  expect(anchors.length).toBe(1);
  expect(html).toContain("12,1");
  expect(html).not.toContain("[WB]");
  expect(html).not.toContain("[CEPAL]");
});

test("only the figure is underlined in a gap sentence, not the whole clause", () => {
  const html = render(
    "La brecha es de 3,8 años frente al líder regional Chile (81,4 años) [[cite:wb-gap]].",
  );
  expect(html).toContain("cite-ref--inline");
  expect(html).toContain("81,4 años");
  expect(html).not.toContain(">años frente al");
});

test("drops a trailing Fuente column and underlines values", () => {
  const html = render(
    [
      "| Indicador | Valor | Año | Fuente |",
      "|---|---|---|---|",
      "| Mortalidad infantil | 10,3 % | 2023 | [[cite:wb-inf-arg-2023]] |",
    ].join("\n"),
  );
  expect(html).not.toContain("Fuente");
  expect(html).toContain("cite-ref--inline");
  expect(html).toContain("10,3 %");
});

test("a bolded whole sentence alone on its line stays <strong>, never a subhead", () => {
  const html = render("**No tenemos ese dato en Futuros.**");
  expect(html).not.toContain("<h4");
  expect(html).toContain("<strong");
});

test("bold cite with parens renders strong without loose asterisks", () => {
  const html = render("**(2.171 por millón [[cite:cepal-homicide-mex-2024]] )**");
  expect(html).not.toContain("**");
  expect(html).toContain("<strong");
  expect(html).toContain("2.171 por millón");
  expect(html).toContain("cite-ref--inline");
});

test("bold cite mid-paragraph wraps prefix and figure in strong", () => {
  const html = render("El **PIB de 21,3% [[cite:src-a]]** subió.");
  expect(html).not.toContain("**");
  expect(html).toContain("<strong");
  expect(html).toContain("PIB de");
  expect(html).toContain("21,3%");
});

test("bold phrase before a cite renders strong without literal asterisks", () => {
  const html = render(
    "captura el **52% del ingreso antes de impuestos** [[cite:wb-top10]], y en **51%** [[cite:ilo-b]] (ILO, 2021).",
  );
  expect(html).not.toContain("**");
  expect(html).not.toContain("(ILO");
  expect(html).not.toContain("ILO, 2021");
  expect(html).toContain("<strong");
  // The bold survives the split (the scanner carries it across the cite), but
  // the UNDERLINE stays on the number — the phrase around it is not the claim.
  expect(html.replace(/<[^>]+>/g, "")).toContain("52% del ingreso antes de impuestos");
  expect(html).toContain("51%");
  expect(html).toContain("cite-ref--inline");
});

test("closing parens survive when cite splits parenthetical figures", () => {
  const html = render("Chile (81,4 años) [[cite:wb-gap]]");
  expect(html).toContain("Chile (");
  expect(html).toContain("81,4 años");
  expect(html).toMatch(/81,4 años<\/a>\)/);
});

test("glued prose before cited figure gets a word break (con380)", () => {
  const html = render("es con380 PFLOPs [[cite:dc-map]]");
  expect(html).toContain("es con ");
  expect(html).toContain("380 PFLOPs");
  expect(html).not.toContain("con380");
});

test("bare law name is underlined when grounded in turn citations", () => {
  const html = renderWithLaws("Brasil tiene la LGPD vigente desde 2020.", [
    { id: "BRA-justicia-estado-derecho-lgpd-lei-13-709-2018", title: "LGPD (Lei 13.709/2018)" },
  ]);
  expect(html).toContain("cite-ref--inline");
  expect(html).toContain("LGPD");
  expect(html).not.toMatch(/\[\[cite:/);
});

test("bare law names stay plain when not grounded in the turn", () => {
  const html = renderWithLaws("México tiene la LGPD.", []);
  expect(html).not.toContain("cite-ref--inline");
  expect(html).toContain("LGPD");
});

test("thematic break lines render as spacing, not prose", () => {
  const html = render("Intro.\n\n---\n\n**Indicadores clave**");
  expect(html).not.toContain("---");
  expect(html).toContain("Indicadores clave");
});

test("section subheads use extra top margin", () => {
  const html = render("**Panorama regional**");
  expect(html).toContain("mt-6");
});

/* ── reported 2026-09-12: the citation must sit under the NUMBER ───────── */

// The verdict paragraph as it shipped: `**60.1/100**[[cite:…]]` lost its
// citation entirely and printed the closing `**` mid-sentence, because the
// figure regex ate the asterisks into the cited span.
const VERDICT =
  "Argentina acumula un retroceso de **−5.1 puntos** [[cite:ird]] en el Índice de " +
  "Resiliencia Democrática (IRD) en los últimos cinco años, cerrando 2025 en " +
  "**60.1/100**[[cite:ird2]], con trayectoria descendente. El motor principal es el " +
  "colapso del sub-índice de **transparencia y anticorrupción** (44.6/100)[[cite:cpi]].";

/** Text of every inline-underlined citation, in order. */
const underlined = (html: string): string[] =>
  [...html.matchAll(/cite-ref--inline[^>]*>([\s\S]*?)<\/a>/g)].map((m) =>
    m[1].replace(/<[^>]+>/g, "").trim(),
  );

test("a bold figure glued to its cite keeps the citation and loses the asterisks", () => {
  const html = render(VERDICT);
  expect(underlined(html)).toEqual(["−5.1 puntos", "60.1/100", "44.6/100"]);
  expect(html).not.toContain("*");
  // The unicode minus rides with the figure instead of being stranded outside.
  expect(html).toContain("−5.1 puntos");
});

const IRD_TABLE = [
  "| Indicador | 2020 | 2023 | 2025 | Δ | Fuente |",
  "|---|---|---|---|---|---|",
  "| Democracia liberal (V-Dem, 0–1) | 0.634 | 0.695 | 0.524 | −17.6% | [[cite:vdem]] |",
  "| CPI Transparencia (0–100) | 42 | 37 | 36 | −14.3% | [[cite:cpi]] |",
].join("\n");

test("a row's citation lands under every year's value, never on the indicator name", () => {
  const html = render(IRD_TABLE);
  expect(underlined(html)).toEqual(["0.634", "0.695", "0.524", "42", "37", "36"]);
  // The scale bound inside "(V-Dem, 0–1)" is not a measurement — it must not
  // carry the underline, which is exactly what it did before.
  expect(html).not.toContain(">1</a>");
  expect(html).not.toContain(">100</a>");
  // The derived Δ is not a sourced figure either.
  expect(html).not.toContain(">−17.6%</a>");
});

test("a citation parked in the indicator cell is moved onto the values", () => {
  const html = render(
    [
      "| Indicador | 2020 | 2025 |",
      "|---|---|---|",
      "| Democracia liberal (V-Dem, 0–1)[[cite:vdem]] | 0.634 | 0.524 |",
    ].join("\n"),
  );
  expect(underlined(html)).toEqual(["0.634", "0.524"]);
  expect(html).toContain("Democracia liberal (V-Dem, 0–1)");
});

test("no answer surface ever prints a literal asterisk", () => {
  const sources = [
    "Cierra en **60.1/100, con trayectoria descendente.", // unclosed bold
    "transparencia y anticorrupción** (44.6/100).", // orphan closer
    "**Panorama** y *detalle* con `wb_gdp_pc` y 5 * 3.",
    VERDICT,
    IRD_TABLE,
  ];
  for (const src of sources) {
    // Arithmetic is the one asterisk that is content, not markup.
    expect(render(src).replace(/5 \* 3/g, "")).not.toContain("*");
  }
});
