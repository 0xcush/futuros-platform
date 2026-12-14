// GuIA / AIE decision pack — the procurement artifact a minister, regulator or
// DFI office attaches to a file. Turns one cited chat answer into a Markdown
// pack: cited brief → source appendix → declared gaps → human sign-off →
// GuIA stage map. Pure and dependency-free (like chat-export.ts) so the whole
// artifact is unit-testable; the download side-effect stays in the UI layer.
//
// Honesty contract: every line derives from data already on the turn (the
// verify event, the gap ticket, truncation flags). Nothing is imputed — an
// answer with no recorded gaps gets an explicit "none recorded" line, never a
// synthesized risk assessment. And the pack never approves anything: the
// sign-off block is blank by construction, because the final decision is human.

import type { ChatCitation, ChatLang, SseGapEvent, SseVerifyEvent } from "@server/chat/types";
import { citedIds, numberCitedRefs } from "./chat-export";

/* ── Stage map (the JSON sibling) ─────────────────────────────────────── */

/** Stable machine keys for the public-AI governance themes the pack maps to.
 *  Consumers (tests, future API surface) key on these — renaming is a breaking
 *  change. Display names/descriptions live in GUIA_PACK_LABELS per language. */
export type GuiaStageKey =
  | "impact"
  | "data-provenance"
  | "transparency"
  | "human-oversight"
  | "monitoring"
  | "rollback"
  | "accountability";

export type GuiaPackSectionKey = "brief" | "sources" | "gaps" | "signoff" | "stage-map";

export interface GuiaStageMapEntry {
  stage: GuiaStageKey;
  /** Pack sections that carry the evidence for this theme. */
  sections: readonly GuiaPackSectionKey[];
}

/** Which pack section speaks to which public-AI theme. GuIA organizes the
 *  lifecycle in 7 etapas (Prospecção → Desativação); these themes are the
 *  cross-cutting checkpoints inside them (the AIE impact assessment in etapas
 *  1–2, the tested-rollback exit gate of etapa 4, the monitoring duty of etapa
 *  6, the supervisão-humana principle…) — a thematic reading aid for the
 *  reviewer, NOT a certification claim. Per-language anchors live in labels. */
export const GUIA_STAGE_MAP: readonly GuiaStageMapEntry[] = [
  { stage: "impact", sections: ["brief", "signoff"] },
  { stage: "data-provenance", sections: ["sources"] },
  { stage: "transparency", sections: ["brief", "sources", "gaps"] },
  { stage: "human-oversight", sections: ["signoff"] },
  { stage: "monitoring", sections: ["signoff"] },
  { stage: "rollback", sections: ["signoff"] },
  { stage: "accountability", sections: ["gaps", "signoff"] },
];

/** Section order in the rendered pack — the § numbers the stage map cites. */
const SECTION_NUM: Record<GuiaPackSectionKey, number> = {
  brief: 1,
  sources: 2,
  gaps: 3,
  signoff: 4,
  "stage-map": 5,
};

/* ── Public references (cited in the pack footer) ─────────────────────── */

/** Public government guides the stage map reads against. Cited as references —
 *  Futuros is not certified by, endorsed by, or affiliated with either. */
export const GUIA_REFERENCES = [
  {
    id: "guia-brasil",
    title: "GuIA — Guia Unificado de Inteligência Artificial para o Setor Público",
    publisher:
      "Núcleo de Inteligência Artificial (NIA) / Secretaria de Governo Digital, MGI — Governo Federal do Brasil",
    year: 2026,
    url: "https://www.gov.br/governodigital/pt-br/infraestrutura-nacional-de-dados/inteligencia-artificial-1/publicacoes/guia-unificado-de-inteligencia-artificial-para-o-setor-publico-1",
  },
  {
    id: "cepal-guia-ia",
    title: "Guía de implementación de proyectos de inteligencia artificial en el sector público (LC/TS.2026/33)",
    publisher: "CEPAL — Comisión Económica para América Latina y el Caribe",
    year: 2026,
    url: "https://www.cepal.org/es/publicaciones/90149-guia-implementacion-proyectos-inteligencia-artificial-sector-publico-2026",
  },
] as const;

/* ── Input ────────────────────────────────────────────────────────────── */

