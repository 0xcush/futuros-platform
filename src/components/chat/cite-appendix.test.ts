// The citation appendix is the screenshot-ready proof surface of the ministry
// demo path. These pin its honesty contract:
//   - numbered refs match toBriefing for the same content
//   - an id with no record stays visible as a [?] row
//   - the collapsed "fuera del corpus" count excludes unresolved rows
//   - a landing page is never dressed up as the record link

import { expect, mock, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ChatCitation } from "@server/chat/types";

// `t` echoes the key AND its interpolation params: the appendix's summary
// qualifiers are counts, and a mock that swallowed `{n}` could not tell a
// correct count from a wrong one.
const tStub = (k: string, p?: Record<string, unknown>) => (p ? `${k}(${Object.values(p).join("|")})` : k);
// Keep every export the real module has. A partial mock is process-global in
// bun and strips `LANGS`, which then fails route imports that render the
// language switcher (linux CI, file order dependent).
mock.module("@/i18n/I18nProvider", () => ({
  LANGS: ["es", "en", "pt"],
  I18nProvider: ({ children }: { children: unknown }) => children,
  useLang: () => ({ lang: "es", setLang: () => {}, t: tStub }),
  useT: () => tStub,
}));

const { buildCiteAppendix, CiteAppendix } = await import("./CiteAppendix");
const { toBriefing } = await import("@/lib/chat-export");

const WB = "wb-sp-dyn-le00-in-mex-2024";
const cite = (id: string, over: Partial<ChatCitation> = {}): ChatCitation => ({
  id,
  source: "World Bank",
  title: "Life expectancy at birth",
  url: "https://data.worldbank.org/indicator/SP.DYN.LE00.IN?locations=MX",
  year: 2024,
  retrieved_at: "2026-01-15T00:00:00Z",
  ...over,
});

const LABELS = { sources: "Fuentes", you: "Tu", futuros: "Futuros", unverified: "sin registro" };

/** Titles in the order `toBriefing` numbers them (`[n] title`). */
function briefingTitles(content: string, citations: ChatCitation[]): string[] {
  const briefing = toBriefing([{ role: "assistant", content }], citations, LABELS);
  const body = briefing.split("\n\nFuentes:\n")[1] ?? "";
  const titles: string[] = [];
  for (const line of body.split("\n")) {
    const m = /^\[(\d+)\] (.*) \([^)]*\)$/.exec(line.split(" · ")[0]);
    if (!m) continue;
    expect(Number(m[1])).toBe(titles.length + 1);
    titles.push(m[2]);
  }
  return titles;
}

test("numbered refs equal the [n] toBriefing prints for the same content", () => {
  const gini = "wb-si-pov-gini-mex-2024";
  const content = `A 75,3 [[cite:${WB}]] · B 45,2 [[cite:${gini}]] · A otra vez [[cite:${WB}]].`;
  const citations = [
    cite(WB, { title: "Life expectancy at birth" }),
    cite(gini, { title: "Gini index", url: "https://data.worldbank.org/indicator/SI.POV.GINI?locations=MX" }),
  ];
  const rows = buildCiteAppendix(content, citations).filter((r) => r.state === "numbered");
  expect(rows.map((r) => r.ref)).toEqual([1, 2]);
  expect(rows.map((r) => r.title)).toEqual(briefingTitles(content, citations));
});

test("a case-varied id and a viz cite with a value keep the export's numbers", () => {
  const gini = "wb-si-pov-gini-mex-2024";
  const content =
    `A [[cite:ICR-bra]].\n` +
    '```futuros:viz {"kind":"bar","points":[{"label":"MX","value":45.2,"cite":"' + gini + '"}]}\n```\n' +
    `B [[cite:${WB}]].`;
  const citations = [
    cite("icr-bra", { title: "ICR Brasil", source: "Obs. Regulatorio" }),
    cite(gini, { title: "Gini index", url: "" }),
    cite(WB, { title: "Life expectancy at birth" }),
  ];
  const rows = buildCiteAppendix(content, citations);
  expect(rows.map((r) => r.state)).toEqual(["numbered", "numbered", "numbered"]);
  expect(rows.map((r) => [r.ref, r.title])).toEqual(
    briefingTitles(content, citations).map((title, i) => [i + 1, title]),
  );
  expect(rows[0].id).toBe("icr-bra");
  expect(rows[1].url).toContain("worldbank.org");
});

