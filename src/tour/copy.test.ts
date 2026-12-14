// Guards the contract between the step table and the dictionaries. check-i18n
// enforces es/en/pt parity; this enforces that the keys the renderer asks for
// exist at all, in every language.

import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEMO, STEPS, copyKey, effectiveLayout, kbdHintKey, stepsFor } from "./steps";
import { CHAPTERS } from "./steps";
import { composerReachable, shouldCloseChatPanel } from "./actions";
import es from "@/i18n/es/components-tour.json";
import en from "@/i18n/en/components-tour.json";
import pt from "@/i18n/pt/components-tour.json";
// The pilot catalogue's own dictionary: several tour claims are claims ABOUT what the
// pilot page prints, so they are asserted against that page's strings, not
// against a copy of them.
import esPilots from "@/i18n/es/pilots.json";
import enPilots from "@/i18n/en/pilots.json";
import ptPilots from "@/i18n/pt/pilots.json";
import { COUNTRIES } from "@/data/geographies";

const ROOT = join(import.meta.dir, "..", "..");

const DICTS: Record<string, Record<string, string>> = { es, en, pt };

function requiredKeys(): string[] {
  const keys: string[] = [
    "components-tour.aria_label",
    "components-tour.brand_kicker",
    "components-tour.page_indicator",
    "components-tour.kbd_hint",
    "components-tour.skip",
    "components-tour.next",
    "components-tour.prev",
    "components-tour.finish",
    "components-tour.link",
    "components-tour.chat.seed_question",
    "components-tour.chat.waiting",
    "components-tour.chat.fallback",
    // openChatAndAsk declines to send in TWO distinct situations, and they read
    // very differently to a visitor: their own conversation is open and we will
    // not touch it, versus our demo query already ran this session and the panel
    // may well be empty (the panel's reset button empties `turns`). One line
    // each; "you already had a conversation open" is a lie in the second case.
    "components-tour.chat.existing_thread",
    "components-tour.chat.already_asked",
  ];
  for (const c of CHAPTERS) keys.push(`components-tour.chapter.${c.id}`);
  for (const s of STEPS) {
    keys.push(copyKey(s.id, "kicker"), copyKey(s.id, "title"), copyKey(s.id, "lede"));
    for (let i = 1; i <= s.bullets; i++) keys.push(copyKey(s.id, `bullet.${i}`));
  }
  // Both cards render a keyboard hint, and which one depends on run-time state
  // rather than on the step alone (see `composerReachable`), so both keys are
  // required. The test below is what pins which beats actually reach which line.
  keys.push(kbdHintKey(true), kbdHintKey(false));
  return keys;
}

for (const lang of ["es", "en", "pt"]) {
  test(`${lang} defines every key the tour renders`, () => {
    const missing = requiredKeys().filter((k) => !DICTS[lang][k]);
    expect(missing).toEqual([]);
  });

  test(`${lang} has no keys the tour never renders`, () => {
    const required = new Set(requiredKeys());
    expect(Object.keys(DICTS[lang]).filter((k) => !required.has(k))).toEqual([]);
  });

  test(`${lang} values are non-empty strings`, () => {
    for (const [k, v] of Object.entries(DICTS[lang])) {
      expect(typeof v).toBe("string");
      expect(v.trim().length).toBeGreaterThan(0);
    }
  });

  test(`${lang} uses no em dashes (check-emdash-drift gates the build)`, () => {
    const offenders = Object.entries(DICTS[lang])
      .filter(([, v]) => v.includes("—"))
      .map(([k]) => k);
    expect(offenders).toEqual([]);
  });
}

test("page_indicator keeps its interpolation tokens in every language", () => {
  for (const lang of ["es", "en", "pt"]) {
    const v = DICTS[lang]["components-tour.page_indicator"];
    expect(v).toContain("{n}");
    expect(v).toContain("{total}");
  }
});

test("the seeded demo question names the demo country in every language", () => {
  // Derived from DEMO.iso, not spelled out: the seed question and the atlas beat
  // must name the SAME country, and pinning the literal is how they drifted apart
  // when the demo moved off Chile.
  const geo = COUNTRIES.find((c) => c.iso3 === DEMO.iso);
  expect(geo).toBeDefined();
  const names: Record<string, string> = {
    es: geo!.name,
    en: geo!.name_en ?? geo!.name,
    pt: geo!.name_pt ?? geo!.name,
  };
  for (const lang of ["es", "en", "pt"]) {
    expect(DICTS[lang]["components-tour.chat.seed_question"]).toContain(names[lang]);
    expect(DICTS[lang]["components-tour.step.country.lede"]).toContain(names[lang]);
  }
});

// ── Truthfulness guards ────────────────────────────────────────────────────
// Each of these encodes a claim the copy once made that the product does not
// back. They exist so a rewrite cannot quietly re-promise any of them.

const LANGS = ["es", "en", "pt"] as const;
type Lang = (typeof LANGS)[number];

function get(lang: Lang, key: string): string {
  return DICTS[lang][key] ?? "";
}

/**
 * routes-pilares says the sovereign model is to be BUILT ("primero inferencia
 * en la región...") and that frontier quality stays the default until eval
 * parity. The tour must carry both, or a reader concludes a sovereign model is
 * already serving in-jurisdiction.
 */
const SOVEREIGN: Record<Lang, { future: string; caveat: string; banned: string[] }> = {
  es: {
    future: "Por construir",
    caveat: "paridad en evaluación",
    banned: ["alimentan un modelo soberano"],
  },
  en: {
    future: "Still to be built",
    caveat: "eval parity",
    banned: ["feeds a sovereign regional model"],
  },
  pt: {
    future: "Ainda por construir",
    caveat: "paridade em avaliação",
    banned: ["alimentam um modelo soberano"],
  },
};

test("the sovereign-model pillar is stated as roadmap, with the eval-parity caveat", () => {
  for (const lang of LANGS) {
    const b2 = get(lang, "components-tour.step.pillars.bullet.2");
    expect(b2).toContain(SOVEREIGN[lang].future);
    expect(b2).toContain(SOVEREIGN[lang].caveat);
  }
});

test("the pillars lede does not assert a live sovereign model in the present tense", () => {
  for (const lang of LANGS) {
    const lede = get(lang, "components-tour.step.pillars.lede");
    for (const phrase of SOVEREIGN[lang].banned) expect(lede).not.toContain(phrase);
  }
});

const CHAT_SEND_BANNED: Record<Lang, string> = {
  es: "Acabamos de enviar",
  en: "We just sent",
  pt: "Acabamos de enviar",
};

test("the chat lede does not assert a send that openChatAndAsk can skip", () => {
  for (const lang of LANGS) {
    expect(get(lang, "components-tour.step.chat.lede")).not.toContain(CHAT_SEND_BANNED[lang]);
  }
});

test("the skipped-send state has its own copy in every language", () => {
  for (const lang of LANGS) {
    expect(get(lang, "components-tour.chat.existing_thread").trim().length).toBeGreaterThan(0);
  }
});

/**
 * Defect 14. Both decline paths used to render existing_thread, so a visitor who
 * had pressed the panel's reset button was told "you already had a conversation
 * open" while staring at an empty panel. The two states must not share a line.
 */