export interface GuiaPackInput {
  /** The user's question, verbatim. */
  question: string;
  /** Assistant answer — may contain [[cite:id]] tokens and futuros:* fences. */
  answer: string;
  /** Session citation records (superset OK — only cited ones are included). */
  citations: ChatCitation[];
  /** Deterministic grounding check for this answer, when it ran. */
  verification?: SseVerifyEvent;
  /** Corpus-gap ticket filed for this answer, when the corpus came back empty. */
  gap?: SseGapEvent;
  /** The answer was cut short server-side (token/wall-clock ceiling). */
  truncated?: boolean;
  /** The user stopped the stream mid-answer. */
  stopped?: boolean;
  /** Stated purpose / intended use; rendered as a blank field when absent —
   *  the reviewer fills it, the platform never guesses it. */
  purpose?: string;
  /** Date stamp for the header (e.g. "2026-09-02"). Injected for purity. */
  generatedAt?: string;
}

/* ── Labels (ES / EN / PT) ────────────────────────────────────────────── */

export interface GuiaPackLabels {
  title: string;
  intro: string;
  generatedAt: string;
  briefTitle: string;
  questionLabel: string;
  answerLabel: string;
  purposeLabel: string;
  purposeHint: string;
  sourcesTitle: string;
  colRef: string;
  colSource: string;
  colTitle: string;
  colYear: string;
  colUrl: string;
  colOrigin: string;
  /** Origin-cell values: verified corpus vs. an outside-the-corpus web lookup.
   *  The blue/gold distinction is a documented invariant — a web fact is never
   *  presented at the same level as a corpus datum, exports included. */
  originCorpus: string;
  originWeb: string;
  /** Note under the appendix whenever any web-external row is present. */
  externalNote: string;
  /** Ref-column marker for sources cited only inside a chart. */
  vizOnlyRef: string;
  noSources: string;
  gapsTitle: string;
  verifPrefix: string;
  verifClaims: string;
  verifSources: string;
  verifValues: string;
  gapNoVerification: string;
  gapCorpusEmpty: string;
  gapUnverifiedIds: string;
  gapDroppedRefs: string;
  /** Chart-only cites with no session record — `stripViz` hides them from the
   *  prose ref pass, so they need their own declaration or they vanish. */
  gapDroppedVizRefs: string;
  gapUncitedFigures: string;
  /** Cited figures the value check could not match to any value recorded for
   *  their source. `confirmValues` is positive-only — it counts confirmations
   *  and skips the ambiguous — so this is a discrepancy to review, never a
   *  proven error. It still has to be a bullet: `values_checked` already
   *  required the source to carry values, and leaving the shortfall to the
   *  "N/M" ratio alone let a pack whose figure its own source contradicts
   *  print `gapsNone`. */
  gapUnconfirmedValues: string;
  gapFabricatedTerms: string;
  gapOrphans: string;
  gapContradictions: string;
  gapTruncated: string;
  gapStopped: string;
  gapsNone: string;
  signoffTitle: string;
  noAutoApprove: string;
  reviewerName: string;
  reviewerRole: string;
  dateField: string;
  decisionField: string;
  approve: string;
  revise: string;
  reject: string;
  rollbackField: string;
  monitoringField: string;
  stageMapTitle: string;
  /** Frames the mapping honestly: GuIA = 7 lifecycle etapas, CEPAL = 3 fases;
   *  the rows are cross-cutting checkpoints, not the guides' stage names. */
  stageMapNote: string;
  colStage: string;
  colSections: string;
  colHow: string;
  colAnchor: string;
  stageNames: Record<GuiaStageKey, string>;
  stageHow: Record<GuiaStageKey, string>;
  /** Where the theme actually lives in the cited guides (etapa/fase anchor). */
  stageAnchor: Record<GuiaStageKey, string>;
  referencesIntro: string;
  notCertified: string;
  footer: string;
}

