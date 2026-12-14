// Pure-function tests for the GuIA / AIE decision pack. Run with `bun test`.
// Fixtures only — no network, no DOM.

import { test, expect } from "bun:test";
import type { ChatCitation, ChatLang, SseGapEvent, SseVerifyEvent } from "@server/chat/types";
import {
  GUIA_PACK_LABELS,
  GUIA_REFERENCES,
  GUIA_STAGE_MAP,
  toGuiaPack,
  type GuiaPackInput,
} from "./guia-pack";

const CITES: ChatCitation[] = [
  { id: "wb-gini-pry-2024", source: "World Bank", title: "Gini index — Paraguay, 2024", url: "https://data.worldbank.org/x", year: 2024 },
  { id: "news-educacion-pry-0", source: "gestioneducativa.net", title: "Reforma docente | fase 2", url: "https://gestioneducativa.net/y", year: 2026 },
  { id: "unused-1", source: "IMF", title: "WEO", url: "https://imf.org/z", year: 2025 },
];

const INPUT: GuiaPackInput = {
  question: "¿Cómo está la desigualdad en Paraguay?",
  answer:
    "El Gini es 43,5 [[cite:wb-gini-pry-2024]]. Hay reformas en curso [[cite:news-educacion-pry-0]].",
  citations: CITES,
  generatedAt: "2026-09-02",
};

const VERIFY: SseVerifyEvent = {
  claims: 4,
  traceable: 3,
  sources: 2,
  unverified_ids: ["imf-weo-pry-9"],
  uncited_figures: 2,
  contradictions: 0,
  values_confirmed: 1,
  values_checked: 2,
  fabricated_terms: ["tasa concesional 2,1%"],
};

const GAP: SseGapEvent = {
  id: "gap-1",
  country: "PRY",
  pillar: "educacion",
  empty: ["get_dataset:regulation", "get_news"],
  persisted: true,
};

/* ── §1 brief ─────────────────────────────────────────────────────────── */

test("pack carries question, numbered refs and purpose placeholder", () => {
  const md = toGuiaPack(INPUT, "es");
  expect(md).toContain("¿Cómo está la desigualdad en Paraguay?");
  expect(md).toContain("El Gini es 43,5 [1]");
  expect(md).toContain("Hay reformas en curso [2]");
  expect(md).not.toContain("[[cite:");
  // purpose left blank for the human, never guessed
  expect(md).toContain("Propósito / uso previsto:** ____");
});

test("a provided purpose line is used verbatim", () => {
  const md = toGuiaPack({ ...INPUT, purpose: "Sustentar el memo M-77" }, "es");
  expect(md).toContain("Propósito / uso previsto:** Sustentar el memo M-77");
});

test("futuros:* fences (viz, pilots) never leak into the pack", () => {
  const answer =
    'Dato [[cite:wb-gini-pry-2024]].\n\n```futuros:viz\n{"kind":"bar","points":[{"label":"PRY","value":43.5,"cite":"news-educacion-pry-0"}]}\n```\n\n```futuros:pilots\n{"lead":"x","pilots":["a-b"]}\n```\n\nCierre.';
  const md = toGuiaPack({ ...INPUT, answer }, "es");
  expect(md).not.toContain("futuros:viz");
  expect(md).not.toContain("futuros:pilots");
  expect(md).not.toContain('"kind"');
  expect(md).not.toContain('"lead"');
});

/* ── §2 cited appendix ────────────────────────────────────────────────── */

test("appendix lists only cited sources, with year and URL", () => {
  const md = toGuiaPack(INPUT, "es");
  expect(md).toContain("| [1] | World Bank |");
  expect(md).toContain("| 2024 | https://data.worldbank.org/x |");
  expect(md).toContain("| [2] | gestioneducativa.net |");
  // uncited session records stay out
  expect(md).not.toContain("IMF");
  expect(md).not.toContain("unused-1");
});

test("pipes in citation fields are escaped so the table survives", () => {
  const md = toGuiaPack(INPUT, "es");
  expect(md).toContain("Reforma docente \\| fase 2");
});

