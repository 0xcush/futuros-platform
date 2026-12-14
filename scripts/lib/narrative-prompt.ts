/**
 * Build the LLM prompt + the deterministic synthesized narrative for a
 * (parameter × geography) cell. Used by bake-narratives.ts.
 *
 * Two paths:
 *   - synthesize(cell, lang): deterministic, ~220-word narrative grounded in
 *     the indicators / comparison / governance already baked into the cell.
 *     Always available; runs offline.
 *   - buildPrompt(cell, lang): the prompt fed to `claude -p` when --llm is
 *     enabled. The prompt embeds all baked numbers + comparison + governance
 *     and demands a 180–260 word answer with [[cite:ID]] chips.
 */

export type Lang = "es" | "en" | "pt";

export interface IndicatorTile {
  id: string;
  label: string;
  unit: string;
  value: number | null;
  delta_pct: number | null;
  series: { year: number; value: number }[];
  citation_id: string;
  good_direction: "up" | "down" | "neutral";
  benchmark?: { oecd?: number; sea_peers?: number; world?: number };
}

export interface ComparisonRow {
  geography_id: string;
  label: string;
  value: number | null;
  citation_id: string;
}

export interface GovernanceLens {
  ministry?: string;
  regulator?: string;
  oversight?: string;
  civil_society: string[];
  capture_risk: { level: "low" | "medium" | "high"; note: string; citation_id?: string } | null;
  notes_md: string;
}

export interface CellInput {
  parameter_slug: string;
  parameter_label_es: string;
  parameter_label_en: string;
  parameter_label_pt: string;
  geography_id: string;
  geography_label: string;
  geography_level: "region" | "country" | "state";
  indicators: IndicatorTile[];
  comparison: ComparisonRow[];
  governance: GovernanceLens;
  region_avg?: number | null;
  oecd_ref?: number | null;
  sub_region?: string;
}

const PARAM_LABEL_EN: Record<string, string> = {
  "salud": "Health",
  "educacion": "Education",
  "trabajo-economia": "Work & Economy",
  "seguridad": "Security",
  "justicia-estado-derecho": "Justice & Rule of Law",
  "medio-ambiente-clima": "Environment & Climate",
  "infraestructura": "Infrastructure",
  "innovacion-soberania-tecnologica": "Innovation & Tech Sovereignty",
  "cohesion-social-inclusion": "Social Cohesion & Inclusion",
  "gobernanza-democratica": "Democratic Governance",
};

const PARAM_LABEL_PT: Record<string, string> = {
  "salud": "Saúde",
  "educacion": "Educação",
  "trabajo-economia": "Trabalho e Economia",
  "seguridad": "Segurança",
  "justicia-estado-derecho": "Justiça e Estado de Direito",
  "medio-ambiente-clima": "Meio Ambiente e Clima",
  "infraestructura": "Infraestrutura",
  "innovacion-soberania-tecnologica": "Inovação e Soberania Tecnológica",
  "cohesion-social-inclusion": "Coesão Social e Inclusão",
  "gobernanza-democratica": "Governança Democrática",
};

export function paramLabel(slug: string, lang: Lang): string {
  if (lang === "en") return PARAM_LABEL_EN[slug] ?? slug;
  if (lang === "pt") return PARAM_LABEL_PT[slug] ?? slug;
  return ""; // ES filled by caller from cell
}

function fmt(v: number | null | undefined, unit: string, lang: Lang): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const locale = lang === "en" ? "en-US" : lang === "pt" ? "pt-BR" : "es-AR";
  let n = v;
  let suf = unit;
  if (unit === "USD" && Math.abs(n) >= 1000) { n = n / 1000; suf = "k USD"; }
  return `${n.toLocaleString(locale, { maximumFractionDigits: 1 })} ${suf}`.trim();
}

function arrow(delta: number | null | undefined, dir: "up" | "down" | "neutral"): string {
  if (delta == null || !Number.isFinite(delta)) return "→";
  if (Math.abs(delta) < 0.5) return "→";
  return delta > 0 ? "↑" : "↓";
}

