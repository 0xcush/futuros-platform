import { expect, test } from "bun:test";
import { createInlineScanner, stripInlineMarkdown, type InlineSeg } from "./inline-emphasis";

const text = (segs: readonly InlineSeg[]) =>
  segs.map((s) => (s.kind === "link" ? s.label : s.text)).join("");

const one = (src: string) => createInlineScanner().scan(src);

/* ── delimiters are consumed, never printed ───────────────────────────── */

test("balanced bold and italic carry style, not asterisks", () => {
  const segs = one("un **retroceso** y una *mejora*");
  expect(text(segs)).toBe("un retroceso y una mejora");
  expect(segs.find((s) => s.kind === "text" && s.text === "retroceso")).toMatchObject({ bold: true });
  expect(segs.find((s) => s.kind === "text" && s.text === "mejora")).toMatchObject({ italic: true });
});

test("an UNCLOSED bold styles the rest of the run instead of printing `**`", () => {
  const segs = one("cerrando 2025 en **60.1/100, con trayectoria descendente.");
  expect(text(segs)).not.toContain("*");
  expect(segs.at(-1)).toMatchObject({ bold: true });
});

test("a stray closing `**` is swallowed, not shown", () => {
  expect(text(one("transparencia y anticorrupción** (44.6/100)"))).not.toContain("*");
});

/* ── state survives the span boundary a cite token introduces ─────────── */

test("bold opened before a cited figure closes after it", () => {
  const scanner = createInlineScanner();
  // "… en **" + "60.1/100" (the cite claim) + "**, con trayectoria…"
  const head = scanner.scan("cerrando 2025 en **", "6");
  expect(text(head)).toBe("cerrando 2025 en ");
  expect(scanner.state.bold).toBe(true);

  const claim = scanner.scan("60.1/100", "*");
  expect(claim.every((s) => s.kind === "text" && s.bold)).toBe(true);

  const tail = scanner.scan("**, con trayectoria descendente.");
  expect(text(tail)).toBe(", con trayectoria descendente.");
  expect(scanner.state.bold).toBe(false);
});

/* ── the two deliberate non-emphasis cases ────────────────────────────── */

test("arithmetic asterisks between spaces stay literal", () => {
  const segs = one("El cálculo es 5 * 3 * 2 por país.");
  expect(text(segs)).toBe("El cálculo es 5 * 3 * 2 por país.");
  expect(segs.some((s) => s.kind === "text" && s.italic)).toBe(false);
});

test("identifier underscores survive intact", () => {
  for (const id of ["wb_gdp_pc", "cohesion-social-inclusion__SLV"]) {
    const segs = one(`El indicador ${id} subió.`);
    expect(text(segs)).toContain(id);
    expect(segs.some((s) => s.kind === "text" && s.italic)).toBe(false);
  }
});

test("word-boundary underscore italics still work", () => {
  expect(one("Esto es _realmente_ importante.").find((s) => s.kind === "text" && s.italic))
    .toMatchObject({ text: "realmente" });
});

/* ── code spans and links ─────────────────────────────────────────────── */

test("backticked identifiers become code segments, emphasis-free", () => {
  const segs = one("Usá `wb_gdp_pc` para el PIB.");
  expect(segs.find((s) => s.kind === "code")).toMatchObject({ text: "wb_gdp_pc" });
});

test("markdown links keep href and label", () => {
  expect(one("ver [el atlas](/atlas/ARG) ahí").find((s) => s.kind === "link"))
    .toMatchObject({ label: "el atlas", href: "/atlas/ARG" });
});

test("bold survives around a link", () => {
  const segs = one("**ver [el atlas](/atlas/ARG)**");
  expect(segs.find((s) => s.kind === "link")).toMatchObject({ bold: true });
  expect(text(segs)).not.toContain("*");
});

/* ── plain-text projection ────────────────────────────────────────────── */

test("stripInlineMarkdown gives the prose a citation card can show", () => {
  expect(stripInlineMarkdown("**60.1/100**")).toBe("60.1/100");
  expect(stripInlineMarkdown("*Ley que promueve el uso de la IA*")).toBe("Ley que promueve el uso de la IA");
  expect(stripInlineMarkdown("wb_gdp_pc")).toBe("wb_gdp_pc");
});