test("the already-asked state has its own copy, distinct from existing_thread", () => {
  for (const lang of LANGS) {
    const asked = get(lang, "components-tour.chat.already_asked");
    expect(asked.trim().length).toBeGreaterThan(0);
    expect(asked).not.toBe(get(lang, "components-tour.chat.existing_thread"));
  }
});

/**
 * Defect 14. The chat lede promised the seed question fires whenever no
 * conversation is under way. On re-entry the hasFired() session guard blocks it
 * even with an empty panel, so the lede has to name the session as a condition.
 */
const CHAT_LEDE_UNCONDITIONAL: Record<Lang, RegExp> = {
  es: /Si no hay una conversación en curso, el recorrido lanza/i,
  en: /If no conversation is under way, the tour fires/i,
  pt: /Se não houver conversa em curso, o percurso dispara/i,
};
const CHAT_LEDE_SESSION: Record<Lang, RegExp> = {
  es: /sesión/i,
  en: /session/i,
  pt: /sessão/i,
};

test("the chat lede conditions the seed question on the once-per-session guard", () => {
  for (const lang of LANGS) {
    const lede = get(lang, "components-tour.step.chat.lede");
    expect(lede).not.toMatch(CHAT_LEDE_UNCONDITIONAL[lang]);
    expect(lede).toMatch(CHAT_LEDE_SESSION[lang]);
  }
});

/**
 * Defect 15. scoreConfidence() returns null when claims === 0 && corpusCiteCount
 * === 0, and confidenceEligible() is false for stopped or truncated turns, so
 * the chip is simply absent for a qualitative or interrupted answer. The waiting
 * line may promise verification, never an unconditional confidence chip.
 */
const CONFIDENCE_UNCONDITIONAL: Record<Lang, RegExp> = {
  es: /Al cerrar, la respuesta muestra su nivel de confianza/i,
  en: /When it closes, the answer shows its verified confidence level/i,
  pt: /Ao fechar, a resposta mostra seu nível de confiança/i,
};
const CONFIDENCE_CONDITION: Record<Lang, RegExp> = {
  es: /cuando hay algo cuantitativo/i,
  en: /where there is something quantitative/i,
  pt: /quando há algo quantitativo/i,
};

test("the chat waiting line makes the confidence chip conditional", () => {
  for (const lang of LANGS) {
    const waiting = get(lang, "components-tour.chat.waiting");
    expect(waiting).not.toMatch(CONFIDENCE_UNCONDITIONAL[lang]);
    expect(waiting).toMatch(CONFIDENCE_CONDITION[lang]);
  }
});

/**
 * Defect 13. Mobile runs SEVEN beats (stepsFor drops `map`), so a hardcoded
 * ordinal in the kicker desynchronises from the page indicator: the third mobile
 * card read "04 · dimensiones" next to "3 / 7". The indicator already carries
 * position; the kicker must carry none.
 */
test("no step kicker hardcodes an ordinal", () => {
  for (const lang of LANGS) {
    const offenders = STEPS.map((s) => copyKey(s.id, "kicker")).filter((k) =>
      /^\s*\d/.test(get(lang, k)),
    );
    expect(offenders).toEqual([]);
  }
});

/**
 * Defect 8. public/data/parameter-cache-adm1 is 2817 synthetic cells out of
 * 4658: a synthetic cell shows a real-looking number whose citation_id resolves
 * to the NATIONAL anchor (gobernanza-democratica__BRA__sergipe.json cites
 * wb-va-est-bra-2024), which backs the country value, not the state value. So
 * "no figure floats free / no cell without its source record" is false as
 * stated. The honest version keeps the pitch: every figure resolves to a source
 * record AND carries its coverage and confidence, and a national-anchor
 * derivation says so in the platform's own words ("estimación modelada",
 * common.json coverage.synthetic.label).
 */
const ABSOLUTE_SOURCING: Record<Lang, RegExp[]> = {
  es: [
    /Ninguna cifra queda suelta/i,
    /Ninguna celda se muestra sin/i,
    /siempre .{0,20}respaldad[ao]/i,
  ],
  en: [/No figure floats free/i, /No cell is shown without/i, /always backed by/i],
  pt: [/Nenhum número fica solto/i, /Nenhuma célula aparece sem/i, /sempre respaldad[ao]/i],
};

test("no string makes an absolute sourcing guarantee", () => {
  for (const lang of LANGS) {
    for (const [key, value] of Object.entries(DICTS[lang])) {
      for (const re of ABSOLUTE_SOURCING[lang]) {
        expect(`${key}: ${value}`).not.toMatch(re);
      }
    }
  }
});

const COVERAGE_VOCAB: Record<Lang, { lede: RegExp; anchor: RegExp; country: RegExp }> = {
  // The vocabulary is the platform's own: coverage.synthetic.label and
  // blocks.confidence.* / state.coverage.* in the shipped dictionaries.
  es: {
    lede: /confianza/i,
    anchor: /estimación modelada/i,
    country: /nivel de confianza/i,
  },
  en: {
    lede: /confidence/i,
    anchor: /modeled estimate/i,
    country: /confidence level/i,
  },
  pt: {
    lede: /confiança/i,
    anchor: /estimativa modelada/i,
    country: /nível de confiança/i,
  },
};

test("the welcome lede states coverage + confidence and names the national-anchor derivation", () => {
  for (const lang of LANGS) {
    const lede = get(lang, "components-tour.step.welcome.lede");
    expect(lede).toMatch(COVERAGE_VOCAB[lang].lede);
    expect(lede).toMatch(COVERAGE_VOCAB[lang].anchor);
  }
});

test("the subnational bullet says which cells are measured and which are modeled", () => {
  for (const lang of LANGS) {
    expect(get(lang, "components-tour.step.map.bullet.3")).toMatch(COVERAGE_VOCAB[lang].anchor);
  }
});

test("the country lede states the confidence level instead of an absolute source guarantee", () => {
  for (const lang of LANGS) {
    expect(get(lang, "components-tour.step.country.lede")).toMatch(COVERAGE_VOCAB[lang].country);
  }
});

/**
 * Defect 9. ParameterPage renders OverviewBlock, IndicatorsBlock, HeatmapBlock,
 * ComparisonBlock, TrendsBlock, GovernanceBlock, RegulationBlock,
 * CorrelationsBlock, SimulatorBlock, PilotsForParam, SignalsBlock,
 * NewsfeedBlock, SourcesBlock. There is NO cases block: cases live in
 * CountryAppendix, filtered by `c.geography.iso3 === iso` only, never by
 * parameter. Regulation and pilots do hang off the dimension; cases do not.
 */
const CASES_ON_DIMENSION: Record<Lang, { banned: RegExp; required: RegExp }> = {
  es: {
    banned: /cuelgan la regulación vigente, los casos comparables y los pilotos/i,
    required: /apéndice del país/i,
  },
  en: {
    banned: /comparable cases and the country's pilots all hang off the same dimension/i,
    required: /country appendix/i,
  },
  pt: {
    banned: /pendem a regulação vigente, os casos comparáveis e os pilotos/i,
    required: /apêndice do país/i,
  },
};

test("the country beat does not hang comparable cases off the dimension", () => {
  for (const lang of LANGS) {
    const b4 = get(lang, "components-tour.step.country.bullet.4");
    expect(b4).not.toMatch(CASES_ON_DIMENSION[lang].banned);
    expect(b4).toMatch(CASES_ON_DIMENSION[lang].required);
  }
});