test("a chart-only citation appears as an unnumbered appendix row", () => {
  const answer =
    'Texto [[cite:wb-gini-pry-2024]].\n\n```futuros:viz\n{"points":[{"cite":"news-educacion-pry-0"}]}\n```';
  const md = toGuiaPack({ ...INPUT, answer }, "es");
  expect(md).toContain("| [1] | World Bank |");
  expect(md).toContain("| gráfico | gestioneducativa.net |");
  expect(md).not.toContain("| [2] |");
});

test("web-external citations are marked and never flattened into corpus rows", () => {
  const cites: ChatCitation[] = [
    ...CITES,
    { id: "web-perplexity-1", source: "Reuters", title: "Nota externa", url: "https://reuters.com/a", year: 2026, external: true },
  ];
  const answer = "Dato [[cite:wb-gini-pry-2024]] y web [[cite:web-perplexity-1]].";
  const md = toGuiaPack({ ...INPUT, citations: cites, answer }, "es");
  expect(md).toContain("| [1] | World Bank | corpus |");
  expect(md).toContain("| [2] | Reuters | **web (externa)** |");
  expect(md).toContain(GUIA_PACK_LABELS.es.externalNote);
});

test("a corpus-only answer carries no external-source warning", () => {
  const md = toGuiaPack(INPUT, "es");
  expect(md).not.toContain(GUIA_PACK_LABELS.es.externalNote);
});

test("an answer with no citations gets the honest no-sources line", () => {
  const md = toGuiaPack({ ...INPUT, answer: "Sin datos citables." }, "es");
  expect(md).toContain("no cita fuentes del corpus");
  expect(md).not.toContain("| [1] |");
});

/* ── §3 declared gaps ─────────────────────────────────────────────────── */

test("gap section reports verification misses and empty corpus queries", () => {
  const md = toGuiaPack({ ...INPUT, verification: VERIFY, gap: GAP }, "es");
  // grounding summary
  expect(md).toContain("3/4 afirmaciones citadas trazables");
  expect(md).toContain("1/2 cifras verificadas");
  // the bullets, all sourced from the turn's own events
  expect(md).toContain("`imf-weo-pry-9`");
  expect(md).toContain("`get_dataset:regulation`, `get_news`");
  expect(md).toContain("(PRY · educacion)");
  expect(md).toContain("2 cifra(s) sin fuente citada");
  expect(md).toContain("tasa concesional 2,1%");
  // signals present → the "none recorded" line must NOT appear, and the
  // verify event ran → no "check did not run" disclaimer either
  expect(md).not.toContain(GUIA_PACK_LABELS.es.gapsNone);
  expect(md).not.toContain(GUIA_PACK_LABELS.es.gapNoVerification);
});

const CLEAN_VERIFY: SseVerifyEvent = {
  claims: 2,
  traceable: 2,
  sources: 2,
  unverified_ids: [],
  uncited_figures: 0,
  contradictions: 0,
  values_confirmed: 0,
  values_checked: 0,
};

test("clean verification → explicit none-recorded line, nothing invented", () => {
  const md = toGuiaPack({ ...INPUT, verification: CLEAN_VERIFY }, "es");
  expect(md).toContain(GUIA_PACK_LABELS.es.gapsNone);
  expect(md).toContain("no garantiza cobertura total del corpus");
  expect(md).not.toContain("Consultas al corpus sin resultados");
});

test("absent verification is declared — never passed off as a clean check", () => {
  const md = toGuiaPack(INPUT, "es");
  expect(md).toContain(GUIA_PACK_LABELS.es.gapNoVerification);
  expect(md).not.toContain(GUIA_PACK_LABELS.es.gapsNone);
});

// The three gap states must stay mutually exclusive in every locale, because
// each makes a different promise to a reviewer: "no check ran" (declare the
// absence), "check ran, nothing recorded" (gapsNone asserts the check RAN), and
// "check ran, here is what it found". Collapsing any two of them would let the
// pack claim a verification it never performed.
test.each(["es", "en", "pt"] as ChatLang[])(
  "gap section states stay mutually exclusive: no-check vs clean vs found (%s)",
  (lang) => {
    const l = GUIA_PACK_LABELS[lang];

    const noCheck = toGuiaPack(INPUT, lang);
    expect(noCheck).toContain(l.gapNoVerification);
    expect(noCheck).not.toContain(l.gapsNone);
    expect(noCheck).not.toContain(l.verifPrefix); // no summary line without an event

    const clean = toGuiaPack({ ...INPUT, verification: CLEAN_VERIFY }, lang);
    expect(clean).toContain(l.gapsNone);
    expect(clean).not.toContain(l.gapNoVerification);
    expect(clean).toContain(l.verifPrefix);

    const found = toGuiaPack({ ...INPUT, verification: VERIFY, gap: GAP }, lang);
    expect(found).not.toContain(l.gapsNone);
    expect(found).not.toContain(l.gapNoVerification);
    expect(found).toContain(l.verifPrefix);
  },
);