test("unresolved ids stay visible as [?] rows and are not numbered", () => {
  const content = `Mexico: 75,3 anos [[cite:${WB}]] frente a 78 [[cite:ghost-id-2020]].`;
  const rows = buildCiteAppendix(content, [cite(WB)]);
  expect(rows.map((r) => r.state)).toEqual(["numbered", "unresolved"]);
  expect(rows[1].ref).toBeNull();
  expect(rows[1].id).toBe("ghost-id-2020");
  const html = renderToStaticMarkup(
    createElement(CiteAppendix, { content, citations: [cite(WB)] }),
  );
  expect(html).toContain("[?]");
  expect(html).toContain("ghost-id-2020");
  expect(html).toContain("components-chat-CiteAppendix.unresolved_count(1)");
});

test("the external count excludes unresolved rows", () => {
  const content = `A 75,3 [[cite:${WB}]] · B 12 [[cite:web-a-com-2026]] · C 9 [[cite:web-ghost]].`;
  const html = renderToStaticMarkup(
    createElement(CiteAppendix, {
      content,
      citations: [
        cite(WB),
        cite("web-a-com-2026", { source: "a.com", title: "A", external: true }),
      ],
    }),
  );
  expect(html).toContain("components-chat-CiteAppendix.external_count(1)");
  expect(html).toContain("components-chat-CiteAppendix.unresolved_count(1)");
  expect(html).not.toContain("components-chat-CiteAppendix.external_count(2)");
});

test("a portal-grade row has no url and opens the drawer instead of linking", () => {
  const content = `Ley de Transicion Energetica [[cite:mex-lte-2015]].`;
  const citations = [cite("mex-lte-2015", { source: "LTE", title: "Ley de Transicion Energetica", url: "" })];
  const rows = buildCiteAppendix(content, citations);
  expect(rows[0].url).toBeUndefined();
  expect(rows[0].state).toBe("numbered");
  const html = renderToStaticMarkup(createElement(CiteAppendix, { content, citations }));
  expect(html).toContain("components-chat-CiteAppendix.no_link");
  expect(html).toMatch(/<button[^>]*>[^<]*components-chat-CiteAppendix\.no_link/);
  expect(html).not.toContain("metodologia");
});

test("an all-corpus answer carries no external qualifier", () => {
  const content = `A 75,3 [[cite:${WB}]].`;
  const html = renderToStaticMarkup(createElement(CiteAppendix, { content, citations: [cite(WB)] }));
  expect(html).toContain("components-chat-CiteAppendix.summary(1)");
  expect(html).not.toContain("components-chat-CiteAppendix.external_count");
});

test("two external rows disclose the count, not a bare flag", () => {
  const content = `A 75,3 [[cite:${WB}]] · B 12 [[cite:web-a-com-2026]] · C 9 [[cite:web-b-com-2026]].`;
  const html = renderToStaticMarkup(
    createElement(CiteAppendix, {
      content,
      citations: [
        cite(WB),
        cite("web-a-com-2026", { source: "a.com", title: "A", external: true }),
        cite("web-b-com-2026", { source: "b.com", title: "B", external: true }),
      ],
    }),
  );
  expect(html).toContain("components-chat-CiteAppendix.external_count(2)");
  expect(html).toContain("components-chat-CiteAppendix.external_tag");
});

test("no cites yields no rows and the component renders nothing", () => {
  expect(buildCiteAppendix("Sin cifras citadas.", [])).toEqual([]);
  const html = renderToStaticMarkup(
    createElement(CiteAppendix, { content: "Sin cifras citadas.", citations: [] }),
  );
  expect(html).toBe("");
});

test("a viz cite with no value stays visible and unnumbered", () => {
  const gini = "wb-si-pov-gini-mex-2024";
  const content =
    `Prosa [[cite:${WB}]].\n` +
    '```futuros:viz {"kind":"bar","points":[{"label":"MX","cite":"' + gini + '"}]}\n```';
  const citations = [
    cite(WB, { title: "Life expectancy at birth" }),
    cite(gini, { title: "Gini index", url: "https://data.worldbank.org/indicator/SI.POV.GINI?locations=MX" }),
  ];
  const rows = buildCiteAppendix(content, citations);
  expect(rows.map((r) => r.state)).toEqual(["numbered", "unexported"]);
  expect(rows[0].ref).toBe(1);
  expect(rows[1].ref).toBeNull();
  expect(rows[1].id).toBe(gini);
  expect(briefingTitles(content, citations)).toEqual(["Life expectancy at birth"]);
});