/**
 * Defect 10. atlas-url-sync writes exactly three query keys: country, state,
 * parameter. The indicator drawer is IndicatorsBlock-local useState with no
 * router write, so an "indicator URL" does not reopen it, and there is no
 * comparison key at all.
 */
const URL_OVERPROMISE: Record<Lang, RegExp> = {
  es: /indicador o comparación/i,
  en: /indicator or comparison/i,
  pt: /indicador ou comparação/i,
};
const URL_EPHEMERAL: Record<Lang, RegExp> = {
  es: /Ninguna vista es efímera/i,
  en: /No view is ephemeral/i,
  pt: /Nenhuma visão é efêmera/i,
};

test("the shareable-URL claim covers only country, state and dimension", () => {
  for (const lang of LANGS) {
    for (const [key, value] of Object.entries(DICTS[lang])) {
      expect(`${key}: ${value}`).not.toMatch(URL_OVERPROMISE[lang]);
    }
    expect(get(lang, "components-tour.step.map.lede")).not.toMatch(URL_EPHEMERAL[lang]);
  }
});

/**
 * Defect 12. The catalogue is NOT all-multilateral, and the tour must not imply
 * the listed instruments are a validated match: the pinned demo pilot
 * (sovereign-cloud-chl-einno, Chile) carries "bndes-finep-inovacao", whose
 * agency_tier is national-agency and whose countries_eligible is "Brasil".
 */
interface InstrumentRow {
  agency_tier?: string;
}
const INSTRUMENTS: InstrumentRow[] = JSON.parse(
  readFileSync(join(ROOT, "public", "data", "financing-instruments", "_index.json"), "utf8"),
);

const CATALOGUE: Record<Lang, { banned: RegExp; tiers: RegExp[]; candidate: RegExp }> = {
  es: {
    banned: /catálogo multilateral/i,
    tiers: [/banca multilateral/i, /DFI/, /agencias nacionales/i, /filantropía/i],
    candidate: /no un calce ya validado/i,
  },
  en: {
    banned: /the multilateral catalogue/i,
    tiers: [/multilateral banks/i, /DFI/, /national agencies/i, /philanthropy/i],
    candidate: /not a match already validated/i,
  },
  pt: {
    banned: /catálogo multilateral/i,
    tiers: [/bancos multilaterais/i, /DFI/, /agências nacionais/i, /filantropia/i],
    candidate: /não um encaixe já validado/i,
  },
};

test("the financing bullet describes the real catalogue mix, as candidates to screen", () => {
  const multilateral = INSTRUMENTS.filter((i) => i.agency_tier === "multilateral-bank").length;
  // The premise of the fix: most of the catalogue is NOT a multilateral bank.
  expect(multilateral).toBeLessThan(INSTRUMENTS.length);
  for (const lang of LANGS) {
    const b2 = get(lang, "components-tour.step.pilots.bullet.2");
    expect(b2).not.toMatch(CATALOGUE[lang].banned);
    for (const tier of CATALOGUE[lang].tiers) expect(b2).toMatch(tier);
    expect(b2).toMatch(CATALOGUE[lang].candidate);
  }
});

test("the catalogue size quoted in the pilots beat matches the baked index", () => {
  for (const lang of LANGS) {
    const b2 = get(lang, "components-tour.step.pilots.bullet.2");
    const quoted = b2.match(/\b(\d{2,4})\b/);
    expect(quoted).not.toBeNull();
    expect(Number(quoted![1])).toBe(INSTRUMENTS.length);
  }
});

/**
 * Defect 16. EN had drifted to "where it is not filled yet", which asserts the
 * POST IS VACANT. The demo pilot's placeholders ("Representante BID/CAF en
 * Chile", status warm) refer to serving officials we have simply not named, and
 * ES/PT say exactly that. EN must carry the same sense: unnamed, not unfilled.
 */
test("the decision-maker bullet says unnamed, never that the post is vacant", () => {
  const VACANCY = [/not filled yet/i, /the seat is filled/i, /vacant/i, /unfilled/i];
  for (const lang of LANGS) {
    const b4 = get(lang, "components-tour.step.pilots.bullet.4");
    for (const re of VACANCY) expect(b4).not.toMatch(re);
  }
  expect(get("en", "components-tour.step.pilots.bullet.4")).toMatch(/not named the holder yet/i);
});

/**
 * Defect 17. Sweeping all 260 payloads in public/data/parameter-cache (7174
 * indicators) finds 4 with source: null and vintage_year: null, all of them on
 * the LATAM aggregate geography (Gini and Pobreza in cohesion-social-inclusion
 * and trabajo-economia). Zero country cells are affected, so the claim is true
 * once it is scoped to country indicators.
 */
const COUNTRY_SCOPED: Record<Lang, { banned: RegExp; required: RegExp }> = {
  es: { banned: /^Cada indicador trae valor/i, required: /indicador de país/i },
  en: { banned: /^Each indicator carries value/i, required: /country indicator/i },
  pt: { banned: /^Cada indicador traz valor/i, required: /indicador de país/i },
};

test("the value/year/issuer claim is scoped to country indicators", () => {
  for (const lang of LANGS) {
    const b2 = get(lang, "components-tour.step.country.bullet.2");
    expect(b2).not.toMatch(COUNTRY_SCOPED[lang].banned);
    expect(b2).toMatch(COUNTRY_SCOPED[lang].required);
  }
});

/**
 * The observatory footer says in so many words that the IRD is "un índice
 * derivado por Futuros ... no una cifra oficial de ninguna fuente citada", so
 * the pillars bullet could not claim every observatory reading resolves to a
 * source record.
 */
const DERIVED_INDEX: Record<Lang, { banned: RegExp; required: RegExp }> = {
  es: { banned: /cada lectura resuelta a su registro de fuente/i, required: /derivad/i },
  en: { banned: /every reading resolving to its source record/i, required: /derived/i },
  pt: { banned: /cada leitura resolvida para o seu registro de fonte/i, required: /derivad/i },
};

test("the governance pillar declares Futuros-derived indices as derived", () => {
  for (const lang of LANGS) {
    const b3 = get(lang, "components-tour.step.pillars.bullet.3");
    expect(b3).not.toMatch(DERIVED_INDEX[lang].banned);
    expect(b3).toMatch(DERIVED_INDEX[lang].required);
  }
});

/**
 * The finish beat is a landing, not a pitch: no ask, no signup, no "contact us".
 * (`components-tour.finish` is the nav BUTTON label, not part of the beat.)
 */
test("the finish beat carries no call to action", () => {
  const CTA =
    /(contáct|contact|escríbenos|write to us|suscr|subscribe|regístr|sign up|agenda|book a|solicita|request a|demo|únete|join us)/i;
  for (const lang of LANGS) {
    expect(get(lang, "components-tour.step.finish.lede")).not.toMatch(CTA);
    expect(get(lang, "components-tour.step.finish.title")).not.toMatch(CTA);
  }
});

test("the welcome lede states no screen count (mobile runs 7 beats, desktop 8)", () => {
  for (const lang of LANGS) {
    const lede = get(lang, "components-tour.step.welcome.lede");
    expect(lede).not.toMatch(/\b(ocho|eight|oito|8|siete|seven|sete|7)\b/i);
  }
});