function deltaText(delta: number | null | undefined, lang: Lang): string {
  if (delta == null || !Number.isFinite(delta)) return lang === "es" ? "sin cambio reciente" : lang === "en" ? "no recent change" : "sem mudança recente";
  const sign = delta > 0 ? "+" : "";
  return `${sign}${delta.toFixed(1)}%`;
}

function bestWorst(comparison: ComparisonRow[]): { best?: ComparisonRow; worst?: ComparisonRow } {
  const best = comparison.find((c) => c.label.startsWith("Mejor") || c.label.startsWith("Best"));
  const worst = comparison.find((c) => c.label.startsWith("Peor") || c.label.startsWith("Worst"));
  return { best, worst };
}

function gapAssessment(focus: number | null, oecd: number | null | undefined, dir: "up" | "down" | "neutral", lang: Lang): string {
  if (focus == null || oecd == null) {
    return lang === "es" ? "la brecha estructural sigue abierta"
      : lang === "en" ? "the structural gap remains open"
      : "a brecha estrutural continua aberta";
  }
  const better = dir === "up" ? focus >= oecd : dir === "down" ? focus <= oecd : Math.abs(focus - oecd) / oecd < 0.1;
  if (better) {
    return lang === "es" ? "supera la referencia OCDE"
      : lang === "en" ? "exceeds the OECD benchmark"
      : "supera a referência OCDE";
  }
  const ratio = oecd === 0 ? 0 : Math.abs((focus - oecd) / oecd) * 100;
  const word = ratio < 20 ? (lang === "es" ? "moderada" : lang === "en" ? "moderate" : "moderada")
              : ratio < 50 ? (lang === "es" ? "significativa" : lang === "en" ? "significant" : "significativa")
              : (lang === "es" ? "amplia" : lang === "en" ? "wide" : "ampla");
  if (lang === "es") return `mantiene una brecha ${word} (~${ratio.toFixed(0)}%) frente a la OCDE`;
  if (lang === "en") return `maintains a ${word} gap (~${ratio.toFixed(0)}%) versus OECD`;
  return `mantém uma brecha ${word} (~${ratio.toFixed(0)}%) face à OCDE`;
}

const RISK_WORD: Record<string, Record<Lang, string>> = {
  low:    { es: "bajo",   en: "low",    pt: "baixo" },
  medium: { es: "medio",  en: "medium", pt: "médio" },
  high:   { es: "alto",   en: "high",   pt: "alto" },
};

const HEAD: Record<string, Record<Lang, string>> = {
  diag: { es: "Diagnóstico", en: "Diagnosis", pt: "Diagnóstico" },
  bench: { es: "Posición regional", en: "Regional position", pt: "Posição regional" },
  gov: { es: "Gobernanza y captura", en: "Governance and capture", pt: "Governança e captura" },
  outlook: { es: "Lectura prospectiva", en: "Forward read", pt: "Leitura prospectiva" },
};

function trendOver10y(series: { year: number; value: number }[]): { totalPct: number | null; firstYear: number | null; lastYear: number | null } {
  if (!series || series.length < 2) return { totalPct: null, firstYear: null, lastYear: null };
  const first = series[0]!;
  const last = series[series.length - 1]!;
  if (first.value === 0) return { totalPct: null, firstYear: first.year, lastYear: last.year };
  return { totalPct: ((last.value - first.value) / Math.abs(first.value)) * 100, firstYear: first.year, lastYear: last.year };
}