export const GUIA_PACK_LABELS: Record<ChatLang, GuiaPackLabels> = {
  es: {
    title: "Pack de decisión",
    intro:
      "Artefacto de exportación para evaluación humana. Recoge una respuesta citada del asistente de Futuros con sus fuentes, sus vacíos declarados y un bloque de aprobación en blanco. **Futuros no aprueba decisiones: la decisión final es humana y queda registrada abajo.**",
    generatedAt: "Generado",
    briefTitle: "Consulta y respuesta citada",
    questionLabel: "Pregunta",
    answerLabel: "Respuesta (referencias numeradas)",
    purposeLabel: "Propósito / uso previsto",
    purposeHint: "(complete el uso previsto antes de adjuntar este pack a un expediente)",
    sourcesTitle: "Anexo de fuentes citadas",
    colRef: "Ref",
    colSource: "Fuente",
    colTitle: "Título",
    colYear: "Año",
    colUrl: "URL",
    colOrigin: "Origen",
    originCorpus: "corpus",
    originWeb: "web (externa)",
    externalNote:
      "Las filas marcadas **web (externa)** provienen de búsqueda web fuera del corpus verificado de Futuros. Un hecho de la web nunca se presenta al mismo nivel que un dato del corpus — verifíquelo antes de apoyar una decisión en él.",
    vizOnlyRef: "gráfico",
    noSources: "Esta respuesta no cita fuentes del corpus. Un pack sin fuentes no debe sustentar una decisión.",
    gapsTitle: "Qué NO está en el corpus (vacíos declarados)",
    verifPrefix: "Verificación automática de anclaje",
    verifClaims: "afirmaciones citadas trazables a una fuente recuperada",
    verifSources: "fuentes distintas",
    verifValues: "cifras verificadas contra el valor de su fuente",
    gapNoVerification:
      "La verificación automática de anclaje NO se ejecutó para esta respuesta (transmisión interrumpida o conversación restaurada) — este pack no puede declarar resultados de verificación.",
    gapCorpusEmpty: "Consultas al corpus sin resultados",
    gapUnverifiedIds: "Citas que ninguna herramienta devolvió (no verificables)",
    gapDroppedRefs:
      "Referencia(s) citadas en la respuesta sin registro de fuente en esta sesión — el marcador se retiró de la prosa exportada y la afirmación debe tratarse como no citada",
    gapDroppedVizRefs:
      "Fuente(s) citadas únicamente dentro de un gráfico y sin registro en esta sesión — no pueden listarse en el anexo, y las cifras que respaldan deben tratarse como no citadas",
    gapUncitedFigures: "cifra(s) sin fuente citada en la respuesta",
    gapUnconfirmedValues:
      "cifra(s) citadas que no coinciden con ningún valor registrado de su fuente — el chequeo solo cuenta coincidencias, así que esto señala una discrepancia a revisar, no un error probado",
    gapFabricatedTerms: "Términos de financiamiento que el corpus no puede sostener",
    gapOrphans: "referencia(s) en línea sin registro de fuente emitido",
    gapContradictions:
      "contradicción(es) entre fuentes mostradas en la respuesta — la comparación detallada vive en la conversación original y no se reproduce en este pack",
    gapTruncated: "Respuesta truncada por límite de tiempo o tokens — no tratar como análisis completo.",
    gapStopped: "Respuesta detenida por el usuario antes de completarse — no tratar como análisis completo.",
    gapsNone:
      "La verificación automática se ejecutó y no registró vacíos para esta respuesta. (La ausencia de registro no garantiza cobertura total del corpus.)",
    signoffTitle: "Aprobación humana (obligatoria)",
    noAutoApprove:
      "Futuros es un sistema de apoyo a la decisión: **ninguna salida se aprueba automáticamente**. Este bloque se emite en blanco y solo tiene valor con la firma de la persona responsable.",
    reviewerName: "Nombre de la persona revisora",
    reviewerRole: "Cargo / institución",
    dateField: "Fecha",
    decisionField: "Decisión",
    approve: "Aprobar",
    revise: "Revisar",
    reject: "Rechazar",
    rollbackField: "Plan de reversión (rollback)",
    monitoringField: "Plan de monitoreo",
    stageMapTitle: "Mapa de etapas GuIA / IA pública",
    stageMapNote:
      "El GuIA de Brasil organiza el ciclo de vida de un proyecto público de IA en **7 etapas** (Prospecção → Desativação); la guía de la CEPAL, en 3 fases (Explorar, Desarrollar, Entorno real). Las filas de abajo son los puntos de control transversales de esas guías a los que este pack aporta evidencia — no los nombres de sus etapas.",
    colStage: "Tema",
    colSections: "Sección del pack",
    colHow: "Cómo lo cubre este pack",
    colAnchor: "Dónde vive en las guías",
    stageNames: {
      impact: "Evaluación de impacto",
      "data-provenance": "Procedencia de los datos",
      transparency: "Transparencia",
      "human-oversight": "Supervisión humana",
      monitoring: "Monitoreo",
      rollback: "Reversibilidad (rollback)",
      accountability: "Rendición de cuentas",
    },
    stageHow: {
      impact: "La pregunta, la respuesta citada y el propósito declarado delimitan qué se decide y con qué evidencia.",
      "data-provenance": "Cada cifra remite a un registro de fuente con URL y año cuando existen.",
      transparency: "Respuesta, fuentes y vacíos viajan juntos en un artefacto adjuntable.",
      "human-oversight": "El bloque de aprobación exige nombre, cargo y decisión de una persona responsable.",
      monitoring: "El campo de plan de monitoreo obliga a definir el seguimiento antes de aprobar.",
      rollback: "El campo de plan de reversión obliga a definir cómo deshacer la medida.",
      accountability: "Los vacíos declarados y la firma dejan constancia de qué se sabía y quién decidió.",
    },
    stageAnchor: {
      impact: "GuIA etapas 1–2 (AIE — Avaliação de Impacto Ético)",
      "data-provenance": "GuIA etapa 2 (evaluación de datos) · CEPAL fase I (mapeo de datos)",
      transparency: "GuIA: principio transversal + documentación para auditoría",
      "human-oversight": "GuIA: principio de supervisão humana (transversal)",
      monitoring: "GuIA etapa 6 (Sustentação) · CEPAL fase III (monitoreo y drift)",
      rollback: "GuIA etapa 4: plan de rollback probado como requisito de salida",
      accountability: "GuIA: responsabilização + registro auditable (RACI)",
    },
    referencesIntro: "Referencias (guías públicas)",
    notCertified:
      "El mapa es una lectura temática de apoyo: Futuros **no** está certificado ni avalado por GuIA, CEPAL ni ninguna otra guía citada, y este pack no sustituye la evaluación de impacto algorítmico que exija la normativa aplicable.",
    footer:
      "Generado por Futuros — plataforma de inteligencia con fuentes trazables. La trazabilidad de ESTA respuesta se declara en las secciones 2 y 3.",
  },
  en: {
    title: "Decision pack",
    intro:
      "Export artifact for human review. It carries one cited answer from the Futuros assistant with its sources, its declared gaps and a blank sign-off block. **Futuros does not approve decisions: the final decision is human and is recorded below.**",
    generatedAt: "Generated",
    briefTitle: "Question and cited answer",
    questionLabel: "Question",
    answerLabel: "Answer (numbered references)",
    purposeLabel: "Purpose / intended use",
    purposeHint: "(state the intended use before attaching this pack to a case file)",
    sourcesTitle: "Cited-sources appendix",
    colRef: "Ref",
    colSource: "Source",
    colTitle: "Title",
    colYear: "Year",
    colUrl: "URL",
    colOrigin: "Origin",
    originCorpus: "corpus",
    originWeb: "web (external)",
    externalNote:
      "Rows marked **web (external)** come from web search outside Futuros's verified corpus. A web fact is never presented at the same level as a corpus datum — verify it before resting a decision on it.",
    vizOnlyRef: "chart",
    noSources: "This answer cites no corpus sources. A pack without sources must not support a decision.",
    gapsTitle: "What is NOT in the corpus (declared gaps)",
    verifPrefix: "Automatic grounding check",
    verifClaims: "cited claims traceable to a retrieved source",
    verifSources: "distinct sources",
    verifValues: "figures verified against their source value",
    gapNoVerification:
      "The automatic grounding check did NOT run for this answer (interrupted stream or restored conversation) — this pack cannot declare verification results.",
    gapCorpusEmpty: "Corpus queries that returned nothing",
    gapUnverifiedIds: "Citations no tool returned (unverifiable)",
    gapDroppedRefs:
      "Reference(s) cited in the answer with no source record in this session — the marker was removed from the exported prose and the claim must be treated as uncited",
    gapDroppedVizRefs:
      "Source(s) cited only inside a chart with no record in this session — they cannot be listed in the appendix, and the figures they back must be treated as uncited",
    gapUncitedFigures: "figure(s) without a cited source in the answer",
    gapUnconfirmedValues:
      "cited figure(s) matching no value recorded for their source — the check only counts matches, so this flags a discrepancy to review, not a proven error",
    gapFabricatedTerms: "Financing terms the corpus cannot hold",
    gapOrphans: "inline reference(s) with no emitted source record",
    gapContradictions:
      "contradiction(s) between sources surfaced in the answer — the detailed comparison lives in the original conversation and is not reproduced in this pack",
    gapTruncated: "Answer truncated by a time or token ceiling — do not treat as a complete analysis.",
    gapStopped: "Answer stopped by the user before completion — do not treat as a complete analysis.",
    gapsNone:
      "The automatic check ran and recorded no gaps for this answer. (Absence of a record does not guarantee full corpus coverage.)",
    signoffTitle: "Human sign-off (required)",
    noAutoApprove:
      "Futuros is a decision-support system: **no output is auto-approved**. This block is issued blank and only carries weight with the responsible person's signature.",
    reviewerName: "Reviewer name",
    reviewerRole: "Role / institution",
    dateField: "Date",
    decisionField: "Decision",
    approve: "Approve",
    revise: "Revise",
    reject: "Reject",
    rollbackField: "Rollback plan",
    monitoringField: "Monitoring plan",
    stageMapTitle: "GuIA / public-AI stage map",
    stageMapNote:
      "Brazil's GuIA organizes the public-AI project lifecycle in **7 stages** (Prospecção → Desativação); CEPAL's guide, in 3 phases (Explore, Develop, Real environment). The rows below are those guides' cross-cutting checkpoints that this pack feeds evidence into — not their stage names.",
    colStage: "Theme",
    colSections: "Pack section",
    colHow: "How this pack covers it",
    colAnchor: "Where it lives in the guides",
    stageNames: {
      impact: "Impact assessment",
      "data-provenance": "Data provenance",
      transparency: "Transparency",
      "human-oversight": "Human oversight",
      monitoring: "Monitoring",
      rollback: "Reversibility (rollback)",
      accountability: "Accountability",
    },
    stageHow: {
      impact: "The question, the cited answer and the stated purpose bound what is being decided and on what evidence.",
      "data-provenance": "Every figure traces to a source record with URL and year where present.",
      transparency: "Answer, sources and gaps travel together in one attachable artifact.",
      "human-oversight": "The sign-off block requires a responsible person's name, role and decision.",
      monitoring: "The monitoring-plan field forces follow-up to be defined before approval.",
      rollback: "The rollback-plan field forces an undo path to be defined.",
      accountability: "Declared gaps plus the signature record what was known and who decided.",
    },
    stageAnchor: {
      impact: "GuIA stages 1–2 (AIE — ethical-impact assessment)",
      "data-provenance": "GuIA stage 2 (data assessment) · CEPAL phase I (data mapping)",
      transparency: "GuIA: cross-cutting principle + audit documentation",
      "human-oversight": "GuIA: human-oversight principle (cross-cutting)",
      monitoring: "GuIA stage 6 (Sustentação) · CEPAL phase III (monitoring and drift)",
      rollback: "GuIA stage 4: tested rollback plan as an exit gate",
      accountability: "GuIA: accountability principle + auditable record (RACI)",
    },
    referencesIntro: "References (public guides)",
    notCertified:
      "The map is a thematic reading aid: Futuros is **not** certified or endorsed by GuIA, CEPAL or any cited guide, and this pack does not replace whatever algorithmic impact assessment applicable regulation requires.",
    footer:
      "Generated by Futuros — intelligence platform with traceable sources. THIS answer's traceability is declared in sections 2 and 3.",
  },
  pt: {
    title: "Pacote de decisão",
    intro:
      "Artefato de exportação para avaliação humana. Reúne uma resposta citada do assistente Futuros com suas fontes, suas lacunas declaradas e um bloco de aprovação em branco. **O Futuros não aprova decisões: a decisão final é humana e fica registrada abaixo.**",
    generatedAt: "Gerado",
    briefTitle: "Consulta e resposta citada",
    questionLabel: "Pergunta",
    answerLabel: "Resposta (referências numeradas)",
    purposeLabel: "Propósito / uso previsto",
    purposeHint: "(preencha o uso previsto antes de anexar este pacote a um processo)",
    sourcesTitle: "Anexo de fontes citadas",
    colRef: "Ref",
    colSource: "Fonte",
    colTitle: "Título",
    colYear: "Ano",
    colUrl: "URL",
    colOrigin: "Origem",
    originCorpus: "corpus",
    originWeb: "web (externa)",
    externalNote:
      "As linhas marcadas **web (externa)** vêm de busca na web fora do corpus verificado do Futuros. Um fato da web nunca é apresentado no mesmo nível que um dado do corpus — verifique-o antes de apoiar uma decisão nele.",
    vizOnlyRef: "gráfico",
    noSources: "Esta resposta não cita fontes do corpus. Um pacote sem fontes não deve sustentar uma decisão.",
    gapsTitle: "O que NÃO está no corpus (lacunas declaradas)",
    verifPrefix: "Verificação automática de ancoragem",
    verifClaims: "afirmações citadas rastreáveis a uma fonte recuperada",
    verifSources: "fontes distintas",
    verifValues: "números verificados contra o valor da fonte",
    gapNoVerification:
      "A verificação automática de ancoragem NÃO foi executada para esta resposta (transmissão interrompida ou conversa restaurada) — este pacote não pode declarar resultados de verificação.",
    gapCorpusEmpty: "Consultas ao corpus sem resultados",
    gapUnverifiedIds: "Citações que nenhuma ferramenta retornou (não verificáveis)",
    gapDroppedRefs:
      "Referência(s) citadas na resposta sem registro de fonte nesta sessão — o marcador foi retirado da prosa exportada e a afirmação deve ser tratada como não citada",
    gapDroppedVizRefs:
      "Fonte(s) citadas apenas dentro de um gráfico e sem registro nesta sessão — não podem ser listadas no anexo, e os números que sustentam devem ser tratados como não citados",
    gapUncitedFigures: "número(s) sem fonte citada na resposta",
    gapUnconfirmedValues:
      "número(s) citados que não coincidem com nenhum valor registrado de sua fonte — a verificação só conta coincidências, então isto sinaliza uma discrepância a revisar, não um erro comprovado",
    gapFabricatedTerms: "Termos de financiamento que o corpus não pode sustentar",
    gapOrphans: "referência(s) inline sem registro de fonte emitido",
    gapContradictions:
      "contradição(ões) entre fontes exibidas na resposta — a comparação detalhada vive na conversa original e não é reproduzida neste pacote",
    gapTruncated: "Resposta truncada por limite de tempo ou tokens — não tratar como análise completa.",
    gapStopped: "Resposta interrompida pelo usuário antes de concluir — não tratar como análise completa.",
    gapsNone:
      "A verificação automática foi executada e não registrou lacunas para esta resposta. (A ausência de registro não garante cobertura total do corpus.)",
    signoffTitle: "Aprovação humana (obrigatória)",
    noAutoApprove:
      "O Futuros é um sistema de apoio à decisão: **nenhuma saída é aprovada automaticamente**. Este bloco é emitido em branco e só tem valor com a assinatura da pessoa responsável.",
    reviewerName: "Nome da pessoa revisora",
    reviewerRole: "Cargo / instituição",
    dateField: "Data",
    decisionField: "Decisão",
    approve: "Aprovar",
    revise: "Revisar",
    reject: "Rejeitar",
    rollbackField: "Plano de reversão (rollback)",
    monitoringField: "Plano de monitoramento",
    stageMapTitle: "Mapa de etapas GuIA / IA pública",
    stageMapNote:
      "O GuIA do Brasil organiza o ciclo de vida de um projeto público de IA em **7 etapas** (Prospecção → Desativação); o guia da CEPAL, em 3 fases (Explorar, Desenvolver, Ambiente real). As linhas abaixo são os pontos de controle transversais dessas guias para os quais este pacote fornece evidência — não os nomes de suas etapas.",
    colStage: "Tema",
    colSections: "Seção do pacote",
    colHow: "Como este pacote cobre",
    colAnchor: "Onde vive nos guias",
    stageNames: {
      impact: "Avaliação de impacto",
      "data-provenance": "Procedência dos dados",
      transparency: "Transparência",
      "human-oversight": "Supervisão humana",
      monitoring: "Monitoramento",
      rollback: "Reversibilidade (rollback)",
      accountability: "Prestação de contas",
    },
    stageHow: {
      impact: "A pergunta, a resposta citada e o propósito declarado delimitam o que se decide e com que evidência.",
      "data-provenance": "Cada número remete a um registro de fonte com URL e ano quando existem.",
      transparency: "Resposta, fontes e lacunas viajam juntas em um artefato anexável.",
      "human-oversight": "O bloco de aprovação exige nome, cargo e decisão de uma pessoa responsável.",
      monitoring: "O campo de plano de monitoramento obriga a definir o acompanhamento antes de aprovar.",
      rollback: "O campo de plano de reversão obriga a definir como desfazer a medida.",
      accountability: "As lacunas declaradas e a assinatura registram o que se sabia e quem decidiu.",
    },
    stageAnchor: {
      impact: "GuIA etapas 1–2 (AIE — Avaliação de Impacto Ético)",
      "data-provenance": "GuIA etapa 2 (avaliação de dados) · CEPAL fase I (mapeamento de dados)",
      transparency: "GuIA: princípio transversal + documentação para auditoria",
      "human-oversight": "GuIA: princípio de supervisão humana (transversal)",
      monitoring: "GuIA etapa 6 (Sustentação) · CEPAL fase III (monitoramento e drift)",
      rollback: "GuIA etapa 4: plano de rollback testado como requisito de saída",
      accountability: "GuIA: responsabilização + registro auditável (RACI)",
    },
    referencesIntro: "Referências (guias públicos)",
    notCertified:
      "O mapa é uma leitura temática de apoio: o Futuros **não** é certificado nem endossado pelo GuIA, pela CEPAL ou por qualquer guia citado, e este pacote não substitui a avaliação de impacto algorítmico exigida pela regulação aplicável.",
    footer:
      "Gerado pelo Futuros — plataforma de inteligência com fontes rastreáveis. A rastreabilidade DESTA resposta está declarada nas seções 2 e 3.",
  },
};

