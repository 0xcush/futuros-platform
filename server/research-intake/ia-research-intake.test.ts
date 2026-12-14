import { describe, expect, test } from "bun:test";
import {
  AVAILABILITY,
  FIELD_COPY,
  FORM_COPY,
  ISO_4217,
  LIMITS,
  PAYLOAD_KEYS,
  PUBLICATION_FORMAT,
  RATE_BASIS,
  RESTRICTIONS,
  SCHEMA_VERSION,
  UI_FIELD_ORDER,
  VERTICALS,
  buildPayload,
  cleanText,
  disabledForOthers,
  disabledForSlot,
  emptyFormState,
  normalizeAmount,
  normalizeCurrency,
  rankingErrors,
  validateForm,
  validateSubmission,
  verticalOptionLabel,
  visibleConditionals,
  ANSWER_KEYS,
  INTAKE_COUNTRIES,
  intakeAnswers,
  normalizeWhatsapp,
  type FormState,
} from "./ia-research-intake";
import { INSTITUTO_COUNTRIES } from "../../src/lib/instituto-content";

const ID = "3f2b8c1e-9a4d-4e7f-8b2a-1c5d6e7f8a9b";

function validState(over: Partial<FormState> = {}): FormState {
  return {
    ...emptyFormState(),
    email: "ana@example.org",
    whatsapp: "+52 55 1234 5678",
    country: "MX",
    institution: "Universidad Nacional",
    role: "Investigadora",
    full_name: "Ana Pérez",
    vertical_choice_1: 3,
    availability: "2to5_week",
    rate_basis: "discuss",
    publication_format: "both",
    institutional_restrictions: ["none"],
    ...over,
  };
}

function wire(over: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...buildPayload(validState(), ID), ...over };
}