// Regression: `numberCitedRefs` strips futuros:* fences before it scans, so a
// chart cite with no session record reaches neither `dropped` nor the appendix.
// Before this it vanished silently — a chart-backed answer with an unrecorded
// source and a gap section that declared nothing.
test("a chart cite with no session record is declared, not silently dropped", () => {
  const answer =
    'El Gini es 43,5 [[cite:wb-gini-pry-2024]].\n\n```futuros:viz\n{"kind":"bar","points":[{"label":"PRY","value":43.5,"cite":"ghost-src-9"}]}\n```';
  const md = toGuiaPack({ ...INPUT, answer, verification: CLEAN_VERIFY }, "es");
  expect(md).toContain("`ghost-src-9`");
  expect(md).toContain(GUIA_PACK_LABELS.es.gapDroppedVizRefs.slice(0, 40));
  // and it must break the clean-check claim rather than ride alongside it
  expect(md).not.toContain(GUIA_PACK_LABELS.es.gapsNone);
  // the unrecorded id must never be rendered as if it were a source row
  expect(md).not.toContain("| ghost-src-9 |");
});

test("a chart cite already dropped from prose is reported once, not twice", () => {
  const answer =
    'Dato [[cite:ghost-src-9]].\n\n```futuros:viz\n{"kind":"bar","points":[{"label":"PRY","value":1,"cite":"ghost-src-9"}]}\n```';
  const md = toGuiaPack({ ...INPUT, answer }, "es");
  expect(md.match(/ghost-src-9/g)?.length).toBe(1);
  expect(md).toContain(GUIA_PACK_LABELS.es.gapDroppedRefs.slice(0, 40));
  expect(md).not.toContain(GUIA_PACK_LABELS.es.gapDroppedVizRefs.slice(0, 40));
});

test("surfaced source contradictions are declared, not flattened away", () => {
  const md = toGuiaPack({ ...INPUT, verification: { ...VERIFY, contradictions: 2 } }, "es");
  expect(md).toContain("2 contradicción(es) entre fuentes");
});

// The value check is POSITIVE-only: `values_checked` counts claims whose source
// actually carries values, `values_confirmed` those where a stated figure matched
// one. A shortfall therefore means the answer's number matched nothing recorded
// for the source it cites — worse than an uncited figure, yet it fires no other
// channel (the id IS valid, so traceability stays 3/3). Before this bullet the
// only trace was the "2/3" inside verifLine and §3 still printed gapsNone.
const VALUE_MISS: SseVerifyEvent = { ...CLEAN_VERIFY, values_checked: 3, values_confirmed: 2 };

test("a figure matching no recorded value of its source is declared, not covered by gapsNone", () => {
  const md = toGuiaPack({ ...INPUT, verification: VALUE_MISS }, "es");
  expect(md).toContain("1 cifra(s) citadas que no coinciden con ningún valor registrado de su fuente");
  expect(md).not.toContain(GUIA_PACK_LABELS.es.gapsNone);
});

test("the bullet counts the shortfall, not the checked total", () => {
  const md = toGuiaPack({ ...INPUT, verification: { ...VALUE_MISS, values_checked: 7, values_confirmed: 3 } }, "es");
  expect(md).toContain("4 cifra(s) citadas que no coinciden");
});

test("it reports a discrepancy to review, never a proven error", () => {
  const md = toGuiaPack({ ...INPUT, verification: VALUE_MISS }, "es");
  expect(md).toContain("no un error probado");
});

test.each(["es", "en", "pt"] as ChatLang[])("an unconfirmed value is declared in every locale (%s)", (lang) => {
  const l = GUIA_PACK_LABELS[lang];
  const md = toGuiaPack({ ...INPUT, verification: VALUE_MISS }, lang);
  expect(md).toContain(l.gapUnconfirmedValues);
  expect(md).not.toContain(l.gapsNone);
});