const DECISION_MAKERS: Record<Lang, { banned: string; required: string }> = {
  // The pinned demo pilot has one named person and four role placeholders.
  es: { banned: "Decisores nombrados", required: "rol requerido" },
  en: { banned: "Named decision-makers", required: "required role" },
  pt: { banned: "Decisores nomeados", required: "papel exigido" },
};

test("the pilots beat does not claim every decision-maker is a named person", () => {
  for (const lang of LANGS) {
    const b4 = get(lang, "components-tour.step.pilots.bullet.4");
    expect(b4).not.toContain(DECISION_MAKERS[lang].banned);
    expect(b4).toContain(DECISION_MAKERS[lang].required);
  }
});

const CITATION_GUARANTEE: Record<Lang, { banned: string; required: string }> = {
  // prompt.ts makes citation a prompt rule; handler.ts counts uncited_figures,
  // which is why the guarantee has to be stated as verification, not as a law.
  es: { banned: "sin fuente, no se afirma", required: "confianza" },
  en: { banned: "with no source, nothing is asserted", required: "confidence" },
  pt: { banned: "sem fonte, nada é afirmado", required: "confiança" },
};

test("the chat beat states verification, not an absolute runtime guarantee", () => {
  for (const lang of LANGS) {
    const b2 = get(lang, "components-tour.step.chat.bullet.2");
    expect(b2).not.toContain(CITATION_GUARANTEE[lang].banned);
    expect(b2).toContain(CITATION_GUARANTEE[lang].required);
  }
});

/**
 * CONTRACT CHANGE (was: "pt keeps the fiduciary sense of pillar 1"). That test
 * hardcoded the expected PT string, so it could disagree with what /pilares
 * actually renders, and a visitor who followed the tour to /pilares saw two
 * different names for pillar 1 in PT only. The tour is not the place to fork
 * naming: it quotes whatever routes-pilares declares, in all three languages,
 * and this test reads the canon from disk rather than hardcoding it.
 *
 * The residual this comment used to flag is now closed: pt `pilares.p1.name`
 * was "Fundo de Dados" (a data *fund*) while pt/navigation.json and
 * pilares.p1.thesis said "fundo fiduciário de dados" (the trust sense, which is
 * the actual proposition). PT canon is now "Fundo Fiduciário de Dados", so the
 * name carries the same fiduciary sense as es "Fideicomiso de Datos" and en
 * "Data Trust". Reading from disk is what keeps the two in step: rename the
 * pillar in routes-pilares and this test demands the tour bullet follow.
 */
const PILAR_CANON: Record<Lang, string> = {
  es: JSON.parse(readFileSync(join(ROOT, "src", "i18n", "es", "routes-pilares.json"), "utf8"))[
    "pilares.p1.name"
  ],
  en: JSON.parse(readFileSync(join(ROOT, "src", "i18n", "en", "routes-pilares.json"), "utf8"))[
    "pilares.p1.name"
  ],
  pt: JSON.parse(readFileSync(join(ROOT, "src", "i18n", "pt", "routes-pilares.json"), "utf8"))[
    "pilares.p1.name"
  ],
};

test("the pillar-1 bullet quotes the routes-pilares canon in every language", () => {
  for (const lang of LANGS) {
    expect(PILAR_CANON[lang].length).toBeGreaterThan(0);
    expect(get(lang, "components-tour.step.pillars.bullet.1")).toStartWith(
      `${PILAR_CANON[lang]} ·`,
    );
  }
});

test("no AI-tell filler in any language", () => {
  const TELLS = /\b(robusto|robusta|robust|integral|holístic|holistic|sin fisuras|sem costura|seamless|empoderar|empower)/i;
  for (const lang of LANGS) {
    const offenders = Object.entries(DICTS[lang])
      .filter(([, v]) => TELLS.test(v))
      .map(([k]) => k);
    expect(offenders).toEqual([]);
  }
});

// ── The universal-quantifier rule ──────────────────────────────────────────
//
// Three rounds of hostile fact-checking found the same defect class every time:
// an unqualified universal claim about a system property, individually checkable
// and individually false somewhere. "Cada cifra resuelve a un registro de
// fuente" is false for modeled subnational rows. "Ninguna cifra queda suelta"
// was false for national-anchor derivations. "Cada vista es un enlace
// permanente" is false for everything outside /atlas.
//
// So: a tour string may not carry an unqualified universal quantifier. Where a
// guarantee is worth stating, state its SCOPE ("en las celdas nacionales", "cuando
// hay algo cuantitativo que puntuar") and put the scoped string in the allowlist
// below with a one-line justification naming the evidence. Anything that picks up
// a banned quantifier without a reviewed entry fails this test, which is the
// point: the next drift fails the build instead of needing a fourth review.
//
// Defect 7: this rule is documented as banning "an unqualified universal
// quantifier", but it used to be a SHORT fixed word list, so whole families of
// universals walked past it unreviewed - "en cualquier momento", "antes que
// cualquier cifra", "sea cual sea el proveedor", "in any language", "seja qual
// for". The detector below covers the free-choice family (cualquier / any /
// qualquer and the "sea cual sea" / "whichever" / "seja qual for" periphrastics)
// alongside the distributive and negative ones it already had. Widening it is
// the point: a hit is not a failure, it is a REVIEW, and the allowlist below is
// where the review is written down. "cualquier idioma" / "in any language" is a
// real universal too; it is now detected and allowlisted against prompt.ts
// rather than exempted by a comment nobody re-checks.
// JS `\b` is ASCII-only, so /\btodo\b/ matches inside "mé|todo". Every boundary
// here is Unicode-aware or the rule flags the wrong strings.
const L = "[\\p{L}\\p{N}_]";
const word = (alt: string) => new RegExp(`(?<!${L})(?:${alt})(?!${L})`, "iu");

const QUANTIFIERS: Record<Lang, RegExp[]> = {
  es: [
    word(
      "cada|todo|toda|todos|todas|siempre|nunca|jam[áa]s|ning[uú]n|ninguno|ninguna|ningunos|ningunas|cualquier|cualquiera|cualesquiera",
    ),
    // Free-choice periphrastics: no single word to anchor on.
    /sea cual sea|sean cuales sean|sea cual fuere|fuera cual fuera/iu,
  ],
  en: [
    word("every|everything|everyone|all|always|never|none|any|anything|anyone|whichever|whatever"),
    // "each other" is a reciprocal pronoun, not a quantifier over a population.
    new RegExp(`(?<!${L})each(?!${L})(?!\\s+other)`, "iu"),
    // Bare "no" only in universal-negative subject position ("No figure floats
    // free"), never mid-sentence ("figures with no source pull down..."), where
    // it is an existential negation about ONE figure, not a claim about all of
    // them. "not" is deliberately absent for the same reason.
    new RegExp(`(?:^|[.;:·]\\s*)no(?!${L})`, "iu"),
  ],
  pt: [
    word(
      "cada|todo|toda|todos|todas|sempre|nunca|jamais|nenhum|nenhuma|nenhuns|nenhumas|qualquer|quaisquer",
    ),
    /seja qual for|sejam quais forem|seja qual seja/iu,
  ],
};

/**
 * key -> why this universal is allowed to stand. Every entry is either a
 * description of what is on the screen the beat points at, or a guarantee whose
 * scope is stated in the string itself and whose evidence is named here. Keep it
 * small: if an entry cannot be justified in one line against real code or data,
 * the copy is what should change.
 */