/* ── Builder ──────────────────────────────────────────────────────────── */

const BLANK = "______________________________";
const BLANK_SHORT = "____________";

/** Escape a value for a Markdown table cell. */
function cell(v: string | number | undefined): string {
  if (v == null || v === "") return "—";
  return String(v).replace(/\|/g, "\\|").replace(/\r?\n+/g, " ").trim();
}

/** The declared-gap bullets — strictly from data already on the turn, plus
 *  what the export itself had to remove (`dropped` prose cite markers and
 *  `droppedViz` chart cites, both lacking a session source record). A missing
 *  verify event is itself declared: "no check ran" is not "no gaps found".
 *  Returning at least one bullet whenever `input.verification` is absent is
 *  what keeps `gapsNone` ("the check ran and recorded nothing") truthful. */
function gapBullets(
  input: GuiaPackInput,
  l: GuiaPackLabels,
  dropped: string[],
  droppedViz: string[],
): string[] {
  const out: string[] = [];
  const v = input.verification;
  if (!v) out.push(l.gapNoVerification);
  if (input.gap?.empty?.length) {
    const scope = [input.gap.country, input.gap.pillar].filter(Boolean).join(" · ");
    out.push(`${l.gapCorpusEmpty}${scope ? ` (${scope})` : ""}: \`${input.gap.empty.join("`, `")}\``);
  }
  if (v?.unverified_ids?.length) out.push(`${l.gapUnverifiedIds}: \`${v.unverified_ids.join("`, `")}\``);
  if (dropped.length) out.push(`${l.gapDroppedRefs}: \`${dropped.join("`, `")}\``);
  if (droppedViz.length) out.push(`${l.gapDroppedVizRefs}: \`${droppedViz.join("`, `")}\``);
  if (v && v.uncited_figures > 0) out.push(`${v.uncited_figures} ${l.gapUncitedFigures}`);
  // A figure whose own cited source records a different number is worse than an
  // uncited one, yet it fired nothing: traceability stays clean (the id IS
  // valid), so with every other channel quiet the pack printed `gapsNone` over
  // a verifLine reading "2/3". Declare the shortfall itself.
  if (v && v.values_checked > v.values_confirmed) {
    out.push(`${v.values_checked - v.values_confirmed} ${l.gapUnconfirmedValues}`);
  }
  if (v?.fabricated_terms?.length) out.push(`${l.gapFabricatedTerms}: ${v.fabricated_terms.join("; ")}`);
  if (v?.citation_orphans) out.push(`${v.citation_orphans} ${l.gapOrphans}`);
  if (v && v.contradictions > 0) out.push(`${v.contradictions} ${l.gapContradictions}`);
  if (input.truncated) out.push(l.gapTruncated);
  if (input.stopped) out.push(l.gapStopped);
  return out;
}

