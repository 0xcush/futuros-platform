// Investigación de IA intake: shared, pure module (zero imports).
//
// One source of truth for the intake form in section VIII of the password-gated
// /investigacion landing and its API (POST /api/investigacion/join, see
// server/investigacion/handler.ts): the vertical catalog, option lists, Spanish copy,
// limits, the ISO 4217 list, client validation (validateForm), the wire payload
// builder (buildPayload) and strict server validation (validateSubmission).
// Client and server rules must agree: for every FormState s,
//   isEmpty(validateForm(s)) === validateSubmission(buildPayload(s, id)).ok
// (pinned by ia-research-intake.test.ts).
//
// Imported by api/ and server/ with a relative `.js` path and by src/ through
// the `@server/research-intake/ia-research-intake` alias. Keep it import-free.

export const SCHEMA_VERSION = "ia-research-intake-v3" as const;

// ---------------------------------------------------------------------------
// Catalog (fixed order, stable IDs; never sort)
// ---------------------------------------------------------------------------

export type VerticalId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

export interface Vertical {
  readonly id: VerticalId;
  readonly label: string;
}

export const VERTICALS: readonly Vertical[] = [
  { id: 1, label: "Descubrimiento científico" },
  { id: 2, label: "Economía y trabajo" },
  { id: 3, label: "Gobernanza" },
  { id: 4, label: "Bienes públicos digitales" },
  { id: 5, label: "Cómputo y recursos naturales" },
  { id: 6, label: "Salud" },
  { id: 7, label: "Educación" },
  { id: 8, label: "Integridad electoral" },
  { id: 9, label: "Seguridad y justicia" },
  { id: 10, label: "Finanzas" },
] as const;

export const VERTICAL_IDS: readonly number[] = VERTICALS.map((v) => v.id);

/** Display label used in every control: "1. Descubrimiento científico". */
export function verticalOptionLabel(v: Vertical): string {
  return `${v.id}. ${v.label}`;
}

export function isVerticalId(n: unknown): n is VerticalId {
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 10;
}

// ---------------------------------------------------------------------------
// Contact (v3): invitees have no Futuros account, so the form asks for a way
// to reach them. Same rules as the landing's former join validator.
// ---------------------------------------------------------------------------

/** ISO 3166-1 alpha-2 codes the form offers; "other" is the escape hatch.
 *  Mirrors INSTITUTO_COUNTRIES in src/lib/instituto-content.ts (pinned by test). */
export const INTAKE_COUNTRIES: readonly string[] = [
  "AR", "BO", "BR", "BZ", "CL", "CO", "CR", "CU", "DO", "EC", "GT", "GY", "HN",
  "HT", "JM", "MX", "NI", "PA", "PE", "PR", "PY", "SR", "SV", "TT", "UY", "VE",
];
const COUNTRY_SET: ReadonlySet<string> = new Set(INTAKE_COUNTRIES);

export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;
const WHATSAPP_RE = /^\+\d{8,15}$/;
const CONTROL_RE = /[\u0000-\u001f\u007f]+/g;

/** C0 controls except tab (U+0009) and newline (U+000A). */
const C0_EXCEPT_TAB_LF_RE = /[\u0000-\u0008\u000b-\u001f]/g;
/** A high surrogate not followed by a low one, or a low one not preceded by a high one. */
const LONE_SURROGATE_RE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/**
 * Free text as it may be stored: C0 control characters other than newline and
 * tab are removed, and so are lone surrogates. Postgres text rejects U+0000 and
 * jsonb rejects unpaired surrogates, so neither may reach the store. Runs before
 * every length check.
 */
export function cleanText(v: string): string {
  return v.replace(C0_EXCEPT_TAB_LF_RE, "").replace(LONE_SURROGATE_RE, "");
}

/** cleanText, then trimmed. */
function tidy(v: string): string {
  return cleanText(v).trim();
}

/** Single line: lone surrogates removed, control characters become spaces, whitespace runs collapse, trimmed. */
export function singleLine(v: string): string {
  return v.replace(LONE_SURROGATE_RE, "").replace(CONTROL_RE, " ").replace(/\s+/g, " ").trim();
}

/** "+52 (55) 1234-5678" → "+525512345678": spaces, dashes, dots and parens dropped. */
export function normalizeWhatsapp(v: string): string {
  return singleLine(v).replace(/[\s\-.()]/g, "");
}

/** "mx" → "MX", "Other" → "other"; anything else unchanged (validation decides). */
export function normalizeCountry(v: string): string {
  const c = singleLine(v);
  return c.toLowerCase() === "other" ? "other" : c.toUpperCase();
}

export function isIntakeCountry(v: string): boolean {
  return v === "other" || COUNTRY_SET.has(v);
}

// ---------------------------------------------------------------------------
// Option lists (spec order; enum values map 1:1 to labels)
// ---------------------------------------------------------------------------

export interface Option<V extends string> {
  readonly value: V;
  readonly label: string;
}

export type AvailabilityValue = "lt2_week" | "2to5_week" | "gt5to10_week" | "gt10_week" | "other";
export type RateBasisValue = "hourly" | "deliverable" | "discuss" | "other";
export type PublicationFormatValue = "academic_paper" | "agile_report" | "both" | "no_preference";
export type RestrictionValue =
  | "irb"
  | "employer_permission"
  | "publication_restrictions"
  | "conflict_of_interest"
  | "none"
  | "other";

export const AVAILABILITY: readonly Option<AvailabilityValue>[] = [
  { value: "lt2_week", label: "Menos de 2 horas por semana" },
  { value: "2to5_week", label: "De 2 a 5 horas por semana" },
  { value: "gt5to10_week", label: "Más de 5 y hasta 10 horas por semana" },
  { value: "gt10_week", label: "Más de 10 horas por semana" },
  { value: "other", label: "Otro" },
];

