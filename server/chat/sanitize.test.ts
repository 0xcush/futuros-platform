// Dash-sanitizer contract: each rule of the replacement spec, the streaming
// equivalence property (any chunking of a string yields the whole-text
// result), and the truncation tail tidy. Run with `bun test`.

import { test, expect } from "bun:test";
import { createDeltaSanitizer, sanitizeDashes, tidyTruncatedTail } from "./sanitize.js";

// ---------------------------------------------------------------------------
// Rule (a): spaced separators → ", "
// ---------------------------------------------------------------------------
test("spaced em dash becomes a comma", () => {
  expect(sanitizeDashes("el PIB creció — según CEPAL — un 3%")).toBe("el PIB creció, según CEPAL, un 3%");
});

test("spaced en dash becomes a comma", () => {
  expect(sanitizeDashes("alta cobertura – pero baja calidad")).toBe("alta cobertura, pero baja calidad");
});

test("spaced ASCII double hyphen becomes a comma", () => {
  expect(sanitizeDashes("un dato -- el que importa")).toBe("un dato, el que importa");
});

// ---------------------------------------------------------------------------
// Rule (b): unspaced dash between word chars → ", "
// ---------------------------------------------------------------------------
test("unspaced em dash between words splits with a comma", () => {
  expect(sanitizeDashes("crecimiento—9% anual")).toBe("crecimiento, 9% anual");
});

test("unspaced em dash between digits is NOT a kept range (en dash only)", () => {
  expect(sanitizeDashes("2024—2026")).toBe("2024, 2026");
});

// ---------------------------------------------------------------------------
// Rule (c): en dash digit range kept; spaced variant is a separator
// ---------------------------------------------------------------------------
test("unspaced en dash between digits is a range and survives", () => {
  expect(sanitizeDashes("2024–2026")).toBe("2024–2026");
  expect(sanitizeDashes("entre 2010–2015 subió")).toBe("entre 2010–2015 subió");
});

test("spaced en dash between digits is a separator, not a range", () => {
  expect(sanitizeDashes("2024 – 2026")).toBe("2024, 2026");
});

test("en dash after a digit but before a word is a separator", () => {
  expect(sanitizeDashes("2024–hoy")).toBe("2024, hoy");
});

// ---------------------------------------------------------------------------
// Rule (d): line-leading "— " is a list dash
// ---------------------------------------------------------------------------
test("line-leading em dashes become list dashes", () => {
  expect(sanitizeDashes("— primer punto\n— segundo punto")).toBe("- primer punto\n- segundo punto");
});

test("indented line-leading dash keeps its indent", () => {
  expect(sanitizeDashes("lista:\n  — anidado")).toBe("lista:\n  - anidado");
});

// ---------------------------------------------------------------------------
// Rules (e)+(f): hr lines and unspaced ASCII "--" are untouched
// ---------------------------------------------------------------------------
test("markdown hr line survives", () => {
  const s = "arriba\n\n---\n\nabajo";
  expect(sanitizeDashes(s)).toBe(s);
});

test("unspaced double hyphen (URLs, slugs) survives", () => {
  const s = "ver https://x.com/a--b y el slug foo--bar";
  expect(sanitizeDashes(s)).toBe(s);
});

test("spaced triple hyphen is not the ' -- ' target", () => {
  const s = "a --- b";
  expect(sanitizeDashes(s)).toBe(s);
});

test("half-spaced double hyphen (no trailing space) survives", () => {
  const s = "flag --verbose";
  expect(sanitizeDashes(s)).toBe(s);
});

// ---------------------------------------------------------------------------
// Rule (g): punctuation collision → space, not ", "
// ---------------------------------------------------------------------------
test("dash after a colon inserts a space, never ', '", () => {
  expect(sanitizeDashes("Nota: — el dato clave")).toBe("Nota: el dato clave");
});

test("dash after a period inserts a space, never ', '", () => {
  expect(sanitizeDashes("Fin. — Luego sigue")).toBe("Fin. Luego sigue");
});