test.each(["es", "en", "pt"] as ChatLang[])("fully confirmed values stay quiet — gapsNone survives (%s)", (lang) => {
  const l = GUIA_PACK_LABELS[lang];
  const md = toGuiaPack({ ...INPUT, verification: { ...CLEAN_VERIFY, values_checked: 3, values_confirmed: 3 } }, lang);
  expect(md).not.toContain(l.gapUnconfirmedValues);
  expect(md).toContain(l.gapsNone);
});

test("no checkable values makes no claim about value grounding", () => {
  const md = toGuiaPack({ ...INPUT, verification: CLEAN_VERIFY }, "es");
  expect(md).not.toContain(GUIA_PACK_LABELS.es.gapUnconfirmedValues);
  expect(md).toContain(GUIA_PACK_LABELS.es.gapsNone);
});

test("a cite marker with no session record is declared as removed", () => {
  const md = toGuiaPack({ ...INPUT, answer: "El gasto subió 12% [[cite:minsal-pry-3]]." }, "es");
  expect(md).not.toContain("[[cite:");
  expect(md).toContain("`minsal-pry-3`");
  expect(md).toContain(GUIA_PACK_LABELS.es.gapDroppedRefs.slice(0, 40));
});

test("a fence the stream never closed is stripped, not leaked", () => {
  const answer =
    'Dato [[cite:wb-gini-pry-2024]].\n\n```futuros:viz\n{"kind":"bar","points":[{"label":"PRY","value":43.5},';
  const md = toGuiaPack({ ...INPUT, answer, stopped: true }, "es");
  expect(md).not.toContain("```futuros");
  expect(md).not.toContain('"kind"');
  expect(md).toContain("Dato [1].");
  expect(md).toContain(GUIA_PACK_LABELS.es.gapStopped);
});

test("truncated and stopped answers are flagged as incomplete", () => {
  const md = toGuiaPack({ ...INPUT, truncated: true, stopped: true }, "es");
  expect(md).toContain("Respuesta truncada");
  expect(md).toContain("detenida por el usuario");
});

/* ── §4 human sign-off ────────────────────────────────────────────────── */

test.each(["es", "en", "pt"] as ChatLang[])("sign-off placeholders and no-auto-approve are present (%s)", (lang) => {
  const md = toGuiaPack(INPUT, lang);
  const l = GUIA_PACK_LABELS[lang];
  for (const field of [l.reviewerName, l.reviewerRole, l.dateField, l.rollbackField, l.monitoringField]) {
    expect(md).toContain(`- ${field}: ___`);
  }
  expect(md).toContain(`☐ ${l.approve}`);
  expect(md).toContain(`☐ ${l.revise}`);
  expect(md).toContain(`☐ ${l.reject}`);
  expect(md).toContain(l.noAutoApprove);
  expect(md).toContain(l.notCertified);
});

/* ── §5 stage map ─────────────────────────────────────────────────────── */

test("GUIA_STAGE_MAP keys are stable", () => {
  expect(GUIA_STAGE_MAP.map((e) => e.stage)).toEqual([
    "impact",
    "data-provenance",
    "transparency",
    "human-oversight",
    "monitoring",
    "rollback",
    "accountability",
  ]);
  const sections = new Set(["brief", "sources", "gaps", "signoff", "stage-map"]);
  for (const e of GUIA_STAGE_MAP) {
    expect(e.sections.length).toBeGreaterThan(0);
    for (const s of e.sections) expect(sections.has(s)).toBe(true);
  }
});

test("every language renders every stage row and cites both public guides", () => {
  for (const lang of ["es", "en", "pt"] as ChatLang[]) {
    const md = toGuiaPack(INPUT, lang);
    const l = GUIA_PACK_LABELS[lang];
    for (const e of GUIA_STAGE_MAP) {
      expect(md).toContain(`| ${l.stageNames[e.stage]} |`);
    }
    for (const r of GUIA_REFERENCES) {
      expect(md).toContain(r.url);
    }
  }
});

test("references point at the official gov.br and cepal.org records", () => {
  const urls = GUIA_REFERENCES.map((r) => r.url);
  expect(urls[0]).toStartWith("https://www.gov.br/governodigital/");
  expect(urls[1]).toStartWith("https://www.cepal.org/es/publicaciones/");
});