export const RATE_BASIS: readonly Option<RateBasisValue>[] = [
  { value: "hourly", label: "Tarifa por hora" },
  { value: "deliverable", label: "Tarifa por pieza / entregable" },
  { value: "discuss", label: "Prefiero conversarlo" },
  { value: "other", label: "Otro" },
];

export const PUBLICATION_FORMAT: readonly Option<PublicationFormatValue>[] = [
  { value: "academic_paper", label: "Paper académico" },
  { value: "agile_report", label: "Informe ágil" },
  { value: "both", label: "Ambos" },
  { value: "no_preference", label: "Sin preferencia" },
];

export const RESTRICTIONS: readonly Option<RestrictionValue>[] = [
  {
    value: "irb",
    label: "Necesito aprobación o exención de un IRB / comité de ética para hacer entrevistas",
  },
  { value: "employer_permission", label: "Necesito autorización de mi empleador o universidad" },
  { value: "publication_restrictions", label: "Restricciones para publicar o firmar como investigador" },
  {
    value: "conflict_of_interest",
    label: "Posibles conflictos de interés (financiamiento, empleador, clientes)",
  },
  { value: "none", label: "Ninguna" },
  { value: "other", label: "Otro" },
];

/** Rate bases for which amount + currency apply. */
export function isAmountBasis(basis: string): basis is "hourly" | "deliverable" {
  return basis === "hourly" || basis === "deliverable";
}

// ---------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------

/**
 * Server cap on the POST /api/investigacion/join body, in UTF-8 bytes (16 KB).
 * The text LIMITS add up to ~12.7k characters, but accented and non-Latin text
 * takes 2-4 bytes per character, so the client measures the encoded body
 * against this before it sends.
 */
export const INTAKE_BODY_MAX_BYTES = 16 * 1024;

export const LIMITS = {
  email: 254,
  country_other: 80,
  institution: 160,
  role: 120,
  full_name: 150,
  availability_other: 300,
  rate_other: 300,
  unavailable_dates: 2000,
  invitees: 3000,
  networks: 2000,
  data_sources: 2000,
  restriction_details: 2000,
  other_verticals: 7,
} as const;

/** Minimum lengths (after single-line normalization). */
export const MIN_LENGTH = {
  institution: 2,
  role: 2,
} as const;

// ---------------------------------------------------------------------------
// ISO 4217 (list A.1, active alphabetic codes; excludes withdrawn codes and the
// test / no-currency codes XTS, XXX). Static on purpose: Intl.supportedValuesOf
// differs across bun, node and browsers.
// ---------------------------------------------------------------------------

export const ISO_4217: ReadonlySet<string> = new Set(
  (
    "AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BHD BIF BMD BND BOB BOV BRL BSD " +
    "BTN BWP BYN BZD CAD CDF CHE CHF CHW CLF CLP CNY COP COU CRC CUP CVE CZK DJF DKK " +
    "DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF " +
    "IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP " +
    "LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MXV MYR MZN NAD " +
    "NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD " +
    "SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD " +
    "TWD TZS UAH UGX USD USN UYI UYU UYW UZS VED VES VND VUV WST XAD XAF XAG XAU XBA " +
    "XBB XBC XBD XCD XCG XDR XOF XPD XPF XPT XSU XUA YER ZAR ZMW ZWG"
  ).split(" "),
);

/** Trim + uppercase, then check against ISO_4217. Returns the code or null. */
export function normalizeCurrency(raw: string): string | null {
  const code = raw.trim().toUpperCase();
  return ISO_4217.has(code) ? code : null;
}

// ---------------------------------------------------------------------------
// Amount normalization
// ---------------------------------------------------------------------------

/**
 * "12" → "12", "12,5" → "12.5", "12.50" → "12.50", " 1500 " → "1500",
 * "012" → "12". Comma or dot as decimal separator, at most one separator,
 * at most 2 decimals, value > 0. Empty / whitespace → null. Anything else
 * (thousands separators, signs, letters, 0) → "invalid".
 */
export function normalizeAmount(raw: string): string | null | "invalid" {
  const s = raw.trim();
  if (s === "") return null;
  const m = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(s);
  if (!m) return "invalid";
  const intPart = m[1].replace(/^0+(?=\d)/, "");
  const out = m[2] !== undefined ? `${intPart}.${m[2]}` : intPart;
  if (!(Number(out) > 0)) return "invalid";
  return out;
}

// ---------------------------------------------------------------------------
// Copy (Spanish; authoritative text from the product spec)
// ---------------------------------------------------------------------------

export type RequiredKind = "always" | "optional" | "conditional";

export interface FieldCopy {
  readonly label: string;
  readonly help: string;
  readonly required: RequiredKind;
}