test("no double spaces or ' ,' from multi-space dashes", () => {
  expect(sanitizeDashes("A  —  B")).toBe("A, B");
  expect(sanitizeDashes("A —  B — C")).toBe("A, B, C");
});

// ---------------------------------------------------------------------------
// Rule (h): table-cell context — placeholders and delimiter rows survive
// ---------------------------------------------------------------------------
test("em dash as a table null-value cell becomes a literal '-' cell, never a comma", () => {
  expect(sanitizeDashes("| Cuba | — | 2023 |")).toBe("| Cuba | - | 2023 |");
  expect(sanitizeDashes("| CRI | – | 97,1% |")).toBe("| CRI | - | 97,1% |");
});

test("GFM delimiter row '| -- | -- |' survives untouched", () => {
  const s = "| País | Valor |\n| -- | -- |\n| CRI | 97 |";
  expect(sanitizeDashes(s)).toBe(s);
});

test("unspaced dash glued to a pipe becomes a '-' cell", () => {
  expect(sanitizeDashes("| Cuba |—| 2023 |")).toBe("| Cuba |-| 2023 |");
});

// ---------------------------------------------------------------------------
// Dash piles: the skip absorbs trailing hyphen runs; attached content survives
// ---------------------------------------------------------------------------
test("a hyphen run inside a dash pile is absorbed (no ' -- ' ever leaks)", () => {
  expect(sanitizeDashes("La meta – -- ambiciosa")).toBe("La meta, ambiciosa");
  expect(sanitizeDashes("texto —-- otro")).toBe("texto, otro");
});

test("a hyphen attached to content after a separator survives intact", () => {
  expect(sanitizeDashes("word — -3% de caída")).toBe("word, -3% de caída");
  expect(sanitizeDashes("a — --verbose")).toBe("a, --verbose");
});

test("line-leading dash pile collapses to one list dash", () => {
  expect(sanitizeDashes("—- punto")).toBe("- punto");
});

// ---------------------------------------------------------------------------
// Streaming: boundary splits agree with the whole-text result
// ---------------------------------------------------------------------------
const PROPERTY_CASES = [
  "A — B",
  "A – B",
  "A -- B",
  "X—Y",
  "2024–2026",
  "2024 – 2026",
  "gasto 3.2% — arriba del promedio — según CEPAL",
  "— lista\n— otra",
  "arriba\n\n---\n\nabajo",
  "https://x.com/a--b y foo--bar",
  "Nota: — el dato",
  "rango 2010–2015 y 2020 — hoy",
  "cola con espacio — ",
  "termina en dash —",
  "termina en rango 2024–",
  "| Cuba | — | 2023 |",
  "| a | b |\n| -- | -- |\n| c | 1 |",
  "La meta – -- ambiciosa",
  "word — -3%",
  "—- punto",
];

test("PROPERTY: every 2-way split of every case equals the whole-text result", () => {
  for (const s of PROPERTY_CASES) {
    const whole = sanitizeDashes(s);
    for (let i = 0; i <= s.length; i++) {
      const z = createDeltaSanitizer();
      const got = z.push(s.slice(0, i)) + z.push(s.slice(i)) + z.flush();
      expect(`${i}:${got}`).toBe(`${i}:${whole}`);
    }
  }
});

test("PROPERTY: char-by-char streaming equals the whole-text result", () => {
  for (const s of PROPERTY_CASES) {
    const z = createDeltaSanitizer();
    let got = "";
    for (const ch of s) got += z.push(ch);
    got += z.flush();
    expect(got).toBe(sanitizeDashes(s));
  }
});

test("split inside ' -- ' resolves across the boundary", () => {
  const z = createDeltaSanitizer();
  expect(z.push("a -") + z.push("- b") + z.flush()).toBe("a, b");
});