/** Outside-the-verified-corpus citation (web_search / fetch_url result). The
 *  server marks these `external` and namespaces their ids `web-…` (the wire
 *  contract in server/chat/types.ts; same predicate as the UI's
 *  isExternalCitationId, restated so this builder stays dependency-free). */
function isExternal(c: ChatCitation): boolean {
  return c.external === true || c.id.startsWith("web-");
}

/** One-line summary of the deterministic grounding check, when it ran. */
function verifLine(v: SseVerifyEvent, l: GuiaPackLabels): string {
  const parts = [`${v.traceable}/${v.claims} ${l.verifClaims}`, `${v.sources} ${l.verifSources}`];
  if (v.values_checked > 0) parts.push(`${v.values_confirmed}/${v.values_checked} ${l.verifValues}`);
  return `${l.verifPrefix}: ${parts.join(" · ")}.`;
}

/**
 * Build the full decision pack as Markdown a speechwriter can paste into Word.
 * Pure: same input, same output — the date stamp is injected by the caller.
 */
export function toGuiaPack(input: GuiaPackInput, lang: ChatLang = "es"): string {
  const l = GUIA_PACK_LABELS[lang];
  const { prose, used, dropped } = numberCitedRefs(input.answer, input.citations);
  // Sources cited only inside a chart carry no prose ref number but are real
  // backing evidence — listed after the numbered rows, marked as chart-cited.
  const byId = new Map(input.citations.map((c) => [c.id, c]));
  const cited = citedIds(input.answer);
  const vizOnly = cited
    .filter((id) => byId.has(id) && !used.some((u) => u.id === id))
    .map((id) => byId.get(id)!);
  // A chart cite with no session record reaches neither list: `numberCitedRefs`
  // strips the fence before scanning, so it never lands in `dropped`, and
  // `vizOnly` needs a record to render a row. Left here it would disappear in
  // silence — the pack would show a chart-backed answer and declare no gap.
  const droppedViz = cited.filter((id) => !byId.has(id) && !dropped.includes(id));

  const md: string[] = [];
  md.push(`# ${l.title} — Futuros`);
  const meta: string[] = [];
  if (input.generatedAt) meta.push(`${l.generatedAt}: ${input.generatedAt}`);
  if (meta.length) md.push(meta.join(" · "));
  md.push(l.intro);

  // §1 — question → cited answer → purpose
  md.push(`## ${SECTION_NUM.brief} · ${l.briefTitle}`);
  md.push(`**${l.questionLabel}:** ${input.question.trim()}`);
  md.push(`**${l.answerLabel}:**\n\n${prose}`);
  md.push(`**${l.purposeLabel}:** ${input.purpose?.trim() || BLANK}\n\n_${l.purposeHint}_`);

  // §2 — cited-sources appendix (only what the answer actually cites), with
  // corpus provenance and web lookups kept visibly apart (documented invariant)
  md.push(`## ${SECTION_NUM.sources} · ${l.sourcesTitle}`);
  if (used.length || vizOnly.length) {
    const origin = (c: ChatCitation) => (isExternal(c) ? `**${l.originWeb}**` : l.originCorpus);
    const row = (ref: string, c: ChatCitation) =>
      `| ${ref} | ${cell(c.source)} | ${origin(c)} | ${cell(c.title)} | ${cell(c.year)} | ${cell(c.url)} |`;
    const rows = [
      `| ${l.colRef} | ${l.colSource} | ${l.colOrigin} | ${l.colTitle} | ${l.colYear} | ${l.colUrl} |`,
      "|---|---|---|---|---|---|",
      ...used.map((c, i) => row(`[${i + 1}]`, c)),
      ...vizOnly.map((c) => row(l.vizOnlyRef, c)),
    ];
    md.push(rows.join("\n"));
    if ([...used, ...vizOnly].some(isExternal)) md.push(l.externalNote);
  } else {
    md.push(l.noSources);
  }

  // §3 — declared gaps: only what the turn's own checks recorded
  md.push(`## ${SECTION_NUM.gaps} · ${l.gapsTitle}`);
  if (input.verification) md.push(verifLine(input.verification, l));
  const gaps = gapBullets(input, l, dropped, droppedViz);
  md.push(gaps.length ? gaps.map((g) => `- ${g}`).join("\n") : l.gapsNone);

  // §4 — human sign-off, blank by construction
  md.push(`## ${SECTION_NUM.signoff} · ${l.signoffTitle}`);
  md.push(l.noAutoApprove);
  md.push(
    [
      `- ${l.reviewerName}: ${BLANK}`,
      `- ${l.reviewerRole}: ${BLANK}`,
      `- ${l.dateField}: ${BLANK_SHORT}`,
      `- ${l.decisionField}: ☐ ${l.approve}   ☐ ${l.revise}   ☐ ${l.reject}`,
      `- ${l.rollbackField}: ${BLANK}`,
      `- ${l.monitoringField}: ${BLANK}`,
    ].join("\n"),
  );

  // §5 — stage map + references
  md.push(`## ${SECTION_NUM["stage-map"]} · ${l.stageMapTitle}`);
  md.push(l.stageMapNote);
  md.push(
    [
      `| ${l.colStage} | ${l.colSections} | ${l.colHow} | ${l.colAnchor} |`,
      "|---|---|---|---|",
      ...GUIA_STAGE_MAP.map((e) => {
        const secs = e.sections.map((s) => `§${SECTION_NUM[s]}`).join(", ");
        return `| ${l.stageNames[e.stage]} | ${secs} | ${l.stageHow[e.stage]} | ${l.stageAnchor[e.stage]} |`;
      }),
    ].join("\n"),
  );
  md.push(
    `**${l.referencesIntro}:**\n${GUIA_REFERENCES.map((r) => `- ${r.title} — ${r.publisher}, ${r.year}. ${r.url}`).join("\n")}`,
  );
  md.push(l.notCertified);

  md.push(`---\n\n_${l.footer}_`);
  return md.join("\n\n");
}