const QUANTIFIER_ALLOWLIST: Record<Lang, Record<string, string>> = {
  es: {
    "components-tour.chat.fallback":
      "'en cualquier idioma' es la regla de salida del chat, no una propiedad de los datos: prompt.ts ordena espejar el idioma de la pregunta, sea cual sea (neerlandés, francés, kreyòl incluidos).",
    "components-tour.chat.already_asked":
      "'en cualquier idioma': misma evidencia que chat.fallback, la regla de espejo de idioma en prompt.ts, no una garantía sobre la procedencia de una cifra.",
    "components-tour.step.chat.bullet.1":
      "'Pregunta en cualquier idioma' es la regla de prompt.ts ('Mirror the language of the question, whatever it is'), verificada en producción fuera de es/en/pt.",
    "components-tour.step.welcome.lede":
      "'los mismos 10 ejes para todos' enumera el corpus, no promete una propiedad: 25 países × 10 ejes existen en public/data/parameter-cache. 'Se puede saltar en cualquier momento' es cierto desde que mustComplete dejó de existir: el botón de saltar se renderiza en todos los pasos y ESC cierra sin condición.",
    "components-tour.step.pillars.lede":
      "'cada respuesta citada' y 'cada pilar' describen el diagrama de cuatro pilares en pantalla, no una capacidad del sistema.",
    "components-tour.step.map.lede":
      "'Cada país está puntuado' es verificable: scores.json trae composite en los 25 países (LATAM aparte).",
    "components-tour.step.country.bullet.2":
      "acotado a 'indicador de país': el barrido de los 260 payloads de parameter-cache halla 4 nulos y los 4 son de la geografía agregada LATAM.",
    "components-tour.step.chat.bullet.2":
      "'debe llegar' es la regla del prompt, no una afirmación de que siempre ocurre; la segunda mitad dice qué pasa cuando no ocurre.",
    "components-tour.step.sovereign.bullet.1":
      "verbatim de pilares.p2.c3: compromiso de arquitectura sobre nuestro propio pipeline (no existe paso de fine-tuning), no una capacidad medible en pantalla.",
  },
  en: {
    "components-tour.chat.fallback":
      "'in any language' is the chat's output rule, not a data property: prompt.ts orders the answer to mirror the question's language, Dutch, French and Kreyol included.",
    "components-tour.chat.already_asked":
      "'in any language': same evidence as chat.fallback, the language-mirroring rule in prompt.ts, not a guarantee about where a figure came from.",
    "components-tour.step.chat.bullet.1":
      "'Ask in any language' is verbatim the prompt.ts rule ('Mirror the language of the question, whatever it is'), verified in production outside es/en/pt.",
    "components-tour.step.welcome.lede":
      "'the same 10 axes for all of them' enumerates the corpus rather than promising a property: 25 countries x 10 axes exist in public/data/parameter-cache. 'Skippable at any point' holds now that mustComplete is gone: the skip button renders on every beat and ESC closes unconditionally.",
    "components-tour.step.pillars.lede":
      "'every cited answer' and 'each pillar' describe the four-pillar diagram on screen, not a system capability.",
    "components-tour.step.map.lede":
      "'Every country is scored' is checkable: scores.json carries a composite for all 25 countries (LATAM aside).",
    "components-tour.step.country.bullet.2":
      "scoped to 'country indicator': sweeping the 260 parameter-cache payloads finds 4 null sources, all of them on the LATAM aggregate geography.",
    "components-tour.step.chat.bullet.2":
      "'has to arrive' is the prompt rule, not a claim that it always holds; the second half states what happens when it does not.",
    "components-tour.step.sovereign.bullet.1":
      "verbatim from pilares.p2.c3: an architecture commitment about our own pipeline (there is no fine-tuning step), not a capability a visitor can check on screen.",
  },
  pt: {
    "components-tour.chat.fallback":
      "'em qualquer idioma' é a regra de saída do chat, não uma propriedade dos dados: prompt.ts manda espelhar o idioma da pergunta, seja qual for (holandês, francês, kreyòl inclusive).",
    "components-tour.chat.already_asked":
      "'em qualquer idioma': mesma evidência de chat.fallback, a regra de espelho de idioma em prompt.ts, não uma garantia sobre a proveniência de um número.",
    "components-tour.step.chat.bullet.1":
      "'Pergunte em qualquer idioma' é a regra de prompt.ts ('Mirror the language of the question, whatever it is'), verificada em produção fora de es/en/pt.",
    "components-tour.step.welcome.lede":
      "'os mesmos 10 eixos para todos' enumera o corpus, não promete uma propriedade: 25 países x 10 eixos existem em public/data/parameter-cache. 'Dá para pular a qualquer momento' vale desde que mustComplete deixou de existir: o botão de pular aparece em todos os passos e ESC fecha sem condição.",
    "components-tour.step.pillars.lede":
      "'cada resposta citada' e 'cada pilar' descrevem o diagrama de quatro pilares na tela, não uma capacidade do sistema.",
    "components-tour.step.map.lede":
      "'Cada país é pontuado' é verificável: scores.json traz composite nos 25 países (LATAM à parte).",
    "components-tour.step.country.bullet.2":
      "delimitado a 'indicador de país': a varredura dos 260 payloads de parameter-cache acha 4 nulos, todos na geografia agregada LATAM.",
    "components-tour.step.chat.bullet.2":
      "'deve chegar' é a regra do prompt, não uma afirmação de que sempre acontece; a segunda metade diz o que ocorre quando não acontece.",
    "components-tour.step.sovereign.bullet.1":
      "verbatim de pilares.p2.c3: compromisso de arquitetura sobre o nosso próprio pipeline (não existe passo de fine-tuning), não uma capacidade medível na tela.",
  },
};

function quantifiersIn(lang: Lang, value: string): boolean {
  return QUANTIFIERS[lang].some((re) => re.test(value));
}

for (const lang of LANGS) {
  test(`${lang} makes no unreviewed universal claim about a platform capability`, () => {
    const offenders = Object.entries(DICTS[lang])
      .filter(([k, v]) => quantifiersIn(lang, v) && !(k in QUANTIFIER_ALLOWLIST[lang]))
      .map(([k]) => k);
    expect(offenders).toEqual([]);
  });

  test(`${lang} keeps the quantifier allowlist free of stale entries`, () => {
    const stale = Object.keys(QUANTIFIER_ALLOWLIST[lang]).filter(
      (k) => !quantifiersIn(lang, get(lang, k)),
    );
    expect(stale).toEqual([]);
  });

  test(`${lang} justifies every quantifier allowlist entry`, () => {
    const unjustified = Object.entries(QUANTIFIER_ALLOWLIST[lang])
      .filter(([, why]) => why.trim().length < 40)
      .map(([k]) => k);
    expect(unjustified).toEqual([]);
  });
}

/**
 * Finding 5 (unresolved through three rounds). state-adm1.ts:177 mints citation
 * ids shaped `modeled-anchor-<ind>-<iso3>`; none of them appear in the 6,855
 * records of public/data/citations.json, inferSourceKey returns "UNKNOWN", and
 * StateOverviewSection renders them as a non-clickable ModeledEstimateChip. On
 * the tour's own demo country, opening a Chilean region shows real-looking
 * numbers for "Acceso a internet" and "Homicidios" with nothing behind the chip.
 * So the positive absolute has to go, and the carve-out has to say the record is
 * ABSENT, not merely that the cell is marked.
 */
