/**
 * Policy screening — Bhutan GNH + NZ LSF + Humphrey-style rubric over the 10
 * ejes + intergenerational capitals.
 *
 * Deterministic keyword screen (word-boundary). Extends recommend_action /
 * coherence-checker path. Human override is required to export.
 *
 * Published rubric lives in docs/plataforma/cribado-politicas.md.
 */

export const EJES = [
  "salud",
  "educacion",
  "trabajo-economia",
  "seguridad",
  "justicia-estado-derecho",
  "medio-ambiente-clima",
  "infraestructura",
  "innovacion-soberania-tecnologica",
  "cohesion-social-inclusion",
  "gobernanza-democratica",
] as const;

export type Eje = (typeof EJES)[number];

export type ScreenTone = "positive" | "negative" | "mixed" | "neutral";

export interface EjeScreen {
  eje: Eje;
  tone: ScreenTone;
  hits: string[];
  note: string;
}

export interface CapitalScreen {
  capital: "natural" | "human" | "social" | "financial" | "physical" | "cultural";
  tone: ScreenTone;
  hits: string[];
}

export interface PolicyScreenResult {
  rubric: "bhutan-gnh+nz-lsf+humphrey/v1";
  proposal: string;
  ejes: EjeScreen[];
  capitals: CapitalScreen[];
  overall: ScreenTone;
  /** Export is blocked until a human sets this true. */
  human_override_required: true;
  export_allowed: false;
  warnings: string[];
}

/** Eje-scoped keywords. Word-boundary only — `desempleo` must not match `empleo`. */
const EJE_KEYWORDS: Record<Eje, { positive: string[]; negative: string[] }> = {
  salud: {
    positive: ["salud", "cobertura", "vacuna", "hospital", "atención primaria", "atencao primaria"],
    negative: ["desnutrición", "desnutricao", "mortalidad", "mortalidade", "epidemia"],
  },
  educacion: {
    positive: ["educación", "educacao", "escuela", "escola", "alfabetización", "alfabetizacao", "becas"],
    negative: ["deserción", "desercao", "analfabetismo", "rezago escolar"],
  },
  "trabajo-economia": {
    positive: ["empleo", "emprego", "salario", "formalización", "formalizacao", "productividad"],
    negative: ["desempleo", "desemprego", "informalidad", "pobreza"],
  },
  seguridad: {
    positive: ["seguridad ciudadana", "prevención", "prevencao", "desarme"],
    negative: ["homicidio", "extorsión", "extorsao", "violencia"],
  },
  "justicia-estado-derecho": {
    positive: ["debido proceso", "acceso a la justicia", "transparencia judicial"],
    negative: ["impunidad", "corrupción", "corrupcao", "captura"],
  },
  "medio-ambiente-clima": {
    positive: ["renovable", "biodiversidad", "biodiversidade", "restauración", "restauracao"],
    negative: ["deforestación", "deforestacao", "emisiones", "emissoes", "contaminación"],
  },
  infraestructura: {
    positive: ["agua potable", "saneamiento", "transporte público", "banda ancha"],
    negative: ["apagón", "apagaо", "colapso", "brecha digital"],
  },
  "innovacion-soberania-tecnologica": {
    positive: ["soberanía", "soberania", "cómputo", "computo", "código abierto", "codigo aberto"],
    negative: ["dependencia", "vendor lock", "fuga de talento"],
  },
  "cohesion-social-inclusion": {
    positive: ["inclusión", "inclusao", "equidad", "equidade", "género", "genero", "indígena", "indigena"],
    negative: ["discriminación", "discriminacao", "exclusión", "exclusao"],
  },
  "gobernanza-democratica": {
    positive: ["participación", "participacao", "elecciones", "eleicoes", "rendición de cuentas"],
    negative: ["autoritarismo", "censura", "golpe"],
  },
};