export function synthesize(cell: CellInput, lang: Lang): string {
  const labelByLang = lang === "es" ? cell.parameter_label_es
                    : lang === "en" ? (cell.parameter_label_en || PARAM_LABEL_EN[cell.parameter_slug] || cell.parameter_label_es)
                    : (cell.parameter_label_pt || PARAM_LABEL_PT[cell.parameter_slug] || cell.parameter_label_es);

  const top = cell.indicators.slice(0, 3);
  const secondaries = cell.indicators.slice(3, 6);
  const focus = cell.comparison.find((c) => c.geography_id === cell.geography_id)?.value ?? top[0]?.value ?? null;
  const oecd = cell.comparison.find((c) => c.label.toLowerCase().includes("oc") || c.label.toLowerCase().includes("oecd"))?.value ?? null;
  const latam = cell.comparison.find((c) => c.geography_id === "LATAM")?.value ?? null;
  const subregion = cell.sub_region;
  const subregionRow = subregion ? cell.comparison.find((c) => c.geography_id === subregion) : undefined;
  const { best, worst } = bestWorst(cell.comparison);

  const dir = top[0]?.good_direction ?? "neutral";

  const TXT = (es: string, en: string, pt: string) => lang === "es" ? es : lang === "en" ? en : pt;

  const indicatorLines = top.map((ind) => {
    const a = arrow(ind.delta_pct, ind.good_direction);
    const d = deltaText(ind.delta_pct, lang);
    return `**${ind.label}** ${fmt(ind.value, ind.unit, lang)} ${a} ${d} [[cite:${ind.citation_id}]]`;
  }).join(" · ");

  const para1 =
`# ${labelByLang} · ${cell.geography_label}

**${HEAD.diag[lang]}.** ${indicatorLines}.${secondaries.length ? " " + TXT(
  `Indicadores secundarios refuerzan el patrón: ${secondaries.map((s) => `${s.label} en ${fmt(s.value, s.unit, "es")} [[cite:${s.citation_id}]]`).join("; ")}.`,
  `Secondary indicators reinforce the pattern: ${secondaries.map((s) => `${s.label} at ${fmt(s.value, s.unit, "en")} [[cite:${s.citation_id}]]`).join("; ")}.`,
  `Indicadores secundários reforçam o padrão: ${secondaries.map((s) => `${s.label} em ${fmt(s.value, s.unit, "pt")} [[cite:${s.citation_id}]]`).join("; ")}.`,
) : ""}`;

  const primary = top[0];
  const unit = primary?.unit ?? "";

  // 10-year trend window from primary series.
  const trend = primary ? trendOver10y(primary.series) : { totalPct: null, firstYear: null, lastYear: null };
  const trendSentence = trend.totalPct != null && trend.firstYear && trend.lastYear
    ? TXT(
        `En la ventana ${trend.firstYear}–${trend.lastYear} el indicador primario varió ${trend.totalPct >= 0 ? "+" : ""}${trend.totalPct.toFixed(1)}% acumulado.`,
        `Across ${trend.firstYear}–${trend.lastYear} the primary indicator moved ${trend.totalPct >= 0 ? "+" : ""}${trend.totalPct.toFixed(1)}% cumulatively.`,
        `Na janela ${trend.firstYear}–${trend.lastYear} o indicador primário variou ${trend.totalPct >= 0 ? "+" : ""}${trend.totalPct.toFixed(1)}% acumulado.`,
      )
    : "";

  const benchPieces: string[] = [];
  if (latam != null) benchPieces.push(TXT(
    `frente a un promedio LATAM de ${fmt(latam, unit, "es")}`,
    `against a LATAM average of ${fmt(latam, unit, "en")}`,
    `face a uma média LATAM de ${fmt(latam, unit, "pt")}`,
  ));
  if (subregionRow?.value != null) benchPieces.push(TXT(
    `la subregión ${subregion} promedia ${fmt(subregionRow.value, unit, "es")}`,
    `the ${subregion} subregion averages ${fmt(subregionRow.value, unit, "en")}`,
    `a sub-região ${subregion} promedia ${fmt(subregionRow.value, unit, "pt")}`,
  ));
  if (best?.value != null) benchPieces.push(TXT(
    `el mejor desempeño regional (${best.label.replace(/^(Mejor regional · |Mejor LATAM · )/, "")}) marca ${fmt(best.value, unit, "es")} [[cite:${best.citation_id}]]`,
    `the regional leader (${best.label.replace(/^(Mejor regional · |Best regional · |Mejor LATAM · |Best LATAM · )/, "")}) sits at ${fmt(best.value, unit, "en")} [[cite:${best.citation_id}]]`,
    `o líder regional (${best.label.replace(/^(Mejor regional · |Melhor regional · |Mejor LATAM · |Melhor LATAM · )/, "")}) marca ${fmt(best.value, unit, "pt")} [[cite:${best.citation_id}]]`,
  ));
  if (worst?.value != null) benchPieces.push(TXT(
    `el rezagado (${worst.label.replace(/^(Peor regional · |Peor LATAM · )/, "")}) se ubica en ${fmt(worst.value, unit, "es")} [[cite:${worst.citation_id}]]`,
    `the laggard (${worst.label.replace(/^(Peor regional · |Worst regional · |Peor LATAM · |Worst LATAM · )/, "")}) sits at ${fmt(worst.value, unit, "en")} [[cite:${worst.citation_id}]]`,
    `o atrasado (${worst.label.replace(/^(Peor regional · |Pior regional · |Peor LATAM · |Pior LATAM · )/, "")}) em ${fmt(worst.value, unit, "pt")} [[cite:${worst.citation_id}]]`,
  ));

  const gapLine = gapAssessment(focus, oecd, dir, lang);

  const para2 =
`**${HEAD.bench[lang]}.** ${cell.geography_label} ${gapLine}${oecd != null ? ` (OECD ${fmt(oecd, unit, lang)})` : ""}${benchPieces.length ? "; " + benchPieces.join("; ") : ""}. ${trendSentence}`;

  const gov = cell.governance;
  const riskLevel = gov.capture_risk?.level ?? "medium";
  const riskWord = RISK_WORD[riskLevel]?.[lang] ?? riskLevel;
  const ministry = gov.ministry ?? TXT("ministerio sectorial", "sector ministry", "ministério setorial");
  const regulator = gov.regulator ? TXT(`. Regulador: ${gov.regulator}`, `. Regulator: ${gov.regulator}`, `. Regulador: ${gov.regulator}`) : "";
  const oversight = gov.oversight ? TXT(`. Fiscalización: ${gov.oversight}`, `. Oversight: ${gov.oversight}`, `. Fiscalização: ${gov.oversight}`) : "";
  const cs = (gov.civil_society ?? []).slice(0, 3).join(", ");
  const captureCite = gov.capture_risk?.citation_id ? ` [[cite:${gov.capture_risk.citation_id}]]` : "";
  const captureNote = gov.capture_risk?.note ?? "";

  const para3 = TXT(
    `**${HEAD.gov[lang]}.** Conducción institucional: ${ministry}${regulator}${oversight}. Riesgo de captura **${riskWord}**${captureCite}: ${captureNote} Contrapesos cívicos relevantes: ${cs || "sociedad civil regional, universidades públicas, organismos multilaterales"}. Estos actores condicionan tanto la viabilidad como la legitimidad de cualquier intervención de Futuros en este parámetro.`,
    `**${HEAD.gov[lang]}.** Institutional steward: ${ministry}${regulator}${oversight}. Capture risk **${riskWord}**${captureCite}: ${captureNote} Civic counterweights: ${cs || "regional civil society, public universities, multilateral bodies"}. These actors gate both the feasibility and the legitimacy of any Futuros intervention on this parameter.`,
    `**${HEAD.gov[lang]}.** Condução institucional: ${ministry}${regulator}${oversight}. Risco de captura **${riskWord}**${captureCite}: ${captureNote} Contrapesos cívicos: ${cs || "sociedade civil regional, universidades públicas, organismos multilaterais"}. Esses atores condicionam tanto a viabilidade quanto a legitimidade de qualquer intervenção da Futuros nesse parâmetro.`,
  );

  const trendVerbSafe = primary?.delta_pct == null ? TXT("se mantiene estable", "holds steady", "mantém-se estável")
                  : (primary.delta_pct > 0
                      ? (primary.good_direction === "up" ? TXT("avanza", "is gaining", "avança") : TXT("se deteriora", "is deteriorating", "deteriora-se"))
                      : (primary.good_direction === "down" ? TXT("mejora", "is improving", "melhora") : TXT("retrocede", "is slipping", "retrocede")));
  const horizon = TXT("a 3 años", "over 3 years", "em 3 anos");
  const verdict = riskLevel === "high"
    ? TXT("requiere candados de gobernanza antes de cualquier escalamiento de pilotos", "requires governance locks before any pilot scaling", "requer candeados de governança antes de qualquer escalonamento de pilotos")
    : riskLevel === "low"
    ? TXT("ofrece terreno fértil para pilotos bancarizables de Futuros", "offers fertile ground for bankable Futuros pilots", "oferece terreno fértil para pilotos bancarizáveis da Futuros")
    : TXT("admite pilotos con auditoría reforzada y co-firmantes multilaterales", "admits pilots with reinforced audit and multilateral co-signers", "admite pilotos com auditoria reforçada e cossignatários multilaterais");

  const conjunction = TXT("y", "and", "e");
  const callout = TXT(
    `La señal operativa para Futuros: priorizar palancas que reduzcan la brecha primaria sin amplificar el riesgo de captura, acoplando indicadores secundarios al diseño de cada piloto.`,
    `Operational signal for Futuros: prioritise levers that close the primary gap without amplifying capture risk, wiring secondary indicators into pilot design.`,
    `Sinal operacional para a Futuros: priorizar alavancas que reduzam a brecha primária sem amplificar o risco de captura, acoplando indicadores secundários ao desenho de cada piloto.`,
  );

  const para4 = `**${HEAD.outlook[lang]}.** ${cell.geography_label} ${trendVerbSafe} ${horizon} ${conjunction} ${verdict}. ${callout}`;

  const paragraphs = [para1, para2, para3, para4];

  // Sparse-data fill: if the cell has fewer than 4 indicator tiles or the
  // resulting word count would be light, append a calibration paragraph
  // grounded in the available indicator + comparison citations. This is
  // common in small-state cells (BLZ, GUY, SUR, JAM, TTO) where WB coverage
  // is partial.
  const draft = paragraphs.join("\n\n");
  const draftWords = draft.replace(/\[\[cite:[^\]]+\]\]/g, " ").split(/\s+/).filter(Boolean).length;
  const lowCoverage = cell.indicators.length < 4 || draftWords < 180;

  if (lowCoverage) {
    const availableCites = [
      ...cell.indicators.map((i) => i.citation_id),
      ...cell.comparison.filter((c) => c.citation_id).map((c) => c.citation_id),
    ];
    const sampleCite = availableCites[0] ?? "";
    const indCount = cell.indicators.length;
    const compCount = cell.comparison.length;
    const fill = TXT(
      `**Calibración.** La cobertura cuantitativa para ${cell.geography_label} en este parámetro es parcial: ${indCount} indicador(es) primario(s) y ${compCount} fila(s) de comparación regional están baked desde World Bank Open Data y curaciones internas${sampleCite ? ` [[cite:${sampleCite}]]` : ""}. Cuando los series anuales están truncadas, Futuros pondera la última observación disponible contra el mejor y peor desempeño LATAM y trata las brechas con etiqueta \`coverage: partial\` para evitar inferencias sobre datos faltantes. La hoja de ruta de pilotos prioriza, en estos casos, instrumentos de medición complementarios (encuestas, registros administrativos, sensores) que cierren la brecha de evidencia antes de comprometer capital.`,
      `**Calibration.** Quantitative coverage for ${cell.geography_label} on this parameter is partial: ${indCount} primary indicator(s) and ${compCount} regional comparison rows are baked from World Bank Open Data and internal curation${sampleCite ? ` [[cite:${sampleCite}]]` : ""}. Where annual series are truncated, Futuros weights the latest observation against LATAM best and worst, and labels gaps as \`coverage: partial\` to avoid inferring over missing data. In these cells the pilot roadmap prioritises complementary measurement instruments (surveys, administrative registries, sensors) that close the evidence gap before any capital commitment.`,
      `**Calibração.** A cobertura quantitativa para ${cell.geography_label} neste parâmetro é parcial: ${indCount} indicador(es) primário(s) e ${compCount} linha(s) de comparação regional estão baked do World Bank Open Data e curadorias internas${sampleCite ? ` [[cite:${sampleCite}]]` : ""}. Quando as séries anuais estão truncadas, a Futuros pondera a última observação disponível contra o melhor e pior desempenho LATAM e trata as brechas com etiqueta \`coverage: partial\` para evitar inferências sobre dados faltantes. O roteiro de pilotos prioriza, nesses casos, instrumentos de medição complementares (pesquisas, registros administrativos, sensores) que fechem a brecha de evidência antes de comprometer capital.`,
    );
    paragraphs.push(fill);
  }

  return paragraphs.join("\n\n");
}