const FIGURE_ABSOLUTE: Record<Lang, { banned: RegExp; scope: RegExp; noRecord: RegExp }> = {
  es: {
    banned: /Cada cifra resuelve a un registro de fuente/i,
    scope: /En las celdas nacionales/i,
    noRecord: /no hay registro detrás/i,
  },
  en: {
    banned: /Every figure resolves to a source record/i,
    scope: /In the national cells/i,
    noRecord: /there is no record behind it/i,
  },
  pt: {
    banned: /Cada número resolve para um registro de fonte/i,
    scope: /Nas células nacionais/i,
    noRecord: /não há registro por trás/i,
  },
};

test("the welcome lede scopes the source-record guarantee and admits the modeled gap", () => {
  for (const lang of LANGS) {
    const lede = get(lang, "components-tour.step.welcome.lede");
    expect(lede).not.toMatch(FIGURE_ABSOLUTE[lang].banned);
    expect(lede).toMatch(FIGURE_ABSOLUTE[lang].scope);
    expect(lede).toMatch(FIGURE_ABSOLUTE[lang].noRecord);
  }
});

const TITLE_ABSOLUTE: Record<Lang, RegExp> = {
  es: /cada cifra citada/i,
  en: /every figure cited/i,
  pt: /cada número citado/i,
};

test("the welcome title does not restate the absolute the lede just retracted", () => {
  for (const lang of LANGS) {
    expect(get(lang, "components-tour.step.welcome.title")).not.toMatch(TITLE_ABSOLUTE[lang]);
  }
});

/**
 * Finding 11. atlas-url-sync.ts writes exactly three keys (country, state,
 * parameter) and only while /atlas is mounted, so the permalink claim has to
 * open on the atlas the way map.bullet.4 already does.
 */
const URL_SCOPE: Record<Lang, { banned: RegExp; scoped: RegExp }> = {
  es: { banned: /^Cada vista es un enlace permanente/i, scoped: /^En el atlas/ },
  en: { banned: /^Every view is a permanent link/i, scoped: /^On the atlas/ },
  pt: { banned: /^Cada visão é um link permanente/i, scoped: /^No atlas/ },
};

test("the welcome permalink bullet is scoped to the atlas, like map.bullet.4", () => {
  for (const lang of LANGS) {
    const b3 = get(lang, "components-tour.step.welcome.bullet.3");
    expect(b3).not.toMatch(URL_SCOPE[lang].banned);
    expect(b3).toMatch(URL_SCOPE[lang].scoped);
  }
});

/**
 * Finding 8. Three of openChatAndAsk's five outcomes ("existing_thread",
 * "already_asked", "cancelled") produce no answer at all, and a fourth
 * ("fallback") means it errored or timed out. The sovereign beat therefore
 * cannot assert what the visitor just watched; it has to explain the mechanism
 * on its own.
 */
const WATCHED_IT: Record<Lang, { banned: RegExp; mechanism: RegExp }> = {
  es: { banned: /acabas de ver/i, mechanism: /se recuperan del corpus/i },
  en: { banned: /you just watched/i, mechanism: /retrieved from the corpus/i },
  pt: { banned: /você acabou de ver/i, mechanism: /recuperados do corpus/i },
};

test("the sovereign lede explains the mechanism without asserting what the chat beat did", () => {
  for (const lang of LANGS) {
    const lede = get(lang, "components-tour.step.sovereign.lede");
    expect(lede).not.toMatch(WATCHED_IT[lang].banned);
    expect(lede).toMatch(WATCHED_IT[lang].mechanism);
  }
});

/**
 * The panel promise, restated against the shipped rule. bullet.4 has now been
 * wrong three times, so every retracted promise is banned across the WHOLE
 * dictionary rather than only checked on bullet 4:
 *
 *  1. It once said the panel "stays open when the tour ends, with the thread
 *     intact". shouldCloseChatPanel() dismisses it, because the surface
 *     otherwise sits on top of the very pilot page the next beat describes. The
 *     timeout card carried the same promise, one beat before the close, which is
 *     why the sweep is dictionary-wide.
 *  2. It then said a panel the VISITOR opened is left alone. That ownership
 *     carve-out is gone: a visitor-opened panel buried the pilots beat exactly
 *     the same way, and closing costs them nothing, so the rule now closes
 *     whoever opened it.
 *  3. It then scoped the close to LEAVING THIS CHAPTER. The shipped rule is
 *     stated over the destination beat's own data, not over the `ia` chapter,
 *     and the chapter framing is wrong in both directions: a ChapterRail jump to
 *     `welcome` leaves the panel up (that beat is a full-bleed overlay and needs
 *     nothing behind it), while `map`, `country` and a deep link straight to
 *     `?tour=pilotos` all close it without any chapter having been left. Banned
 *     dictionary-wide like the other two.
 *
 * What has to survive in the copy: the close is stated, it is stated with the
 * condition that actually governs it (a beat that needs the screen behind it),
 * it is stated as unconditional on who opened the panel, and closing is not
 * resetting (chatStore.closePanel is `set({ open: false })` and nothing else -
 * `turns` and `citations` are untouched, saveSession has already mirrored them
 * to sessionStorage, and ChatLauncher renders the reopen button whenever
 * `!open`).
 */
const PANEL_CLOSE: Record<
  Lang,
  {
    bannedStaysOpen: RegExp;
    bannedOwnership: RegExp;
    bannedChapterScope: RegExp;
    closes: RegExp;
    keeps: RegExp;
    whoever: RegExp;
  }
> = {
  es: {
    bannedStaysOpen: /(panel|chat)[^.;:]*(sigue|queda) abierto/i,
    bannedOwnership: /no se toca/i,
    bannedChapterScope: /(cierra|se cierra)[^.;:]*al salir de este capítulo/i,
    closes: /cierra el panel en cuanto un paso necesita la pantalla/i,
    keeps: /el hilo queda guardado/i,
    whoever: /lo haya abierto él o tú/i,
  },
  en: {
    bannedStaysOpen: /(panel|chat) stays open/i,
    bannedOwnership: /is left alone/i,
    bannedChapterScope: /closes[^.;:]*on the way out of this chapter/i,
    closes: /closes the panel as soon as a beat needs the screen behind it/i,
    keeps: /the thread is kept/i,
    whoever: /whether it opened it or you did/i,
  },
  pt: {
    bannedStaysOpen: /(painel|chat) continua aberto/i,
    bannedOwnership: /não é tocado/i,
    bannedChapterScope: /(fecha|se fecha)[^.;:]*ao sair deste capítulo/i,
    closes: /fecha o painel assim que um passo precisa da tela que está atrás/i,
    keeps: /o fio fica guardado/i,
    whoever: /tenha sido ele ou você quem o abriu/i,
  },
};