const CAPITAL_KEYWORDS: Record<CapitalScreen["capital"], { positive: string[]; negative: string[] }> = {
  natural: {
    positive: ["bosque", "agua", "biodiversidad", "biodiversidade", "clima"],
    negative: ["deforestación", "deforestacao", "contaminación", "emisiones"],
  },
  human: {
    positive: ["educación", "educacao", "salud", "capacitación", "capacitacao"],
    negative: ["desempleo", "desemprego", "desnutrición", "fuga de talento"],
  },
  social: {
    positive: ["confianza", "cohesión", "coesao", "participación", "participacao"],
    negative: ["violencia", "discriminación", "discriminacao", "polarización"],
  },
  financial: {
    positive: ["inversión", "investimento", "presupuesto", "orcamento", "financiamiento"],
    negative: ["deuda", "austeridad", "austeridade", "desfinanciamiento"],
  },
  physical: {
    positive: ["infraestructura", "infraestrutura", "vivienda", "transporte"],
    negative: ["colapso", "apagón", "brecha"],
  },
  cultural: {
    positive: ["lengua", "cultura", "patrimonio", "identidad", "identidade"],
    negative: ["asimilación forzada", "censura cultural"],
  },
};

/** Never treat these corpus/product tokens as a Costa Rica (CRI) geography hint. */
const NON_GEO_TOKENS = ["cribado", "latamgpt", "futuros", "odisea"];

function wordBoundary(haystack: string, needle: string): boolean {
  const esc = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Allow accents / word chars around boundaries; reject substrings like
  // empleo⊂desempleo by requiring non-letter edges.
  const re = new RegExp(`(?:^|[^\\p{L}\\p{N}_])${esc}(?:$|[^\\p{L}\\p{N}_])`, "iu");
  return re.test(haystack);
}

function scoreKeywords(
  text: string,
  bags: { positive: string[]; negative: string[] },
): { tone: ScreenTone; hits: string[] } {
  const hits: string[] = [];
  let pos = 0;
  let neg = 0;
  for (const k of bags.positive) {
    if (wordBoundary(text, k)) {
      pos++;
      hits.push(`+${k}`);
    }
  }
  for (const k of bags.negative) {
    if (wordBoundary(text, k)) {
      neg++;
      hits.push(`-${k}`);
    }
  }
  if (pos && neg) return { tone: "mixed", hits };
  if (pos) return { tone: "positive", hits };
  if (neg) return { tone: "negative", hits };
  return { tone: "neutral", hits };
}

function overallTone(tones: ScreenTone[]): ScreenTone {
  const set = new Set(tones.filter((t) => t !== "neutral"));
  if (set.size === 0) return "neutral";
  if (set.size > 1) return "mixed";
  return [...set][0]!;
}

/**
 * Screen a free-text proposal. Does NOT read ambient country cells — eje tones
 * come only from eje-scoped keywords in the proposal text.
 */
export function screenPolicy(proposal: string): PolicyScreenResult {
  const text = (proposal ?? "").trim();
  const warnings: string[] = [];
  for (const tok of NON_GEO_TOKENS) {
    if (wordBoundary(text.toLowerCase(), tok)) {
      warnings.push(`token "${tok}" is not a geography — do not map to CRI/Costa Rica`);
    }
  }

  const ejes: EjeScreen[] = EJES.map((eje) => {
    const { tone, hits } = scoreKeywords(text, EJE_KEYWORDS[eje]);
    return {
      eje,
      tone,
      hits,
      note:
        tone === "neutral"
          ? "sin señales eje-específicas en el texto (no se infiere del país)"
          : `señales: ${hits.join(", ")}`,
    };
  });

  const capitals: CapitalScreen[] = (Object.keys(CAPITAL_KEYWORDS) as CapitalScreen["capital"][]).map(
    (capital) => {
      const { tone, hits } = scoreKeywords(text, CAPITAL_KEYWORDS[capital]);
      return { capital, tone, hits };
    },
  );

  return {
    rubric: "bhutan-gnh+nz-lsf+humphrey/v1",
    proposal: text,
    ejes,
    capitals,
    overall: overallTone([...ejes.map((e) => e.tone), ...capitals.map((c) => c.tone)]),
    human_override_required: true,
    export_allowed: false,
    warnings,
  };
}

/** Word-boundary helper exported for tests. */
export const _wordBoundary = wordBoundary;