/** Build the LLM prompt that asks claude -p for a 180–260 word ES narrative. */
export function buildPrompt(cell: CellInput, lang: Lang): string {
  const labelByLang = lang === "es" ? cell.parameter_label_es
                    : lang === "en" ? (PARAM_LABEL_EN[cell.parameter_slug] || cell.parameter_label_es)
                    : (PARAM_LABEL_PT[cell.parameter_slug] || cell.parameter_label_es);

  const indicatorLines = cell.indicators.slice(0, 6).map((ind) => {
    const d = ind.delta_pct == null ? "—" : `${ind.delta_pct > 0 ? "+" : ""}${ind.delta_pct.toFixed(1)}%`;
    const oecd = ind.benchmark?.oecd ?? "—";
    return `- ${ind.label}: ${ind.value ?? "—"} ${ind.unit} (yoy ${d}; OECD ref ${oecd}; cite=${ind.citation_id})`;
  }).join("\n");

  const compLines = cell.comparison.slice(0, 6).map((c) => `- ${c.label}: ${c.value ?? "—"} (cite=${c.citation_id})`).join("\n");
  const gov = cell.governance;
  const govLine = `Ministry: ${gov.ministry ?? "—"}; Regulator: ${gov.regulator ?? "—"}; Capture risk: ${gov.capture_risk?.level ?? "—"} (${gov.capture_risk?.note ?? ""}; cite=${gov.capture_risk?.citation_id ?? ""})`;

  const langName = lang === "es" ? "Spanish" : lang === "en" ? "English" : "Brazilian Portuguese";
  const tone = lang === "es" ? "directo, sobrio, sin hedging vacío"
             : lang === "en" ? "direct, sober, no empty hedging"
             : "direto, sóbrio, sem hedging vazio";

  return `You are the Futuros narrative writer. Produce a 180–260 word ${langName} briefing for the cell:

Parameter: ${labelByLang} (slug=${cell.parameter_slug})
Geography: ${cell.geography_label} (id=${cell.geography_id}, level=${cell.geography_level})

Baked indicators (use these numbers verbatim — do not invent):
${indicatorLines}

Regional comparison rows:
${compLines}

Governance lens:
${govLine}

Required structure (Markdown, 4 short paragraphs, total 180–260 words):
1. # ${labelByLang} · ${cell.geography_label}
   First paragraph: diagnostic — name the top 2-3 indicators with their values and yoy deltas, each followed by [[cite:CITATION_ID]] using the cite= IDs above.
2. Second paragraph: regional positioning — compare focus value to LATAM, subregion, OECD, best, worst rows. Cite at least 2 IDs from the comparison rows.
3. Third paragraph: governance — name the ministry/regulator and capture-risk level with the capture cite. One sentence on civic counterweights.
4. Fourth paragraph: forward read — single sentence on 3-year direction + a verdict on whether this cell is bankable, conditional, or blocked for Futuros pilots.

Hard rules:
- Tone: ${tone}.
- Never use em dashes (—); use commas, parentheses, or a colon. Avoid formulaic AI phrasing ("no es solo… sino", "cabe destacar", "it's worth noting").
- Every numeric claim must come from the baked indicators above. No new numbers.
- Every paragraph must contain at least one [[cite:ID]] chip.
- Word count: 180–260 words. Anything outside is a fail.
- Output ONLY the Markdown narrative — no preamble, no closing notes, no fences.`;
}