test("the chat panel bullet matches shouldCloseChatPanel, every half of it", () => {
  // The behaviour the copy has to describe, read from the rule itself. The
  // condition is the beat's own data: an anchor to spotlight or a route it just
  // navigated to. `chat` is the exception in both halves - it has a target and a
  // route, and its verb opens the panel.
  expect(shouldCloseChatPanel({ target: "pilot-hero", route: "/pilotos/x" })).toBe(true);
  expect(shouldCloseChatPanel({ route: "/atlas" })).toBe(true);
  expect(shouldCloseChatPanel({})).toBe(false);
  expect(
    shouldCloseChatPanel({ target: "chat-panel", route: "/atlas", action: "openChatAndAsk" }),
  ).toBe(false);
  for (const lang of LANGS) {
    for (const [key, value] of Object.entries(DICTS[lang])) {
      expect(`${key}: ${value}`).not.toMatch(PANEL_CLOSE[lang].bannedStaysOpen);
      expect(`${key}: ${value}`).not.toMatch(PANEL_CLOSE[lang].bannedOwnership);
      expect(`${key}: ${value}`).not.toMatch(PANEL_CLOSE[lang].bannedChapterScope);
    }
    const b4 = get(lang, "components-tour.step.chat.bullet.4");
    expect(b4).toMatch(PANEL_CLOSE[lang].closes);
    expect(b4).toMatch(PANEL_CLOSE[lang].keeps);
    expect(b4).toMatch(PANEL_CLOSE[lang].whoever);
  }
});

/**
 * Defect 6. The lede closed on an unqualified universal: the answer comes back
 * with its citation attached "sea cual sea el proveedor" / "whichever provider
 * sits behind it" / "seja qual for o provedor". handler.ts emits an
 * `uncited_figures` count precisely because figures do arrive without one
 * (chat-loop.test.ts asserts uncited_figures === 2 on a normal reply). Both true
 * halves survive - the grounding discipline and the provider-independence of the
 * seam - but the per-answer guarantee is replaced by the citation RULE plus what
 * happens when it is missed.
 */
const HANDLER_SRC = readFileSync(join(ROOT, "server", "chat", "handler.ts"), "utf8");

const CITATION_PER_ANSWER: Record<Lang, { banned: RegExp[]; failureMode: RegExp }> = {
  es: {
    banned: [/sea cual sea el proveedor/i, /vuelve con la cita al lado/i],
    failureMode: /la verificación la cuenta/i,
  },
  en: {
    banned: [/whichever provider/i, /comes back with the citation beside it/i],
    failureMode: /the verification pass counts it/i,
  },
  pt: {
    banned: [/seja qual for o provedor/i, /volta com a citação ao lado/i],
    failureMode: /a verificação o contabiliza/i,
  },
};

test("the sovereign lede states the citation rule with its failure mode, not a per-answer guarantee", () => {
  // The premise: the server counts uncited figures, so they exist.
  expect(HANDLER_SRC).toContain("uncited_figures");
  for (const lang of LANGS) {
    const lede = get(lang, "components-tour.step.sovereign.lede");
    for (const re of CITATION_PER_ANSWER[lang].banned) expect(lede).not.toMatch(re);
    expect(lede).toMatch(CITATION_PER_ANSWER[lang].failureMode);
  }
});

/**
 * Finding 7, RE-AIMED after the pilot-corpus collapse.
 *
 * It used to read: DecisionMakers.tsx renders t("pilots.section.dms_note")
 * unconditionally, and that string was "(placeholder · se reemplaza con
 * nombres reales)", so the bullet had to admit the section called itself a
 * placeholder. Both premises are gone. `pilots.section.dms_note` now reads
 * "Sólo contrapartes con nombre y cargo verificables", and the pinned demo
 * pilot's roster is five named, sourced people. Copy that still called the
 * section a placeholder would now be the false claim.
 *
 * What replaces it is the durable form of the same guard: the bullet must not
 * quote a head-count (that is what rotted), and it must stay consistent with the
 * section label the page actually prints and with the pinned record's roster.
 *
 * The record is read THROUGH `DEMO.pilot` rather than by literal path, so a
 * deleted pilot fails this file instead of throwing ENOENT before any test runs
 * — which is exactly how the collapse took the whole suite down.
 */
interface DemoPilot {
  decision_makers?: { persona_id?: string }[];
  financing_instruments?: string[];
}
const DEMO_PILOT: DemoPilot = JSON.parse(
  readFileSync(join(ROOT, "public", "data", "pilots", `${DEMO.pilot}.json`), "utf8"),
);
const DMS_NOTE: Record<Lang, string> = {
  es: esPilots["pilots.section.dms_note"],
  en: enPilots["pilots.section.dms_note"],
  pt: ptPilots["pilots.section.dms_note"],
};

test("the pilots decision-maker bullet does not quote a head-count that can rot", () => {
  const dms = DEMO_PILOT.decision_makers ?? [];
  const named = dms.filter((d) => d.persona_id);
  // The premise of the rewrite: the pinned roster is fully named, so any copy
  // that describes it as mostly-unnamed is stale.
  expect(dms.length).toBeGreaterThan(0);
  expect(named.length).toBe(dms.length);
  for (const lang of LANGS) {
    const b4 = get(lang, "components-tour.step.pilots.bullet.4");
    // No number, spelled or digit — the count belongs to the data, not the copy.
    expect(b4).not.toMatch(
      /\b(una|dos|tres|cuatro|cinco|one|two|three|four|five|uma|duas|três|quatro|cinco|\d+)\b/i,
    );
    // And it may not call the section something the section does not call itself.
    expect(DMS_NOTE[lang]).not.toMatch(/placeholder/i);
    expect(b4).not.toMatch(/placeholder/i);
  }
});

/**
 * Finding 13, RE-AIMED for the same reason as finding 7.
 *
 * FinancingInstruments.tsx has two branches and the bullet must describe the one
 * that actually runs for the pinned pilot: the explicit-slug branch when
 * `pilot.financing_instruments` is non-empty (the page shows exactly those, no
 * screen), the sector+ticket heuristic when it is empty. The old copy described
 * the first branch and named a count of four; the pinned pilot moved to a record
 * that declares no instruments, so the screen DOES run and the count is gone.
 *
 * The assertion below therefore switches on the record instead of hardcoding a
 * branch, so re-pinning the tour can never again leave the bullet describing
 * machinery that does not execute. Both arms keep the invariant the finding was
 * really about: whatever is listed is a candidate, never a validated match.
 */
const BRANCH_COPY: Record<Lang, { screen: RegExp; handAuthored: RegExp }> = {
  es: { screen: /criba el catálogo/i, handAuthored: /escritos a mano/i },
  en: { screen: /screens the catalogue/i, handAuthored: /hand-authored/i },
  pt: { screen: /tria o catálogo/i, handAuthored: /escritos à mão/i },
};

/**
 * Defect 7, triaged. The maturity bullet said the page declares concept stage
 * "antes que cualquier cifra" / "before any figure" - an unqualified universal
 * about visual order that nobody can hold: the hero's right column already
 * carries the PDF/share block, and the KPI sidebar sits beside the body. What is
 * checkable is WHERE the declaration lives: pilotos.$slug.tsx:202-218 renders the
 * maturity label in the hero meta row, next to the parameter, the country and the
 * owner, above the whole body (Configurator, CashflowChart, CapitalStack...).
 */
const MATURITY_PLACEMENT: Record<Lang, { banned: RegExp; required: RegExp }> = {
  es: { banned: /antes que cualquier cifra/i, required: /cabecera de la ficha/i },
  en: { banned: /before any figure/i, required: /page header/i },
  pt: { banned: /antes de qualquer número/i, required: /cabeçalho da ficha/i },
};