test("split between the digits of an en-dash range keeps the range", () => {
  const z = createDeltaSanitizer();
  expect(z.push("2024–") + z.push("2026") + z.flush()).toBe("2024–2026");
});

test("en dash pending a range decision resolves as separator on flush", () => {
  const z = createDeltaSanitizer();
  expect(z.push("2024") + z.push("–") + z.flush()).toBe("2024,");
});

test("em dash at a delta edge resolves as separator", () => {
  const z = createDeltaSanitizer();
  expect(z.push("foo — ") + z.push("bar") + z.flush()).toBe("foo, bar");
});

test("line-leading dash split at the delta edge stays a list dash", () => {
  const z = createDeltaSanitizer();
  expect(z.push("\n—") + z.push(" item") + z.flush()).toBe("\n- item");
});

// ---------------------------------------------------------------------------
// Idempotence (finalization paths re-run the sanitizer on sanitized text)
// ---------------------------------------------------------------------------
test("sanitizeDashes is idempotent", () => {
  for (const s of PROPERTY_CASES) {
    const once = sanitizeDashes(s);
    expect(sanitizeDashes(once)).toBe(once);
  }
});

// ---------------------------------------------------------------------------
// tidyTruncatedTail
// ---------------------------------------------------------------------------
test("drops a final incomplete table row", () => {
  const t = "Intro.\n| Brasil | 12,3 [[cite:x]] |\n| Chile | 8";
  expect(tidyTruncatedTail(t)).toBe("Intro.\n| Brasil | 12,3 [[cite:x]] |");
});

test("keeps a final complete table row", () => {
  const t = "Intro.\n| Brasil | 12,3 |\n| Chile | 8,1 |";
  expect(tidyTruncatedTail(t)).toBe(t);
});

test("trims a short mid-sentence fragment back to the last terminator", () => {
  expect(tidyTruncatedTail("Primera frase completa. Y esto quedó a la mit")).toBe("Primera frase completa.");
});

test("keeps a long (≥240 char) trailing fragment untouched", () => {
  const t = `Frase. ${"palabra ".repeat(40)}sin cierre`;
  expect(tidyTruncatedTail(t)).toBe(t);
});

test("no terminator at all → unchanged (never trims the whole text)", () => {
  const t = "esto nunca terminó porque";
  expect(tidyTruncatedTail(t)).toBe(t);
});

test("clean endings are untouched (terminator, quote, colon, fence)", () => {
  for (const t of ["Todo bien.", 'dijo "listo"', "Detalle:", "texto.\n```futuros:viz\n{}\n```"]) {
    expect(tidyTruncatedTail(t)).toBe(t);
  }
});

test("incomplete row then mid-sentence fragment: both tidied", () => {
  const t = "Frase. Sigue una tabla\n| a | b";
  expect(tidyTruncatedTail(t)).toBe("Frase.");
});

test("never trims across a newline: completed cited bullets survive a truncation", () => {
  const t = "El panorama es claro. Detalle:\n- Brasil: 4,2% [[cite:wb-bra]]\n- México: 3,1% [[cite:wb-mex]]";
  expect(tidyTruncatedTail(t)).toBe(t);
});

test("a ']]' cite token and '%' count as clean endings", () => {
  for (const t of ["Crece 4,2% [[cite:wb-bra]]", "- Brasil: 4,2%"]) {
    expect(tidyTruncatedTail(t)).toBe(t);
  }
});

test("a severed row that is the WHOLE text is kept (never tidied to empty)", () => {
  expect(tidyTruncatedTail("| BRA | 4,2")).toBe("| BRA | 4,2");
});

test("tidyTruncatedTail is idempotent", () => {
  const cases = [
    "Intro.\n| Brasil | 12,3 |\n| Chile | 8",
    "Primera frase completa. Y esto quedó a la mit",
    "esto nunca terminó porque",
  ];
  for (const t of cases) {
    const once = tidyTruncatedTail(t);
    expect(tidyTruncatedTail(once)).toBe(once);
  }
});