function ok(body: unknown) {
  const r = validateSubmission(body);
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r.errors)}`);
  return r.value;
}

function errs(body: unknown): Record<string, string> {
  const r = validateSubmission(body);
  if (r.ok) throw new Error("expected rejection");
  return r.errors;
}

describe("catalog and options", () => {
  test("verticals: ids 1–10 in fixed spec order", () => {
    expect(VERTICALS.map((v) => v.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(VERTICALS.map(verticalOptionLabel)).toEqual([
      "1. Descubrimiento científico",
      "2. Economía y trabajo",
      "3. Gobernanza",
      "4. Bienes públicos digitales",
      "5. Cómputo y recursos naturales",
      "6. Salud",
      "7. Educación",
      "8. Integridad electoral",
      "9. Seguridad y justicia",
      "10. Finanzas",
    ]);
  });

  test("option lists in spec order with exact labels", () => {
    expect(AVAILABILITY.map((o) => [o.value, o.label])).toEqual([
      ["lt2_week", "Menos de 2 horas por semana"],
      ["2to5_week", "De 2 a 5 horas por semana"],
      ["gt5to10_week", "Más de 5 y hasta 10 horas por semana"],
      ["gt10_week", "Más de 10 horas por semana"],
      ["other", "Otro"],
    ]);
    expect(RATE_BASIS.map((o) => [o.value, o.label])).toEqual([
      ["hourly", "Tarifa por hora"],
      ["deliverable", "Tarifa por pieza / entregable"],
      ["discuss", "Prefiero conversarlo"],
      ["other", "Otro"],
    ]);
    expect(PUBLICATION_FORMAT.map((o) => [o.value, o.label])).toEqual([
      ["academic_paper", "Paper académico"],
      ["agile_report", "Informe ágil"],
      ["both", "Ambos"],
      ["no_preference", "Sin preferencia"],
    ]);
    expect(RESTRICTIONS.map((o) => [o.value, o.label])).toEqual([
      ["irb", "Necesito aprobación o exención de un IRB / comité de ética para hacer entrevistas"],
      ["employer_permission", "Necesito autorización de mi empleador o universidad"],
      ["publication_restrictions", "Restricciones para publicar o firmar como investigador"],
      ["conflict_of_interest", "Posibles conflictos de interés (financiamiento, empleador, clientes)"],
      ["none", "Ninguna"],
      ["other", "Otro"],
    ]);
  });

  test("copy: key strings exact, every UI field has label + help, no TBD or internal notes", () => {
    expect(FORM_COPY.title).toBe("Investigación de IA");
    expect(FORM_COPY.submit).toBe("Enviar respuestas");
    expect(FORM_COPY.sending).toBe("Enviando…");
    expect(FORM_COPY.draft).toBe("Formulario en preparación. El envío aún no está disponible");
    expect(FORM_COPY.saveFailed).toBe("No pudimos guardar tus respuestas. Intenta de nuevo.");
    expect(FORM_COPY.errors.duplicateVertical).toBe("Elige una vertical distinta.");
    expect(FORM_COPY.errors.secondFirst).toBe("Selecciona primero tu 2ª opción.");
    expect(FORM_COPY.errors.noneExclusive).toBe("Ninguna no puede combinarse con otras opciones.");
    expect(FORM_COPY.tooLarge).toBe("Tus respuestas son demasiado largas. Acorta los textos más extensos e intenta de nuevo.");
    expect(FORM_COPY.intro[1]).toContain("Diálogo Global de la ONU sobre Gobernanza de la IA");
    expect(FORM_COPY.intro.join(" ")).not.toContain("UN Global Dialogue");
    expect(FIELD_COPY.invitees.help).toContain("Una por línea: nombre, vertical y por qué la invitarías.");
    for (const text of [...FORM_COPY.intro, ...Object.values(FORM_COPY.errors), ...Object.values(FIELD_COPY).map((f) => f.help)]) {
      expect(text).not.toContain("\u2014");
    }
    expect(Object.values(FORM_COPY.sections)).toEqual([
      "Contacto",
      "Sobre ti",
      "Verticales",
      "Disponibilidad y condiciones",
      "Red y fuentes",
    ]);
    expect(Object.keys(FIELD_COPY).sort()).toEqual([...UI_FIELD_ORDER].sort());
    for (const f of Object.values(FIELD_COPY)) {
      expect(f.label.length).toBeGreaterThan(0);
      expect(f.help.length).toBeGreaterThan(0);
    }
    const all = JSON.stringify([FORM_COPY, FIELD_COPY, AVAILABILITY, RATE_BASIS, PUBLICATION_FORMAT, RESTRICTIONS]);
    expect(all).not.toMatch(/TBD|Protocol Labs|presupuesto/i);
    expect(FORM_COPY.errors.unavailableDatesTooLong).toBe("Usa como máximo 2.000 caracteres.");
  });

  test("ISO 4217 list: actives in, withdrawn and test codes out", () => {
    for (const c of ["USD", "EUR", "BRL", "MXN", "CLP", "ARS", "COP", "PEN", "UYU", "VES", "VED", "XCG", "ZWG", "SLE"]) {
      expect(ISO_4217.has(c)).toBe(true);
    }
    for (const c of ["XTS", "XXX", "HRK", "VEF", "VEB", "ZWL", "SLL", "ANG", "ABC", "US", "USDD"]) {
      expect(ISO_4217.has(c)).toBe(false);
    }
    expect(normalizeCurrency(" usd ")).toBe("USD");
    expect(normalizeCurrency("abc")).toBeNull();
  });
});

describe("normalizeAmount", () => {
  test.each([
    ["12", "12"],
    ["12,5", "12.5"],
    ["12.50", "12.50"],
    [" 1500 ", "1500"],
    ["012", "12"],
    ["0,5", "0.5"],
    ["0.01", "0.01"],
  ])("%p → %p", (raw, out) => expect(normalizeAmount(raw)).toBe(out));

  test.each([[""], ["   "]])("%p → null", (raw) => expect(normalizeAmount(raw)).toBeNull());

  test.each([["0"], ["0,00"], ["-5"], ["12.345"], ["1.234,56"], ["1,234.56"], ["12."], [",5"], ["abc"], ["1e3"], ["+3"], ["1 000"]])(
    "%p → invalid",
    (raw) => expect(normalizeAmount(raw)).toBe("invalid"),
  );
});

describe("ranking helpers", () => {
  test("duplicates flag the later slot; 3ª without 2ª flags slot 2", () => {
    expect(rankingErrors(3, null, null)).toEqual({});
    expect(rankingErrors(3, 3, null)).toEqual({ vertical_choice_2: "Elige una vertical distinta." });
    expect(rankingErrors(3, 4, 3)).toEqual({ vertical_choice_3: "Elige una vertical distinta." });
    expect(rankingErrors(3, 4, 4)).toEqual({ vertical_choice_3: "Elige una vertical distinta." });
    expect(rankingErrors(3, 3, 3)).toEqual({
      vertical_choice_2: "Elige una vertical distinta.",
      vertical_choice_3: "Elige una vertical distinta.",
    });
    expect(rankingErrors(3, null, 5)).toEqual({ vertical_choice_2: "Selecciona primero tu 2ª opción." });
  });

  test("disabled sets", () => {
    expect([...disabledForSlot(1, [3, 5, null])]).toEqual([5]);
    expect([...disabledForSlot(2, [3, 5, 7])].sort()).toEqual([3, 7]);
    expect([...disabledForSlot(3, [null, null, 7])]).toEqual([]);
    expect([...disabledForOthers([3, null, 7])].sort()).toEqual([3, 7]);
  });

  test("visible conditionals", () => {
    expect(visibleConditionals(validState())).toEqual({
      country_other: false,
      availability_other: false,
      rate_other: false,
      rate_amount: false,
      rate_currency: false,
    });
    expect(visibleConditionals(validState({ availability: "other", rate_basis: "hourly", country: "other" }))).toEqual({
      country_other: true,
      availability_other: true,
      rate_other: false,
      rate_amount: true,
      rate_currency: true,
    });
  });
});

describe("buildPayload", () => {
  test("storage shape minus submitted_at, keys in order, nulls for empty optionals", () => {
    const p = buildPayload(validState(), ID);
    expect(Object.keys(p)).toEqual([...PAYLOAD_KEYS]);
    expect(p).toEqual({
      schema_version: SCHEMA_VERSION,
      submission_id: ID,
      email: "ana@example.org",
      whatsapp: "+525512345678",
      country: "MX",
      country_other: null,
      institution: "Universidad Nacional",
      role: "Investigadora",
      full_name: "Ana Pérez",
      vertical_choices: [3],
      other_verticals: [],
      availability: "2to5_week",
      availability_other: null,
      unavailable_dates: null,
      rate_basis: "discuss",
      rate_other: null,
      rate_amount: null,
      rate_currency: null,
      publication_format: "both",
      invitees: null,
      networks: null,
      data_sources: null,
      institutional_restrictions: ["none"],
      restriction_details: null,
    });
  });

  test("hidden conditional values are not transmitted", () => {
    const p = buildPayload(
      validState({
        availability: "gt10_week",
        availability_other: "12 horas por mes",
        rate_basis: "discuss",
        rate_other: "por proyecto",
        rate_amount: "50",
        rate_currency: "USD",
      }),
      ID,
    );
    expect(p.availability_other).toBeNull();
    expect(p.rate_other).toBeNull();
    expect(p.rate_amount).toBeNull();
    expect(p.rate_currency).toBeNull();
  });

  test("currency dropped when no amount; amount normalized; currency uppercased; text trimmed", () => {
    expect(buildPayload(validState({ rate_basis: "hourly", rate_currency: "USD" }), ID).rate_currency).toBeNull();
    const p = buildPayload(
      validState({ rate_basis: "deliverable", rate_amount: " 1500,5 ", rate_currency: " brl ", full_name: "  Ana  ", invitees: "  x  " }),
      ID,
    );
    expect(p.rate_amount).toBe("1500.5");
    expect(p.rate_currency).toBe("BRL");
    expect(p.full_name).toBe("Ana");
    expect(p.invitees).toBe("x");
  });

  test("vertical_choices without gaps; other_verticals ascending", () => {
    expect(
      buildPayload(validState({ vertical_choice_1: 9, vertical_choice_2: 2, vertical_choice_3: 5 }), ID).vertical_choices,
    ).toEqual([9, 2, 5]);
    expect(buildPayload(validState({ vertical_choice_1: 9, vertical_choice_2: 2 }), ID).vertical_choices).toEqual([9, 2]);
    expect(buildPayload(validState({ other_verticals: [10, 1, 6] }), ID).other_verticals).toEqual([1, 6, 10]);
  });
});

describe("validateSubmission (server, strict)", () => {
  test("valid with only the 1ª opción; 2ª/3ª optional", () => {
    expect(ok(wire()).vertical_choices).toEqual([3]);
    expect(ok(wire({ vertical_choices: [3, 1] })).vertical_choices).toEqual([3, 1]);
    expect(ok(wire({ vertical_choices: [3, 1, 10] })).vertical_choices).toEqual([3, 1, 10]);
  });

  test("rejects duplicates, gaps, empties, out-of-range and non-integers in the ranking", () => {
    for (const vc of [[], [3, 3], [3, null, 5], [null, 3], [0], [11], [2.5], ["3"], [1, 2, 3, 4], null, "3"]) {
      expect(errs(wire({ vertical_choices: vc })).vertical_choices).toBeDefined();
    }
  });

  test("other_verticals: excludes ranking, max 7, distinct, normalized ascending", () => {
    expect(errs(wire({ other_verticals: [3, 4] })).other_verticals).toBeDefined();
    expect(errs(wire({ other_verticals: [1, 2, 4, 5, 6, 7, 8, 9] })).other_verticals).toBeDefined();
    expect(errs(wire({ other_verticals: [4, 4] })).other_verticals).toBeDefined();
    expect(errs(wire({ other_verticals: [11] })).other_verticals).toBeDefined();
    expect(ok(wire({ other_verticals: [10, 1, 2, 4, 5, 6, 7] })).other_verticals).toEqual([1, 2, 4, 5, 6, 7, 10]);
  });

  test("unknown keys, missing required keys, schema_version, submission_id", () => {
    expect(errs(wire({ email: "x@y.z" })).email).toBeDefined();
    expect(errs(wire({ vertical_choice_1: 3 })).vertical_choice_1).toBeDefined();
    expect(errs(wire({ submitted_at: "2026-01-01T00:00:00Z" })).submitted_at).toBeDefined();
    // JSON.parse makes "__proto__" an own key; it must be rejected like any other unknown key.
    const proto = JSON.parse(`{"__proto__":"x",${JSON.stringify(wire()).slice(1)}`) as Record<string, unknown>;
    expect(Object.keys(proto)).toContain("__proto__");
    const protoErrs = errs(proto);
    expect(Object.prototype.hasOwnProperty.call(protoErrs, "__proto__")).toBe(true);
    const missing = wire();
    delete missing.full_name;
    expect(errs(missing).full_name).toBeDefined();
    expect(errs(wire({ schema_version: "ia-research-intake-v1" })).schema_version).toBeDefined();
    expect(errs(wire({ submission_id: "not-a-uuid" })).submission_id).toBeDefined();
    for (const bad of [null, undefined, "x", 3, [], [wire()]]) {
      expect(validateSubmission(bad).ok).toBe(false);
    }
  });

  test("absent optional keys normalize to null / []; persisted object has no extra keys", () => {
    const body: Record<string, unknown> = {
      schema_version: SCHEMA_VERSION,
      submission_id: ID,
      email: "ana@example.org",
      whatsapp: "+525512345678",
      country: "AR",
      institution: "Uni",
      role: "Rol",
      full_name: "Ana",
      vertical_choices: [1],
      availability: "lt2_week",
      rate_basis: "discuss",
      publication_format: "academic_paper",
      institutional_restrictions: ["irb"],
    };
    const v = ok(body);
    expect(Object.keys(v)).toEqual([...PAYLOAD_KEYS]);
    expect(v.other_verticals).toEqual([]);
    expect(v.country_other).toBeNull();
    expect(v.availability_other).toBeNull();
    expect(v.unavailable_dates).toBeNull();
    expect(v.restriction_details).toBeNull();
  });

  test("full_name: blank rejected, limit enforced (no truncation)", () => {
    expect(errs(wire({ full_name: "   " })).full_name).toBeDefined();
    expect(ok(wire({ full_name: "a".repeat(150) })).full_name).toHaveLength(150);
    expect(errs(wire({ full_name: "a".repeat(151) })).full_name).toBeDefined();
    expect(ok(wire({ full_name: `  ${"a".repeat(150)}  ` })).full_name).toHaveLength(150);
  });

  test("Otro requires detail; detail must be null when Otro is not chosen", () => {
    expect(errs(wire({ availability: "other" })).availability_other).toBeDefined();
    expect(errs(wire({ availability: "other", availability_other: "  " })).availability_other).toBeDefined();
    expect(ok(wire({ availability: "other", availability_other: " 12 horas por mes " })).availability_other).toBe(
      "12 horas por mes",
    );
    expect(errs(wire({ availability_other: "algo" })).availability_other).toBeDefined();
    expect(errs(wire({ availability: "other", availability_other: "a".repeat(301) })).availability_other).toBeDefined();
    expect(errs(wire({ rate_basis: "other" })).rate_other).toBeDefined();
    expect(ok(wire({ rate_basis: "other", rate_other: "por proyecto" })).rate_other).toBe("por proyecto");
    expect(errs(wire({ rate_other: "por proyecto" })).rate_other).toBeDefined();
    expect(errs(wire({ rate_basis: "other", rate_other: "a".repeat(301) })).rate_other).toBeDefined();
  });

  test("enums", () => {
    expect(errs(wire({ availability: "weekly" })).availability).toBeDefined();
    expect(errs(wire({ rate_basis: "free" })).rate_basis).toBeDefined();
    expect(errs(wire({ publication_format: "video" })).publication_format).toBeDefined();
    expect(errs(wire({ institutional_restrictions: ["nda"] })).institutional_restrictions).toBeDefined();
  });

  test("amount and currency are conditional; comma/dot decimals; currency case and list", () => {
    const hourly = (a: unknown, c: unknown) => wire({ rate_basis: "hourly", rate_amount: a, rate_currency: c });
    expect(ok(hourly(null, null)).rate_amount).toBeNull();
    expect(ok(hourly("12,5", "usd"))).toMatchObject({ rate_amount: "12.5", rate_currency: "USD" });
    expect(ok(wire({ rate_basis: "deliverable", rate_amount: "1500.50", rate_currency: "EUR" }))).toMatchObject({
      rate_amount: "1500.50",
      rate_currency: "EUR",
    });
    expect(errs(hourly("12", null)).rate_currency).toBeDefined();
    expect(errs(hourly("12", "")).rate_currency).toBeDefined();
    for (const c of ["ABC", "US", "XXX", "XTS", "usdd"]) expect(errs(hourly("12", c)).rate_currency).toBeDefined();
    for (const a of ["0", "-1", "12.345", "1.234,56", "abc", 12]) expect(errs(hourly(a, "USD")).rate_amount).toBeDefined();
    expect(errs(hourly(null, "USD")).rate_currency).toBeDefined();
    expect(errs(wire({ rate_basis: "discuss", rate_amount: "12", rate_currency: "USD" })).rate_amount).toBeDefined();
    expect(errs(wire({ rate_basis: "other", rate_other: "x", rate_amount: "12", rate_currency: "USD" })).rate_amount).toBeDefined();
  });

  test("restrictions: required, unique, Ninguna exclusive, Otro requires detail", () => {
    expect(errs(wire({ institutional_restrictions: [] })).institutional_restrictions).toBeDefined();
    expect(errs(wire({ institutional_restrictions: ["irb", "irb"] })).institutional_restrictions).toBeDefined();
    expect(errs(wire({ institutional_restrictions: ["none", "irb"] })).institutional_restrictions).toBe(
      "Ninguna no puede combinarse con otras opciones.",
    );
    expect(errs(wire({ institutional_restrictions: ["other"] })).restriction_details).toBeDefined();
    expect(ok(wire({ institutional_restrictions: ["irb", "other"], restriction_details: "Comité X, 30 días" })).restriction_details).toBe(
      "Comité X, 30 días",
    );
    expect(ok(wire({ institutional_restrictions: ["irb"], restriction_details: "plazo" })).restriction_details).toBe("plazo");
  });

  test("free text: dates free-form, limits enforced without truncation", () => {
    expect(ok(wire({ unavailable_dates: "del 20 de diciembre al 6 de enero, y la semana del 15 de febrero" })).unavailable_dates).toContain(
      "febrero",
    );
    const cases: [string, number][] = [
      ["unavailable_dates", LIMITS.unavailable_dates],
      ["invitees", LIMITS.invitees],
      ["networks", LIMITS.networks],
      ["data_sources", LIMITS.data_sources],
      ["restriction_details", LIMITS.restriction_details],
    ];
    for (const [k, n] of cases) {
      expect((ok(wire({ [k]: "a".repeat(n) })) as unknown as Record<string, string>)[k]).toHaveLength(n);
      expect(errs(wire({ [k]: "a".repeat(n + 1) }))[k]).toBeDefined();
    }
    expect(errs(wire({ invitees: 42 })).invitees).toBeDefined();
  });

  test("never throws on hostile input", () => {
    const hostile = Object.create({ inherited: 1 });
    hostile.full_name = { toString: () => { throw new Error("boom"); } };
    expect(() => validateSubmission(hostile)).not.toThrow();
    const getterBomb = {};
    Object.defineProperty(getterBomb, "full_name", { enumerable: true, get: () => { throw new Error("boom"); } });
    expect(validateSubmission(getterBomb).ok).toBe(false);
  });
});

describe("validateForm (client) messages", () => {
  test("empty form: required fields flagged", () => {
    const e = validateForm(emptyFormState());
    expect(Object.keys(e).sort()).toEqual(
      [
        "email",
        "whatsapp",
        "country",
        "institution",
        "role",
        "full_name",
        "vertical_choice_1",
        "availability",
        "rate_basis",
        "publication_format",
        "institutional_restrictions",
      ].sort(),
    );
  });

  test("ranking overlap with other_verticals keeps the checkbox and errors", () => {
    expect(validateForm(validState({ other_verticals: [3] })).other_verticals).toBe(FORM_COPY.errors.otherOverlapsRanking);
    expect(validateForm(validState({ other_verticals: [1, 2, 4, 5, 6, 7, 8, 9] })).other_verticals).toBe(FORM_COPY.errors.otherTooMany);
  });

  test("gap and duplicate in UI", () => {
    expect(validateForm(validState({ vertical_choice_3: 5 })).vertical_choice_2).toBe("Selecciona primero tu 2ª opción.");
    expect(validateForm(validState({ vertical_choice_2: 3 })).vertical_choice_2).toBe("Elige una vertical distinta.");
  });

  test("Ninguna combined with others errors (no silent uncheck)", () => {
    expect(validateForm(validState({ institutional_restrictions: ["none", "irb"] })).institutional_restrictions).toBe(
      "Ninguna no puede combinarse con otras opciones.",
    );
  });

  test("currency: required with amount, checked against list, case-insensitive", () => {
    expect(validateForm(validState({ rate_basis: "hourly", rate_amount: "20" })).rate_currency).toBe(FORM_COPY.errors.rateCurrencyRequired);
    expect(validateForm(validState({ rate_basis: "hourly", rate_amount: "20", rate_currency: "ABC" })).rate_currency).toBe(
      FORM_COPY.errors.rateCurrencyInvalid,
    );
    expect(validateForm(validState({ rate_basis: "hourly", rate_amount: "20", rate_currency: "usd" }))).toEqual({});
    expect(validateForm(validState({ rate_basis: "hourly", rate_currency: "ABC" }))).toEqual({});
  });
});

describe("client/server agreement: validateForm(s) empty ⇔ validateSubmission(buildPayload(s)).ok", () => {
  const long = (n: number) => "a".repeat(n);
  const cases: [string, Partial<FormState>][] = [
    ["minimal valid", {}],
    ["empty form", { ...emptyFormState() }],
    ["no email", { email: "" }],
    ["bad email", { email: "ana@" }],
    ["email upper + spaces", { email: "  Ana@Example.ORG " }],
    ["email over 254", { email: `${long(250)}@x.org` }],
    ["whatsapp no +", { whatsapp: "5512345678" }],
    ["whatsapp 7 digits", { whatsapp: "+1234567" }],
    ["whatsapp 16 digits", { whatsapp: "+1234567890123456" }],
    ["whatsapp separators", { whatsapp: "+52 (55) 1234-5678.9" }],
    ["no country", { country: "" }],
    ["country other w/o detail", { country: "other" }],
    ["country other with detail", { country: "other", country_other: "España" }],
    ["country other detail at 80", { country: "other", country_other: long(80) }],
    ["country other detail over 80", { country: "other", country_other: long(81) }],
    ["hidden country detail", { country: "MX", country_other: "España" }],
    ["institution 1 char", { institution: "U" }],
    ["institution at 160", { institution: long(160) }],
    ["institution over 160", { institution: long(161) }],
    ["role blank", { role: "   " }],
    ["role at 120", { role: long(120) }],
    ["role over 120", { role: long(121) }],
    ["blank name", { full_name: "   " }],
    ["name at limit", { full_name: long(150) }],
    ["name over limit", { full_name: long(151) }],
    ["no 1ª", { vertical_choice_1: null }],
    ["only 2ª", { vertical_choice_1: null, vertical_choice_2: 4 }],
    ["1ª+2ª", { vertical_choice_2: 4 }],
    ["1ª+2ª+3ª", { vertical_choice_2: 4, vertical_choice_3: 10 }],
    ["gap 1ª+3ª", { vertical_choice_3: 10 }],
    ["dup 2ª", { vertical_choice_2: 3 }],
    ["dup 3ª", { vertical_choice_2: 4, vertical_choice_3: 4 }],
    ["others ok", { other_verticals: [10, 1] }],
    ["others overlap", { vertical_choice_2: 4, other_verticals: [4] }],
    ["others 7", { other_verticals: [1, 2, 4, 5, 6, 7, 8] }],
    ["others 8", { other_verticals: [1, 2, 4, 5, 6, 7, 8, 9] }],
    ["availability other w/o detail", { availability: "other" }],
    ["availability other blank detail", { availability: "other", availability_other: "  " }],
    ["availability other with detail", { availability: "other", availability_other: "12 h/mes" }],
    ["availability other detail too long", { availability: "other", availability_other: long(301) }],
    ["hidden availability detail", { availability: "lt2_week", availability_other: long(999) }],
    ["no availability", { availability: "" }],
    ["dates at limit", { unavailable_dates: long(2000) }],
    ["dates over", { unavailable_dates: long(2001) }],
    ["no rate", { rate_basis: "" }],
    ["rate other w/o detail", { rate_basis: "other" }],
    ["rate other with detail", { rate_basis: "other", rate_other: "a convenir" }],
    ["rate other too long", { rate_basis: "other", rate_other: long(301) }],
    ["hourly no amount", { rate_basis: "hourly" }],
    ["hourly currency without amount", { rate_basis: "hourly", rate_currency: "ABC" }],
    ["hourly amount comma + lower currency", { rate_basis: "hourly", rate_amount: "12,5", rate_currency: "usd" }],
    ["deliverable amount dot", { rate_basis: "deliverable", rate_amount: "1500.50", rate_currency: "EUR" }],
    ["amount no currency", { rate_basis: "hourly", rate_amount: "10" }],
    ["amount bad currency", { rate_basis: "hourly", rate_amount: "10", rate_currency: "US" }],
    ["amount XXX", { rate_basis: "hourly", rate_amount: "10", rate_currency: "XXX" }],
    ["amount zero", { rate_basis: "hourly", rate_amount: "0", rate_currency: "USD" }],
    ["amount 3 decimals", { rate_basis: "hourly", rate_amount: "1.234", rate_currency: "USD" }],
    ["amount thousands", { rate_basis: "hourly", rate_amount: "1.234,56", rate_currency: "USD" }],
    ["discuss with hidden amount", { rate_basis: "discuss", rate_amount: "abc", rate_currency: "ZZZ" }],
    ["no format", { publication_format: "" }],
    ["invitees over", { invitees: long(3001) }],
    ["networks at limit", { networks: long(2000) }],
    ["networks over", { networks: long(2001) }],
    ["networks blank", { networks: "   " }],
    ["sources at limit", { data_sources: long(2000) }],
    ["sources over", { data_sources: long(2001) }],
    ["no restrictions", { institutional_restrictions: [] }],
    ["none + irb", { institutional_restrictions: ["none", "irb"] }],
    ["other w/o detail", { institutional_restrictions: ["other"] }],
    ["other with detail", { institutional_restrictions: ["other"], restriction_details: "comité" }],
    ["details optional otherwise", { institutional_restrictions: ["irb"], restriction_details: "plazos" }],
    ["details over", { institutional_restrictions: ["irb"], restriction_details: long(2001) }],
    ["everything", {
      vertical_choice_2: 1,
      vertical_choice_3: 10,
      other_verticals: [9, 2],
      availability: "other",
      availability_other: "12 horas por mes",
      unavailable_dates: "del 20 de diciembre de 2026 al 6 de enero de 2027",
      rate_basis: "hourly",
      rate_amount: "45,00",
      rate_currency: "brl",
      publication_format: "agile_report",
      invitees: "Ana — Salud — experta",
      networks: "Red de IA de la región, sin enlace",
      data_sources: "INE — https://ine.cl — Economía",
      institutional_restrictions: ["irb", "employer_permission", "other"],
      restriction_details: "Comité de ética, 30 días",
    }],
  ];

  test.each(cases)("%s", (_name, over) => {
    const state = validState(over);
    const clientOk = Object.keys(validateForm(state)).length === 0;
    const serverOk = validateSubmission(buildPayload(state, ID)).ok;
    expect(serverOk).toBe(clientOk);
  });

  test("the table covers both outcomes", () => {
    const outcomes = new Set(cases.map(([, o]) => Object.keys(validateForm(validState(o))).length === 0));
    expect(outcomes).toEqual(new Set([true, false]));
  });

  test("a valid payload round-trips through JSON and validates to itself", () => {
    const p = buildPayload(validState(cases[cases.length - 1][1]), ID);
    const v = ok(JSON.parse(JSON.stringify(p)));
    expect(v).toEqual(p);
  });
});

describe("amendment 2026-11-06", () => {
  test("intro has a third paragraph, verbatim, after the second", () => {
    expect(FORM_COPY.intro).toHaveLength(3);
    expect(FORM_COPY.intro[1]).toStartWith("La meta es llegar con unas 10 piezas publicadas");
    expect(FORM_COPY.intro[2]).toBe(
      "Este formulario es un punto de partida para empezar a conversar. Cuando completemos tu incorporación y comencemos el trabajo de tu vertical, te contactaremos para conocer más detalles.",
    );
  });

  test("networks: copy, limit, and placed between invitees and data_sources", () => {
    expect(FIELD_COPY.networks).toEqual({
      label: "Otras redes",
      help: "Opcional. Si crees que hay otras redes relevantes con las que deberíamos conversar, compártelas aquí.",
      required: "optional",
    });
    expect(LIMITS.networks).toBe(2000);
    expect(emptyFormState().networks).toBe("");
    for (const order of [UI_FIELD_ORDER as readonly string[], PAYLOAD_KEYS as readonly string[]]) {
      const i = order.indexOf("networks");
      expect(order[i - 1]).toBe("invitees");
      expect(order[i + 1]).toBe("data_sources");
    }
    expect(SCHEMA_VERSION).toBe("ia-research-intake-v3");
  });

  test("networks: trimmed, empty → null, over 2000 rejected client and server, no link required", () => {
    expect(buildPayload(validState(), ID).networks).toBeNull();
    expect(buildPayload(validState({ networks: "   " }), ID).networks).toBeNull();
    expect(buildPayload(validState({ networks: "  Red X  " }), ID).networks).toBe("Red X");
    expect(validateForm(validState({ networks: "a".repeat(2000) })).networks).toBeUndefined();
    expect(validateForm(validState({ networks: "a".repeat(2001) })).networks).toBe(FORM_COPY.errors.networksTooLong);
    expect(ok(wire({ networks: "Red de investigadores, sin enlace" })).networks).toBe("Red de investigadores, sin enlace");
    expect(ok(wire({ networks: null })).networks).toBeNull();
    const absent = wire();
    delete absent.networks;
    expect(ok(absent).networks).toBeNull();
    expect(errs(wire({ networks: "a".repeat(2001) })).networks).toBeDefined();
    expect(errs(wire({ networks: 7 })).networks).toBeDefined();
  });
});

describe("contact block (v3)", () => {
  test("Contacto is its own section, before Sobre ti; contact fields lead the field order", () => {
    expect(SCHEMA_VERSION).toBe("ia-research-intake-v3");
    expect(Object.keys(FORM_COPY.sections)[0]).toBe("contact");
    expect(FORM_COPY.sections.contact).toBe("Contacto");
    expect(UI_FIELD_ORDER.slice(0, 7)).toEqual(["email", "whatsapp", "country", "country_other", "institution", "role", "full_name"]);
    expect(PAYLOAD_KEYS.slice(0, 9)).toEqual([
      "schema_version", "submission_id", "email", "whatsapp", "country", "country_other", "institution", "role", "full_name",
    ]);
    for (const k of ["email", "whatsapp", "country", "institution", "role"] as const) {
      expect(FIELD_COPY[k].required).toBe("always");
    }
    expect(FIELD_COPY.country_other.required).toBe("conditional");
  });

  test("the country list mirrors the landing's INSTITUTO_COUNTRIES", () => {
    expect([...INTAKE_COUNTRIES]).toEqual([...INSTITUTO_COUNTRIES]);
  });

  test("normalization: email lowercased, whatsapp stripped, country upper-cased", () => {
    const p = buildPayload(validState({ email: " Ana.Perez@Example.ORG ", whatsapp: "+52 (55) 1234-5678", country: "mx" }), ID);
    expect(p.email).toBe("ana.perez@example.org");
    expect(p.whatsapp).toBe("+525512345678");
    expect(p.country).toBe("MX");
    expect(ok(wire({ email: "Ana@X.ORG", whatsapp: "+54.11.1234.5678", country: "ar" }))).toMatchObject({
      email: "ana@x.org",
      whatsapp: "+541112345678",
      country: "AR",
    });
    expect(normalizeWhatsapp("+1 (234) 567-890.1")).toBe("+12345678901");
  });

  test("control characters never survive in single-line contact fields", () => {
    const v = ok(wire({ institution: "Uni\r\nBcc: x@y.z", role: "Rol\tA" }));
    expect(v.institution).toBe("Uni Bcc: x@y.z");
    expect(v.role).toBe("Rol A");
  });

  const E = FORM_COPY.errors;
  const CASES: Array<[string, Record<string, unknown>, Record<string, string>]> = [
    ["missing email", { email: "" }, { email: E.emailRequired }],
    ["bad email", { email: "ana@" }, { email: E.emailInvalid }],
    ["long email", { email: `${"a".repeat(250)}@x.org` }, { email: E.emailTooLong }],
    ["whatsapp without +", { whatsapp: "5512345678" }, { whatsapp: E.whatsappInvalid }],
    ["whatsapp too short", { whatsapp: "+1234567" }, { whatsapp: E.whatsappInvalid }],
    ["whatsapp too long", { whatsapp: "+1234567890123456" }, { whatsapp: E.whatsappInvalid }],
    ["whatsapp letters", { whatsapp: "+52 55 abc 5678" }, { whatsapp: E.whatsappInvalid }],
    ["missing whatsapp", { whatsapp: "  " }, { whatsapp: E.whatsappRequired }],
    ["missing country", { country: "" }, { country: E.countryRequired }],
    ["unknown country", { country: "US" }, { country: E.invalidValue }],
    ["other without detail", { country: "other" }, { country_other: E.countryOtherRequired }],
    ["other too long", { country: "other", country_other: "x".repeat(81) }, { country_other: E.countryOtherTooLong }],
    ["detail without other", { country: "MX", country_other: "España" }, { country_other: E.invalidValue }],
    ["short institution", { institution: "U" }, { institution: E.institutionTooShort }],
    ["long institution", { institution: "x".repeat(161) }, { institution: E.institutionTooLong }],
    ["missing institution", { institution: "" }, { institution: E.institutionRequired }],
    ["short role", { role: "R" }, { role: E.roleTooShort }],
    ["long role", { role: "x".repeat(121) }, { role: E.roleTooLong }],
    ["missing role", { role: " " }, { role: E.roleRequired }],
    ["non-string email", { email: 42 }, { email: E.invalidValue }],
  ];

  test.each(CASES)("server: %s", (_label, patch, expected) => {
    expect(errs(wire(patch))).toEqual(expected);
  });

  test("required contact keys must be present on the wire", () => {
    for (const k of ["email", "whatsapp", "country", "institution", "role"]) {
      const body = wire();
      delete body[k];
      expect(errs(body)).toEqual({ [k]: E.requiredKey });
    }
    const noDetail = wire();
    delete noDetail.country_other;
    expect(ok(noDetail).country_other).toBeNull();
  });

  test("country other with detail is accepted and stored", () => {
    const v = ok(wire({ country: "other", country_other: "  España " }));
    expect(v.country).toBe("other");
    expect(v.country_other).toBe("España");
  });

  test("unknown keys are still rejected, including a v2 body and a stray honeypot", () => {
    expect(errs(wire({ website: "" }))).toEqual({ website: E.unknownKey });
    expect(errs(wire({ schema_version: "ia-research-intake-v2" }))).toEqual({ schema_version: E.invalidValue });
    const proto = JSON.parse(`{"__proto__":{"x":1},${JSON.stringify(wire()).slice(1)}`) as Record<string, unknown>;
    expect(Object.prototype.hasOwnProperty.call(errs(proto), "__proto__")).toBe(true);
  });

  test("intakeAnswers keeps only the answer keys, in order", () => {
    const v = ok(wire({ networks: "Red X" }));
    const a = intakeAnswers(v);
    expect(Object.keys(a)).toEqual([...ANSWER_KEYS]);
    expect(a.networks).toBe("Red X");
    expect("email" in a || "full_name" in a || "submission_id" in a).toBe(false);
    // every payload key is either envelope, contact/name or an answer
    const rest = PAYLOAD_KEYS.filter((k) => !(ANSWER_KEYS as readonly string[]).includes(k));
    expect(rest).toEqual(["schema_version", "submission_id", "email", "whatsapp", "country", "country_other", "institution", "role", "full_name"]);
  });
});

describe("free text is cleaned before length checks (U+0000, lone surrogates)", () => {
  const E = FORM_COPY.errors;
  const NUL = "\u0000";
  const HIGH = "\ud800";
  const LOW = "\udc00";

  test("cleanText drops C0 controls except tab and newline, and lone surrogates; keeps real pairs", () => {
    expect(cleanText(`a${NUL}b\u0001c\u001fd`)).toBe("abcd");
    expect(cleanText("a\tb\nc")).toBe("a\tb\nc");
    expect(cleanText("a\rb")).toBe("ab");
    expect(cleanText(`x${HIGH}y`)).toBe("xy");
    expect(cleanText(`x${LOW}y`)).toBe("xy");
    expect(cleanText(`${HIGH}`)).toBe("");
    expect(cleanText("x\ud83d\ude00y")).toBe("x\ud83d\ude00y");
    expect(cleanText(`${HIGH}${HIGH}${LOW}`)).toBe(`${HIGH}${LOW}`);
  });

  const TEXT_KEYS = [
    ["full_name", {}],
    ["unavailable_dates", {}],
    ["invitees", {}],
    ["networks", {}],
    ["data_sources", {}],
    ["availability_other", { availability: "other" }],
    ["rate_other", { rate_basis: "other", rate_amount: null, rate_currency: null }],
    ["restriction_details", { institutional_restrictions: ["other"] }],
    ["institution", {}],
    ["role", {}],
    ["country_other", { country: "other" }],
  ] as const;

  test.each(TEXT_KEYS)("%s: U+0000 and a lone U+D800 never reach the stored value", (key, over) => {
    const v = ok(wire({ ...over, [key]: `Ana${NUL} Ma${HIGH}ria` })) as unknown as Record<string, string>;
    expect(v[key]).not.toContain(NUL);
    expect(v[key]).not.toMatch(/[\ud800-\udfff]/);
    expect(v[key]).toContain("Ana");
    // the stored record is valid JSON text for jsonb (no lone surrogate survives a round trip)
    expect(JSON.parse(JSON.stringify(v))[key]).toBe(v[key]);
  });

  test("the length check runs on the cleaned text", () => {
    const padded = "a".repeat(LIMITS.full_name) + NUL.repeat(20) + HIGH.repeat(5);
    expect(ok(wire({ full_name: padded })).full_name).toBe("a".repeat(LIMITS.full_name));
    expect(ok(wire({ invitees: "a".repeat(LIMITS.invitees) + NUL.repeat(10) })).invitees).toHaveLength(LIMITS.invitees);
  });

  test("text that is only controls and lone surrogates counts as empty", () => {
    expect(errs(wire({ full_name: `${NUL}${HIGH}` })).full_name).toBe(E.fullNameRequired);
    expect(ok(wire({ invitees: `${NUL}${HIGH}` })).invitees).toBeNull();
    expect(validateForm(validState({ full_name: `${NUL}${HIGH}` })).full_name).toBe(E.fullNameRequired);
  });

  test("newlines and tabs survive in multi-line answers", () => {
    expect(ok(wire({ invitees: "Ana\tSalud\nLuis\tAgua" })).invitees).toBe("Ana\tSalud\nLuis\tAgua");
  });

  test("buildPayload cleans the same way, so client and server agree", () => {
    const p = buildPayload(validState({ full_name: `Ana${NUL}`, invitees: `x${HIGH}` }), ID);
    expect(p.full_name).toBe("Ana");
    expect(p.invitees).toBe("x");
    expect(validateSubmission(p).ok).toBe(true);
  });
});
