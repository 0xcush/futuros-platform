import { expect, test } from "bun:test";
import { attachLawSpans, buildLawAliasIndex, lawAliasesFromCitation } from "./cite-law";

test("lawAliasesFromCitation extracts LGPD and Lei reference", () => {
  const aliases = lawAliasesFromCitation({
    id: "BRA-justicia-estado-derecho-lgpd-lei-13-709-2018",
    title: "LGPD (Lei 13.709/2018)",
  });
  const needles = aliases.map((a) => a.needle.toLowerCase());
  expect(needles).toContain("lgpd");
  expect(needles.some((n) => n.includes("13.709"))).toBe(true);
});

test("attachLawSpans underlines bare LGPD when grounded in turn citations", () => {
  const index = buildLawAliasIndex([
    { id: "BRA-justicia-estado-derecho-lgpd-lei-13-709-2018", title: "LGPD (Lei 13.709/2018)" },
  ]);
  const parts = attachLawSpans("Brasil tiene la LGPD vigente desde 2020.", index);
  expect(parts).toEqual([
    { kind: "text", text: "Brasil tiene la " },
    { kind: "law", id: "BRA-justicia-estado-derecho-lgpd-lei-13-709-2018", claim: "LGPD" },
    { kind: "text", text: " vigente desde 2020." },
  ]);
});

test("attachLawSpans does not link law names absent from the citation payload", () => {
  const parts = attachLawSpans("México tiene la LGPD.", buildLawAliasIndex([]));
  expect(parts).toEqual([{ kind: "text", text: "México tiene la LGPD." }]);
});

test("table cell: Ley N° reference matches when instrument is grounded", () => {
  const index = buildLawAliasIndex([
    {
      id: "ARG-cur-cohesion-identidad-genero-26743",
      title: "Ley de Identidad de Género (Ley N° 26.743, 2012)",
    },
  ]);
  const parts = attachLawSpans("| Argentina | Ley N° 26.743 | vigente |", index);
  const law = parts.find((p) => p.kind === "law");
  expect(law).toMatchObject({ claim: "Ley N° 26.743", id: "ARG-cur-cohesion-identidad-genero-26743" });
});