test("the maturity bullet places the declaration instead of ordering it against every figure", () => {
  for (const lang of LANGS) {
    const b5 = get(lang, "components-tour.step.pilots.bullet.5");
    expect(b5).not.toMatch(MATURITY_PLACEMENT[lang].banned);
    expect(b5).toMatch(MATURITY_PLACEMENT[lang].required);
  }
});

test("the financing bullet describes the branch that actually runs for the pinned pilot", () => {
  const explicit = (DEMO_PILOT.financing_instruments ?? []).length > 0;
  for (const lang of LANGS) {
    const b2 = get(lang, "components-tour.step.pilots.bullet.2");
    if (explicit) {
      // Hand-authored slugs: the page shows those, and no screen runs.
      expect(b2).toMatch(BRANCH_COPY[lang].handAuthored);
      expect(b2).not.toMatch(BRANCH_COPY[lang].screen);
    } else {
      // No slugs: the sector + ticket heuristic runs, and the copy must say so.
      expect(b2).toMatch(BRANCH_COPY[lang].screen);
    }
    // Either way: candidates, never a validated match.
    expect(b2).toMatch(CATALOGUE[lang].candidate);
  }
});

/**
 * Finding 6, and its CONTRACT CHANGE (defect 8). The old rule made the finish
 * lede quote `components-tour.link` verbatim, to stop ES/PT from sending readers
 * to a "↺ recorrido" that does not exist. But quoting the label is itself wrong:
 * atlas.tsx:176 renders that button inside a class list containing `uppercase`,
 * so the header reads "↺ TOUR" and the lede quoted a string no reader sees as
 * written. The lede now DESCRIBES the control instead, and must not quote any
 * language's label - which also lets atlas.tsx restyle or re-glyph the button
 * without making the copy false.
 *
 * It also has to stay scoped to wide screens: MobileAtlas's TopNav is rendered
 * with no `extras` (atlas.tsx:400), so below 768px (useIsMobile) there is no
 * reopen control at all, while `finish` still runs on mobile (steps.ts).
 */
const REOPEN_SCOPE: Record<Lang, RegExp> = {
  es: /pantalla ancha.*cabecera del atlas/i,
  en: /wide screen.*atlas header/i,
  pt: /tela larga.*cabeçalho do atlas/i,
};

test("the finish lede describes the reopen control instead of quoting its label", () => {
  const labels = LANGS.map((l) => get(l, "components-tour.link"));
  for (const lang of LANGS) {
    const lede = get(lang, "components-tour.step.finish.lede");
    for (const label of labels) {
      expect(label.length).toBeGreaterThan(0);
      expect(lede).not.toContain(label);
    }
    expect(lede).toMatch(REOPEN_SCOPE[lang]);
  }
});

test("the reopen label reads the same in all three languages", () => {
  const labels = new Set(LANGS.map((l) => get(l, "components-tour.link")));
  expect(labels.size).toBe(1);
});

/**
 * Finding 9. The finish step's action is `resetRegion` (steps.ts), which clears
 * whatever country or state the visitor had selected before starting. "Just as
 * you found it" was therefore false for anyone who had already drilled in.
 */
const LEFT_AS_FOUND: Record<Lang, { banned: RegExp; honest: RegExp }> = {
  es: { banned: /tal como lo encontraste/i, honest: /esa selección queda deshecha/i },
  en: { banned: /just as you found it/i, honest: /that selection is cleared/i },
  pt: { banned: /tal como você o encontrou/i, honest: /essa seleção é desfeita/i },
};

test("the finish lede says the region reset clears a prior selection", () => {
  for (const lang of LANGS) {
    const lede = get(lang, "components-tour.step.finish.lede");
    expect(lede).not.toMatch(LEFT_AS_FOUND[lang].banned);
    expect(lede).toMatch(LEFT_AS_FOUND[lang].honest);
  }
});

/**
 * Finding 12, recorded rather than fixed. kbd_hint promises "ESC para saltar",
 * which is only true once the tour orchestrator wires ESC to the SKIP exit
 * (seen, never re-offered) rather than to a plain close. This test pins the
 * promise so that, if that wiring is dropped, the dependency is visible here.
 */
test("both keyboard hints promise ESC = skip in every language", () => {
  const ESC_SKIP: Record<Lang, RegExp> = {
    es: /ESC para saltar/i,
    en: /ESC to skip/i,
    pt: /ESC para pular/i,
  };
  for (const lang of LANGS) {
    for (const key of ["components-tour.kbd_hint", "components-tour.kbd_hint_field"]) {
      expect(get(lang, key)).toMatch(ESC_SKIP[lang]);
    }
  }
});

/**
 * The `chat` beat's entry verb opens the panel and ChatPanel focuses its
 * composer, so `isEditableTarget` makes the tour's arrows, Space and Enter all
 * yield there: the two keys the default hint advertises are the wrong ones, and
 * the key that does work, Tab, was named on no card at all. The field line has
 * to name it, or the beat where the keyboard is most confusing still says
 * nothing true about it.
 */
test("the field hint names Tab and the default one does not have to", () => {
  const TAB: Record<Lang, RegExp> = {
    es: /^tab sale del campo/i,
    en: /^tab leaves the field/i,
    pt: /^tab sai do campo/i,
  };
  for (const lang of LANGS) {
    expect(get(lang, "components-tour.kbd_hint_field")).toMatch(TAB[lang]);
    // The two lines are distinct, so a copy edit cannot collapse them into one.
    expect(get(lang, "components-tour.kbd_hint_field")).not.toBe(
      get(lang, "components-tour.kbd_hint"),
    );
  }
});

/**
 * This test used to assert the field hint applied to exactly `["chat"]`, keyed
 * on the entry verb. That fact CHANGED, and the test is updated rather than
 * worked around: making `sovereign` anchored on `chat-panel` put the panel into
 * that beat's Tab cycle too, so the composer is one Tab away there and the
 * arrows the default line advertises do nothing once focus is in it. Measured
 * before the fix, at 1440x900 on beat 6/8: Tab into the composer, press
 * ArrowRight, the beat does not advance while the footer says it will.
 *
 * The set is now DERIVED from `composerReachable`, the same predicate the trap
 * runs, so the hint cannot drift away from the cycle again.
 */
test("the field hint covers exactly the beats where the composer is reachable", () => {
  const fieldHinted = (isMobile: boolean, panelOpen: boolean) =>
    stepsFor(isMobile)
      .filter(
        (s) =>
          kbdHintKey(composerReachable(s, effectiveLayout(s, isMobile), panelOpen)) ===
          "components-tour.kbd_hint_field",
      )
      .map((s) => s.id);

  // Desktop, panel up: `chat`'s own verb parks focus in the composer, and
  // `sovereign` docks the panel beside the card, which puts it in the cycle.
  expect(fieldHinted(false, true)).toEqual(["chat", "sovereign"]);
  // Phones: every beat degrades to an overlay, so the panel sits behind an 82%
  // sheet and out of the cycle. Only the beat whose verb focuses the composer
  // keeps the field line - and it must, because the panel opens and autofocuses
  // there too.
  expect(fieldHinted(true, true)).toEqual(["chat"]);
  // No panel, nothing to Tab into. `chat` still qualifies: its verb is about to
  // open one.
  expect(fieldHinted(false, false)).toEqual(["chat"]);
  // And the default line is what every other beat gets.
  expect(kbdHintKey(false)).toBe("components-tour.kbd_hint");
});