function es(n: number): string {
  // Spanish thousands separator as written in the spec ("2.000"); manual so it
  // does not depend on the runtime's Intl data.
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function tooLong(n: number): string {
  return `Usa como máximo ${es(n)} caracteres.`;
}

export const FORM_COPY = {
  title: "Investigación de IA",
  intro: [
    "Gracias por sumarte. En Futuros estamos preparando una serie de investigación sobre IA soberana en América Latina, organizada en 10 verticales. El trabajo combina memos de alcance, entrevistas con expertos, mesas redondas cerradas y publicaciones con evidencia y recomendaciones para gobiernos e industria.",
    "La meta es llegar con unas 10 piezas publicadas al Diálogo Global de la ONU sobre Gobernanza de la IA, el 3 y 4 de mayo de 2027. Cada persona contribuye según su disponibilidad. Cuéntanos qué temas te interesan, cuánto tiempo puedes dedicar y tus condiciones para empezar.",
    "Este formulario es un punto de partida para empezar a conversar. Cuando completemos tu incorporación y comencemos el trabajo de tu vertical, te contactaremos para conocer más detalles.",
  ],
  submit: "Enviar respuestas",
  sending: "Enviando…",
  confirmation:
    "¡Gracias! Recibimos tus respuestas. Con esta información armamos el plan de trabajo y coordinamos los próximos pasos por vertical.",
  draftLabel: "Borrador",
  draft: "Formulario en preparación. El envío aún no está disponible",
  saveFailed: "No pudimos guardar tus respuestas. Intenta de nuevo.",
  tooLarge: "Tus respuestas son demasiado largas. Acorta los textos más extensos e intenta de nuevo.",
  rankingHelp: "Elige hasta tres verticales en orden de preferencia. No repitas una vertical.",
  placeholder: "Selecciona una vertical",
  optionalEmpty: "Sin seleccionar",
  requiredMarker: "(obligatorio)",
  optionalMarker: "(opcional)",
  errorPrefix: "Error:",
  errorSummaryHeading: "Revisa estos campos antes de enviar:",
  countryPlaceholder: "Selecciona un país",
  countryOtherOption: "Otro",
  sections: {
    contact: "Contacto",
    about: "Sobre ti",
    verticals: "Verticales",
    availability: "Disponibilidad y condiciones",
    network: "Red y fuentes",
  },
  errors: {
    emailRequired: "Escribe tu correo electrónico.",
    emailTooLong: tooLong(LIMITS.email),
    emailInvalid: "Escribe un correo electrónico válido, por ejemplo nombre@dominio.org.",
    whatsappRequired: "Escribe tu número de WhatsApp.",
    whatsappInvalid: "Escribe el número con + y el código de país, de 8 a 15 dígitos (por ejemplo, +52 55 1234 5678).",
    countryRequired: "Elige tu país.",
    countryOtherRequired: "Escribe el nombre de tu país.",
    countryOtherTooLong: tooLong(LIMITS.country_other),
    institutionRequired: "Escribe tu institución u organización.",
    institutionTooShort: "Usa al menos 2 caracteres.",
    institutionTooLong: tooLong(LIMITS.institution),
    roleRequired: "Escribe tu cargo o rol.",
    roleTooShort: "Usa al menos 2 caracteres.",
    roleTooLong: tooLong(LIMITS.role),
    fullNameRequired: "Escribe tu nombre completo.",
    fullNameTooLong: tooLong(LIMITS.full_name),
    choice1Required: "Elige tu 1ª opción.",
    duplicateVertical: "Elige una vertical distinta.",
    secondFirst: "Selecciona primero tu 2ª opción.",
    otherOverlapsRanking: "Desmarca las verticales que ya elegiste en tu ranking.",
    otherTooMany: `Marca como máximo ${LIMITS.other_verticals} verticales.`,
    availabilityRequired: "Elige tu disponibilidad.",
    availabilityOtherRequired: "Describe tu disponibilidad.",
    availabilityOtherTooLong: tooLong(LIMITS.availability_other),
    unavailableDatesTooLong: tooLong(LIMITS.unavailable_dates),
    rateBasisRequired: "Elige cómo prefieres cotizar.",
    rateOtherRequired: "Describe cómo prefieres cotizar.",
    rateOtherTooLong: tooLong(LIMITS.rate_other),
    rateAmountInvalid: "Escribe un monto mayor que 0, con hasta 2 decimales (por ejemplo, 25 o 25,50).",
    rateCurrencyRequired: "Escribe la moneda del monto, por ejemplo USD.",
    rateCurrencyInvalid: "Escribe un código de moneda válido de tres letras, por ejemplo USD, EUR o BRL.",
    publicationFormatRequired: "Elige un formato de publicación.",
    inviteesTooLong: tooLong(LIMITS.invitees),
    networksTooLong: tooLong(LIMITS.networks),
    dataSourcesTooLong: tooLong(LIMITS.data_sources),
    restrictionsRequired: "Marca al menos una opción.",
    noneExclusive: "Ninguna no puede combinarse con otras opciones.",
    restrictionDetailsRequired: "Indica el detalle de tus restricciones.",
    restrictionDetailsTooLong: tooLong(LIMITS.restriction_details),
    // Server-only (never produced for a FormState built by the UI).
    invalidValue: "Valor no válido.",
    unknownKey: "Campo no previsto.",
    requiredKey: "Falta este campo.",
    invalidBody: "Solicitud no válida.",
  },
} as const;

// ---------------------------------------------------------------------------
// UI state
// ---------------------------------------------------------------------------

export interface FormState {
  email: string;
  whatsapp: string;
  /** "" until chosen, a code from INTAKE_COUNTRIES, or "other". */
  country: string;
  country_other: string;
  institution: string;
  role: string;
  full_name: string;
  vertical_choice_1: number | null;
  vertical_choice_2: number | null;
  vertical_choice_3: number | null;
  other_verticals: number[];
  availability: AvailabilityValue | "";
  availability_other: string;
  unavailable_dates: string;
  rate_basis: RateBasisValue | "";
  rate_other: string;
  /** Raw text as typed; normalized by buildPayload / the server. */
  rate_amount: string;
  rate_currency: string;
  publication_format: PublicationFormatValue | "";
  invitees: string;
  networks: string;
  data_sources: string;
  institutional_restrictions: RestrictionValue[];
  restriction_details: string;
}

export type UiFieldKey = keyof FormState;

/** UI field keys in display order (sections: Contacto / Sobre ti / Verticales / Disponibilidad y condiciones / Red y fuentes). */
export const UI_FIELD_ORDER: readonly UiFieldKey[] = [
  "email",
  "whatsapp",
  "country",
  "country_other",
  "institution",
  "role",
  "full_name",
  "vertical_choice_1",
  "vertical_choice_2",
  "vertical_choice_3",
  "other_verticals",
  "availability",
  "availability_other",
  "unavailable_dates",
  "rate_basis",
  "rate_other",
  "rate_amount",
  "rate_currency",
  "publication_format",
  "invitees",
  "networks",
  "data_sources",
  "institutional_restrictions",
  "restriction_details",
];

export const FIELD_COPY: Readonly<Record<UiFieldKey, FieldCopy>> = {
  email: {
    label: "Correo electrónico",
    help: "Te escribiremos aquí para coordinar los próximos pasos.",
    required: "always",
  },
  whatsapp: {
    label: "WhatsApp",
    help: "Con + y el código de país, por ejemplo +52 55 1234 5678.",
    required: "always",
  },
  country: {
    label: "País",
    help: "El país donde trabajas. Si no está en la lista, elige Otro.",
    required: "always",
  },
  country_other: {
    label: "Otro país",
    help: "Escribe el nombre de tu país.",
    required: "conditional",
  },
  institution: {
    label: "Institución u organización",
    help: "Donde trabajas o investigas actualmente.",
    required: "always",
  },
  role: {
    label: "Cargo o rol",
    help: "Por ejemplo: investigadora asociada, directora de política pública.",
    required: "always",
  },
  full_name: {
    label: "Nombre completo",
    help: "Escribe el nombre que usas habitualmente.",
    required: "always",
  },
  vertical_choice_1: {
    label: "1ª opción",
    help: "Elige tu vertical de interés. Las opciones deben ser distintas.",
    required: "always",
  },
  vertical_choice_2: {
    label: "2ª opción",
    help: "Opcional. Elige una vertical distinta de las anteriores.",
    required: "optional",
  },
  vertical_choice_3: {
    label: "3ª opción",
    help: "Opcional. Elige una vertical distinta de las anteriores.",
    required: "optional",
  },
  other_verticals: {
    label: "Otras verticales que también te interesan",
    help: "Opcional. Marca otros temas en los que te gustaría contribuir, sin orden de preferencia.",
    required: "optional",
  },
  availability: {
    label: "Disponibilidad (diciembre 2026 a marzo 2027)",
    help: "Indica cuánto tiempo podrías dedicar. Si prefieres expresarlo por mes, elige Otro.",
    required: "always",
  },
  availability_other: {
    label: "Detalle de disponibilidad",
    help: "Por ejemplo: 12 horas por mes.",
    required: "conditional",
  },
  unavailable_dates: {
    label: "Fechas no disponibles (diciembre 2026 a marzo 2027)",
    help: "Por ejemplo: del 20 de diciembre de 2026 al 6 de enero de 2027, o la semana del 15 de febrero de 2027. Si no tienes restricciones, puedes dejarlo vacío.",
    required: "optional",
  },
  rate_basis: {
    label: "Tarifa esperada",
    help: "Indica cómo prefieres cotizar tu participación.",
    required: "always",
  },
  rate_other: {
    label: "Detalle de tarifa",
    help: "Explica cómo prefieres cotizar.",
    required: "conditional",
  },
  rate_amount: {
    label: "Monto esperado",
    help: "Opcional. Si elegiste tarifa por hora, indica el monto por hora; si elegiste por pieza, el monto por entregable. Puedes dejarlo vacío para conversarlo.",
    required: "optional",
  },
  rate_currency: {
    label: "Moneda",
    help: "Si indicaste un monto, escribe la moneda con su código de tres letras, por ejemplo USD, EUR o BRL.",
    required: "conditional",
  },
  publication_format: {
    label: "Formato preferido de publicación",
    help: "Paper académico: una pieza de investigación desarrollada, con metodología explícita, análisis de evidencia y referencias completas. Informe ágil: una pieza más breve, enfocada en una decisión o problema concreto, con hallazgos, fuentes y recomendaciones prácticas; por ejemplo, un policy brief sobre reglas para centros de datos o una nota de recomendaciones sobre uso de IA en servicios públicos. Ambos usan evidencia citada; el informe ágil prioriza una lectura rápida y útil para decidir. Estos ejemplos son orientativos, no entregables acordados. El formato final se definirá con el equipo.",
    required: "always",
  },
  invitees: {
    label: "Personas a invitar (3 a 5)",
    help: "Una por línea: nombre, vertical y por qué la invitarías. Pueden ser investigadores, entrevistados o invitados a la mesa redonda. No hace falta contactarlas; Futuros coordina las invitaciones.",
    required: "optional",
  },
  networks: {
    label: "Otras redes",
    help: "Opcional. Si crees que hay otras redes relevantes con las que deberíamos conversar, compártelas aquí.",
    required: "optional",
  },
  data_sources: {
    label: "1–2 fuentes de datos",
    help: "Incluye el nombre de la fuente, su enlace y para qué vertical sería útil.",
    required: "optional",
  },
  institutional_restrictions: {
    label: "Restricciones institucionales",
    help: "Marca lo que aplique. Elige Ninguna solo si no tienes restricciones.",
    required: "always",
  },
  restriction_details: {
    label: "Detalle de las restricciones",
    help: "Si aplica, indica el comité, los plazos u otras condiciones.",
    required: "conditional",
  },
};

export function emptyFormState(): FormState {
  return {
    email: "",
    whatsapp: "",
    country: "",
    country_other: "",
    institution: "",
    role: "",
    full_name: "",
    vertical_choice_1: null,
    vertical_choice_2: null,
    vertical_choice_3: null,
    other_verticals: [],
    availability: "",
    availability_other: "",
    unavailable_dates: "",
    rate_basis: "",
    rate_other: "",
    rate_amount: "",
    rate_currency: "",
    publication_format: "",
    invitees: "",
    networks: "",
    data_sources: "",
    institutional_restrictions: [],
    restriction_details: "",
  };
}

/** Which conditional fields are visible for this state. Hidden fields keep their values but are not transmitted. */
export function visibleConditionals(state: FormState): {
  country_other: boolean;
  availability_other: boolean;
  rate_other: boolean;
  rate_amount: boolean;
  rate_currency: boolean;
} {
  const amount = isAmountBasis(state.rate_basis);
  return {
    country_other: state.country === "other",
    availability_other: state.availability === "other",
    rate_other: state.rate_basis === "other",
    rate_amount: amount,
    rate_currency: amount,
  };
}

// ---------------------------------------------------------------------------
// Wire payload / stored record
// ---------------------------------------------------------------------------

/** Wire payload (POST body) = stored record minus submitted_at. */
export interface Payload {
  schema_version: typeof SCHEMA_VERSION;
  submission_id: string;
  email: string;
  whatsapp: string;
  country: string;
  country_other: string | null;
  institution: string;
  role: string;
  full_name: string;
  vertical_choices: number[];
  other_verticals: number[];
  availability: AvailabilityValue;
  availability_other: string | null;
  unavailable_dates: string | null;
  rate_basis: RateBasisValue;
  rate_other: string | null;
  rate_amount: string | null;
  rate_currency: string | null;
  publication_format: PublicationFormatValue;
  invitees: string | null;
  networks: string | null;
  data_sources: string | null;
  institutional_restrictions: RestrictionValue[];
  restriction_details: string | null;
}

/** Stored record: the validated payload plus the server-generated UTC timestamp. */
export type IaResearchIntakeRecord = Payload & { submitted_at: string };

export type PayloadKey = keyof Payload;

export const PAYLOAD_KEYS: readonly PayloadKey[] = [
  "schema_version",
  "submission_id",
  "email",
  "whatsapp",
  "country",
  "country_other",
  "institution",
  "role",
  "full_name",
  "vertical_choices",
  "other_verticals",
  "availability",
  "availability_other",
  "unavailable_dates",
  "rate_basis",
  "rate_other",
  "rate_amount",
  "rate_currency",
  "publication_format",
  "invitees",
  "networks",
  "data_sources",
  "institutional_restrictions",
  "restriction_details",
];

/** Keys that must be present on the wire; the others default to null ([] for other_verticals). */
export const REQUIRED_PAYLOAD_KEYS: readonly PayloadKey[] = [
  "schema_version",
  "submission_id",
  "email",
  "whatsapp",
  "country",
  "institution",
  "role",
  "full_name",
  "vertical_choices",
  "availability",
  "rate_basis",
  "publication_format",
  "institutional_restrictions",
];

function textOrNull(s: string): string | null {
  const t = tidy(s);
  return t === "" ? null : t;
}

/**
 * Build the POST body from UI state. vertical_choices comes from slots 1/2/3
 * with trailing empties dropped (an interior gap stays as null so the server
 * rejects it, as the UI does); other_verticals ascending; conditional fields
 * that no longer apply are null; text trimmed, empty optional text → null.
 * For a state that passes validateForm the result is a valid Payload; for any
 * other state it is whatever validateSubmission will reject.
 */
export function buildPayload(state: FormState, submission_id: string): Payload {
  const slots: (number | null)[] = [
    state.vertical_choice_1,
    state.vertical_choice_2,
    state.vertical_choice_3,
  ];
  while (slots.length > 0 && slots[slots.length - 1] === null) slots.pop();

  const amountApplies = isAmountBasis(state.rate_basis);
  let rate_amount: string | null = null;
  let rate_currency: string | null = null;
  if (amountApplies) {
    const n = normalizeAmount(state.rate_amount);
    rate_amount = n === "invalid" ? state.rate_amount.trim() : n;
    if (rate_amount !== null) {
      const c = state.rate_currency.trim().toUpperCase();
      rate_currency = c === "" ? null : c;
    }
  }

  const country = normalizeCountry(state.country);
  return {
    schema_version: SCHEMA_VERSION,
    submission_id,
    email: singleLine(state.email).toLowerCase(),
    whatsapp: normalizeWhatsapp(state.whatsapp),
    country,
    country_other: country === "other" ? textOrNull(singleLine(state.country_other)) : null,
    institution: singleLine(state.institution),
    role: singleLine(state.role),
    full_name: tidy(state.full_name),
    vertical_choices: slots as number[],
    other_verticals: [...state.other_verticals].sort((a, b) => a - b),
    availability: state.availability as AvailabilityValue,
    availability_other: state.availability === "other" ? textOrNull(state.availability_other) : null,
    unavailable_dates: textOrNull(state.unavailable_dates),
    rate_basis: state.rate_basis as RateBasisValue,
    rate_other: state.rate_basis === "other" ? textOrNull(state.rate_other) : null,
    rate_amount,
    rate_currency,
    publication_format: state.publication_format as PublicationFormatValue,
    invitees: textOrNull(state.invitees),
    networks: textOrNull(state.networks),
    data_sources: textOrNull(state.data_sources),
    institutional_restrictions: [...state.institutional_restrictions],
    restriction_details: textOrNull(state.restriction_details),
  };
}

// ---------------------------------------------------------------------------
// Ranking helpers (UI)
// ---------------------------------------------------------------------------

export type RankingSlot = 1 | 2 | 3;
export type RankingChoices = readonly [number | null, number | null, number | null];
export type RankingErrors = Partial<
  Record<"vertical_choice_1" | "vertical_choice_2" | "vertical_choice_3", string>
>;

/**
 * Duplicate → "Elige una vertical distinta" on the later slot(s);
 * 3ª without 2ª → "Selecciona primero tu 2ª opción" on slot 2.
 * (The "1ª is required" message comes from validateForm, not from here.)
 */
export function rankingErrors(c1: number | null, c2: number | null, c3: number | null): RankingErrors {
  const out: RankingErrors = {};
  if (c2 !== null && c1 !== null && c2 === c1) out.vertical_choice_2 = FORM_COPY.errors.duplicateVertical;
  if (c3 !== null && ((c1 !== null && c3 === c1) || (c2 !== null && c3 === c2))) {
    out.vertical_choice_3 = FORM_COPY.errors.duplicateVertical;
  }
  if (c3 !== null && c2 === null) out.vertical_choice_2 = FORM_COPY.errors.secondFirst;
  return out;
}

/** IDs chosen in the OTHER ranking slots: disable (do not remove/reorder) these options in `slot`. */
export function disabledForSlot(slot: RankingSlot, choices: RankingChoices): Set<number> {
  const out = new Set<number>();
  choices.forEach((c, i) => {
    if (i + 1 !== slot && c !== null) out.add(c);
  });
  return out;
}

/** IDs in the ranking: disable these other_verticals checkboxes (unless already checked; then show the error). */
export function disabledForOthers(choices: RankingChoices): Set<number> {
  const out = new Set<number>();
  for (const c of choices) if (c !== null) out.add(c);
  return out;
}

// ---------------------------------------------------------------------------
// Contact validation (shared by validateForm and validateSubmission)
// ---------------------------------------------------------------------------

type ContactKey = "email" | "whatsapp" | "country" | "country_other" | "institution" | "role";

interface ContactValue {
  email: string;
  whatsapp: string;
  country: string;
  country_other: string | null;
  institution: string;
  role: string;
}

function boundedLine(
  raw: string,
  min: number,
  max: number,
  msg: { required: string; short: string; long: string },
): { value: string; error?: string } {
  const value = singleLine(raw);
  if (value === "") return { value, error: msg.required };
  if (value.length > max) return { value, error: msg.long };
  if (value.length < min) return { value, error: msg.short };
  return { value };
}

/**
 * Contact rules (same as the landing's former join validator):
 * email ≤254 + EMAIL_RE, lowercased; whatsapp "+" then 8..15 digits once spaces,
 * dashes, dots and parens are stripped; country from INTAKE_COUNTRIES or
 * "other" (then country_other ≤80 is required); institution 2..160; role 2..120.
 * `country_other` is only read when country is "other".
 */
function contactErrors(raw: Record<ContactKey, string>): {
  value: ContactValue;
  errors: Partial<Record<ContactKey, string>>;
} {
  const E = FORM_COPY.errors;
  const errors: Partial<Record<ContactKey, string>> = {};

  const email = singleLine(raw.email).toLowerCase();
  if (email === "") errors.email = E.emailRequired;
  else if (email.length > LIMITS.email) errors.email = E.emailTooLong;
  else if (!EMAIL_RE.test(email)) errors.email = E.emailInvalid;

  const whatsapp = normalizeWhatsapp(raw.whatsapp);
  if (singleLine(raw.whatsapp) === "") errors.whatsapp = E.whatsappRequired;
  else if (!WHATSAPP_RE.test(whatsapp)) errors.whatsapp = E.whatsappInvalid;

  const country = normalizeCountry(raw.country);
  let country_other: string | null = null;
  if (country === "") errors.country = E.countryRequired;
  else if (!isIntakeCountry(country)) errors.country = E.invalidValue;
  if (country === "other") {
    const other = singleLine(raw.country_other);
    if (other === "") errors.country_other = E.countryOtherRequired;
    else if (other.length > LIMITS.country_other) errors.country_other = E.countryOtherTooLong;
    else country_other = other;
  }

  const institution = boundedLine(raw.institution, MIN_LENGTH.institution, LIMITS.institution, {
    required: E.institutionRequired,
    short: E.institutionTooShort,
    long: E.institutionTooLong,
  });
  if (institution.error) errors.institution = institution.error;
  const role = boundedLine(raw.role, MIN_LENGTH.role, LIMITS.role, {
    required: E.roleRequired,
    short: E.roleTooShort,
    long: E.roleTooLong,
  });
  if (role.error) errors.role = role.error;

  return {
    value: { email, whatsapp, country, country_other, institution: institution.value, role: role.value },
    errors,
  };
}

// ---------------------------------------------------------------------------
// Client validation
// ---------------------------------------------------------------------------

/** Client-side validation. Empty object = valid. Same rules as validateSubmission. */
export function validateForm(state: FormState): Partial<Record<UiFieldKey, string>> {
  const e: Partial<Record<UiFieldKey, string>> = {};
  const E = FORM_COPY.errors;

  const contact = contactErrors({
    email: state.email,
    whatsapp: state.whatsapp,
    country: state.country,
    country_other: state.country_other,
    institution: state.institution,
    role: state.role,
  });
  Object.assign(e, contact.errors);

  const name = tidy(state.full_name);
  if (name === "") e.full_name = E.fullNameRequired;
  else if (name.length > LIMITS.full_name) e.full_name = E.fullNameTooLong;

  const c1 = state.vertical_choice_1;
  const c2 = state.vertical_choice_2;
  const c3 = state.vertical_choice_3;
  const rank = rankingErrors(c1, c2, c3);
  if (c1 === null) e.vertical_choice_1 = E.choice1Required;
  else if (!isVerticalId(c1)) e.vertical_choice_1 = E.invalidValue;
  if (rank.vertical_choice_2) e.vertical_choice_2 = rank.vertical_choice_2;
  else if (c2 !== null && !isVerticalId(c2)) e.vertical_choice_2 = E.invalidValue;
  if (rank.vertical_choice_3) e.vertical_choice_3 = rank.vertical_choice_3;
  else if (c3 !== null && !isVerticalId(c3)) e.vertical_choice_3 = E.invalidValue;

  const ranked = disabledForOthers([c1, c2, c3]);
  const others = state.other_verticals;
  if (others.some((id) => ranked.has(id))) e.other_verticals = E.otherOverlapsRanking;
  else if (others.length > LIMITS.other_verticals) e.other_verticals = E.otherTooMany;
  else if (others.some((id) => !isVerticalId(id)) || new Set(others).size !== others.length) {
    e.other_verticals = E.invalidValue;
  }

  if (state.availability === "") e.availability = E.availabilityRequired;
  else if (state.availability === "other") {
    const t = tidy(state.availability_other);
    if (t === "") e.availability_other = E.availabilityOtherRequired;
    else if (t.length > LIMITS.availability_other) e.availability_other = E.availabilityOtherTooLong;
  }

  if (tidy(state.unavailable_dates).length > LIMITS.unavailable_dates) {
    e.unavailable_dates = E.unavailableDatesTooLong;
  }

  if (state.rate_basis === "") e.rate_basis = E.rateBasisRequired;
  else if (state.rate_basis === "other") {
    const t = tidy(state.rate_other);
    if (t === "") e.rate_other = E.rateOtherRequired;
    else if (t.length > LIMITS.rate_other) e.rate_other = E.rateOtherTooLong;
  } else if (isAmountBasis(state.rate_basis)) {
    const amount = normalizeAmount(state.rate_amount);
    if (amount === "invalid") e.rate_amount = E.rateAmountInvalid;
    else if (amount !== null) {
      if (state.rate_currency.trim() === "") e.rate_currency = E.rateCurrencyRequired;
      else if (normalizeCurrency(state.rate_currency) === null) e.rate_currency = E.rateCurrencyInvalid;
    }
  }

  if (state.publication_format === "") e.publication_format = E.publicationFormatRequired;

  if (tidy(state.invitees).length > LIMITS.invitees) e.invitees = E.inviteesTooLong;
  if (tidy(state.networks).length > LIMITS.networks) e.networks = E.networksTooLong;
  if (tidy(state.data_sources).length > LIMITS.data_sources) e.data_sources = E.dataSourcesTooLong;

  const r = state.institutional_restrictions;
  if (r.length === 0) e.institutional_restrictions = E.restrictionsRequired;
  else if (r.includes("none") && r.length > 1) e.institutional_restrictions = E.noneExclusive;
  else if (new Set(r).size !== r.length) e.institutional_restrictions = E.invalidValue;

  const details = tidy(state.restriction_details);
  if (details.length > LIMITS.restriction_details) e.restriction_details = E.restrictionDetailsTooLong;
  else if (r.includes("other") && details === "") e.restriction_details = E.restrictionDetailsRequired;

  return e;
}

// ---------------------------------------------------------------------------
// Server validation (strict; never throws)
// ---------------------------------------------------------------------------

export type SubmissionResult =
  | { ok: true; value: Payload }
  | { ok: false; errors: Record<string, string> };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(s: unknown): s is string {
  return typeof s === "string" && UUID_RE.test(s);
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function enumValue<V extends string>(opts: readonly Option<V>[], v: unknown): V | null {
  return typeof v === "string" && opts.some((o) => o.value === v) ? (v as V) : null;
}

/**
 * Strict server-side validation of a POST body. Rejects unknown keys, missing
 * required keys, a wrong schema_version, non-UUID submission_id, gaps/duplicates
 * in vertical_choices, ranking/other overlap, enum mismatches, conditional fields
 * present when they do not apply, and text over the limits (never truncates).
 * Absent optional keys normalize to null ([] for other_verticals). Never throws.
 */
export function validateSubmission(body: unknown): SubmissionResult {
  const E = FORM_COPY.errors;
  const errors: Record<string, string> = {};
  try {
    if (!isPlainObject(body)) return { ok: false, errors: { body: E.invalidBody } };

    const allowed = new Set<string>(PAYLOAD_KEYS);
    // defineProperty, not errors[k] = ...: a JSON-parsed "__proto__" own key would
    // otherwise hit the prototype setter, leave no own key and slip past this gate.
    for (const k of Object.keys(body)) {
      if (!allowed.has(k)) {
        Object.defineProperty(errors, k, { value: E.unknownKey, enumerable: true, writable: true, configurable: true });
      }
    }
    for (const k of REQUIRED_PAYLOAD_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(body, k) || body[k] === undefined) errors[k] = E.requiredKey;
    }
    if (Object.keys(errors).length > 0) return { ok: false, errors };

    const optText = (key: PayloadKey, limit: number): string | null | undefined => {
      const v = body[key];
      if (v === undefined || v === null) return null;
      if (typeof v !== "string") {
        errors[key] = E.invalidValue;
        return undefined;
      }
      const t = tidy(v);
      if (t.length > limit) {
        errors[key] = tooLong(limit);
        return undefined;
      }
      return t === "" ? null : t;
    };

    if (body.schema_version !== SCHEMA_VERSION) errors.schema_version = E.invalidValue;
    const submission_id = isUuid(body.submission_id) ? body.submission_id.toLowerCase() : null;
    if (submission_id === null) errors.submission_id = E.invalidValue;

    // contact
    const str = (k: ContactKey): string | undefined => {
      const v = body[k];
      if (v === undefined || v === null) return "";
      return typeof v === "string" ? v : undefined;
    };
    const rawContact = {} as Record<ContactKey, string>;
    for (const k of ["email", "whatsapp", "country", "country_other", "institution", "role"] as const) {
      const v = str(k);
      if (v === undefined) errors[k] = E.invalidValue;
      rawContact[k] = v ?? "";
    }
    const contact = contactErrors(rawContact);
    for (const [k, msg] of Object.entries(contact.errors)) errors[k] ??= msg;
    if (contact.value.country !== "other" && singleLine(rawContact.country_other) !== "") {
      errors.country_other ??= E.invalidValue;
    }

    // full_name
    let full_name = "";
    if (typeof body.full_name !== "string") errors.full_name = E.fullNameRequired;
    else {
      full_name = tidy(body.full_name);
      if (full_name === "") errors.full_name = E.fullNameRequired;
      else if (full_name.length > LIMITS.full_name) errors.full_name = E.fullNameTooLong;
    }

    // vertical_choices
    const vc = body.vertical_choices;
    let vertical_choices: number[] = [];
    if (!Array.isArray(vc) || vc.length < 1 || vc.length > 3) errors.vertical_choices = E.invalidValue;
    else if (!vc.every(isVerticalId)) errors.vertical_choices = E.invalidValue;
    else if (new Set(vc).size !== vc.length) errors.vertical_choices = E.duplicateVertical;
    else vertical_choices = [...(vc as number[])];

    // other_verticals
    const ov = body.other_verticals;
    let other_verticals: number[] = [];
    if (ov === undefined || ov === null) other_verticals = [];
    else if (!Array.isArray(ov) || !ov.every(isVerticalId) || new Set(ov).size !== ov.length) {
      errors.other_verticals = E.invalidValue;
    } else if (ov.length > LIMITS.other_verticals) errors.other_verticals = E.otherTooMany;
    else {
      other_verticals = [...(ov as number[])].sort((a, b) => a - b);
      if (Array.isArray(vc) && other_verticals.some((id) => vc.includes(id))) {
        errors.other_verticals = E.otherOverlapsRanking;
      }
    }

    // availability
    const availability = enumValue(AVAILABILITY, body.availability);
    if (availability === null) errors.availability = E.availabilityRequired;
    const availability_other = optText("availability_other", LIMITS.availability_other);
    if (availability === "other" && availability_other === null) {
      errors.availability_other = E.availabilityOtherRequired;
    } else if (availability !== null && availability !== "other" && availability_other !== null) {
      errors.availability_other ??= E.invalidValue;
    }

    const unavailable_dates = optText("unavailable_dates", LIMITS.unavailable_dates);

    // rate
    const rate_basis = enumValue(RATE_BASIS, body.rate_basis);
    if (rate_basis === null) errors.rate_basis = E.rateBasisRequired;
    const rate_other = optText("rate_other", LIMITS.rate_other);
    if (rate_basis === "other" && rate_other === null) errors.rate_other = E.rateOtherRequired;
    else if (rate_basis !== null && rate_basis !== "other" && rate_other !== null) {
      errors.rate_other ??= E.invalidValue;
    }

    let rate_amount: string | null = null;
    const rawAmount = body.rate_amount;
    if (rawAmount !== undefined && rawAmount !== null) {
      if (typeof rawAmount !== "string") errors.rate_amount = E.rateAmountInvalid;
      else {
        const n = normalizeAmount(rawAmount);
        if (n === "invalid") errors.rate_amount = E.rateAmountInvalid;
        else rate_amount = n;
      }
    }
    if (rate_amount !== null && rate_basis !== null && !isAmountBasis(rate_basis)) {
      errors.rate_amount = E.invalidValue;
    }

    let rate_currency: string | null = null;
    const rawCurrency = body.rate_currency;
    if (rawCurrency !== undefined && rawCurrency !== null) {
      if (typeof rawCurrency !== "string") errors.rate_currency = E.rateCurrencyInvalid;
      else if (rawCurrency.trim() !== "") {
        const c = normalizeCurrency(rawCurrency);
        if (c === null) errors.rate_currency = E.rateCurrencyInvalid;
        else rate_currency = c;
      }
    }
    if (!errors.rate_amount && !errors.rate_currency) {
      if (rate_amount !== null && rate_currency === null) errors.rate_currency = E.rateCurrencyRequired;
      else if (rate_amount === null && rate_currency !== null) errors.rate_currency = E.invalidValue;
    }

    // publication_format
    const publication_format = enumValue(PUBLICATION_FORMAT, body.publication_format);
    if (publication_format === null) errors.publication_format = E.publicationFormatRequired;

    const invitees = optText("invitees", LIMITS.invitees);
    const networks = optText("networks", LIMITS.networks);
    const data_sources = optText("data_sources", LIMITS.data_sources);

    // institutional_restrictions
    const ir = body.institutional_restrictions;
    let institutional_restrictions: RestrictionValue[] = [];
    if (!Array.isArray(ir) || ir.length === 0) errors.institutional_restrictions = E.restrictionsRequired;
    else if (!ir.every((v) => enumValue(RESTRICTIONS, v) !== null) || new Set(ir).size !== ir.length) {
      errors.institutional_restrictions = E.invalidValue;
    } else if (ir.includes("none") && ir.length > 1) errors.institutional_restrictions = E.noneExclusive;
    else institutional_restrictions = [...(ir as RestrictionValue[])];

    const restriction_details = optText("restriction_details", LIMITS.restriction_details);
    if (Array.isArray(ir) && ir.includes("other") && restriction_details === null) {
      errors.restriction_details = E.restrictionDetailsRequired;
    }

    if (Object.keys(errors).length > 0) return { ok: false, errors };

    return {
      ok: true,
      value: {
        schema_version: SCHEMA_VERSION,
        submission_id: submission_id as string,
        email: contact.value.email,
        whatsapp: contact.value.whatsapp,
        country: contact.value.country,
        country_other: contact.value.country_other,
        institution: contact.value.institution,
        role: contact.value.role,
        full_name,
        vertical_choices,
        other_verticals,
        availability: availability as AvailabilityValue,
        availability_other: availability_other ?? null,
        unavailable_dates: unavailable_dates ?? null,
        rate_basis: rate_basis as RateBasisValue,
        rate_other: rate_other ?? null,
        rate_amount,
        rate_currency,
        publication_format: publication_format as PublicationFormatValue,
        invitees: invitees ?? null,
        networks: networks ?? null,
        data_sources: data_sources ?? null,
        institutional_restrictions,
        restriction_details: restriction_details ?? null,
      },
    };
  } catch {
    return { ok: false, errors: { body: E.invalidBody } };
  }
}

// ---------------------------------------------------------------------------
// Storage split (v3): contact columns + the intake answers
// ---------------------------------------------------------------------------

/** Payload keys stored as the `answers` jsonb (everything but the envelope, contact and name). */
export const ANSWER_KEYS = [
  "vertical_choices",
  "other_verticals",
  "availability",
  "availability_other",
  "unavailable_dates",
  "rate_basis",
  "rate_other",
  "rate_amount",
  "rate_currency",
  "publication_format",
  "invitees",
  "networks",
  "data_sources",
  "institutional_restrictions",
  "restriction_details",
] as const satisfies readonly PayloadKey[];

export type AnswerKey = (typeof ANSWER_KEYS)[number];
export type IntakeAnswers = Pick<Payload, AnswerKey>;

/** The intake part of a validated payload, in ANSWER_KEYS order. */
export function intakeAnswers(p: Payload): IntakeAnswers {
  const out = {} as Record<AnswerKey, unknown>;
  for (const k of ANSWER_KEYS) out[k] = p[k];
  return out as IntakeAnswers;
}
