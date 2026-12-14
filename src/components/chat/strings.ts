// Feature-local i18n for the chat panel. Kept here (not in the shared i18n
// JSON dicts) so the chat feature stays self-contained and doesn't collide
// with other edits to src/i18n/*. Three languages, matching the app.

import type { Lang } from "@/i18n/I18nProvider";
import type { ConfidenceFactorCode, ConfidenceLevel } from "./confidence";

interface ChatStrings {
  launch: string;
  title: string;
  subtitle: string;
  placeholder: string;
  send: string;
  stop: string;
  clear: string;
  /** Header link to the /chat history page. */
  history: string;
  thinking: string;
  consulting: string;
  /** Shown while tools run and the model's private reasoning is in flight. */
  preparing: string;
  emptyHint: string;
  tagline: string;
  groundedNote: string;
  tracedLabel: string;
  starters: string;
  disclaimer: string;
  errorGeneric: string;
  errorRate: string;
  errorConfig: string;
  /** Provider reachable but returned a failure we can't sub-classify. */
  errorUpstream: string;
  /** 401/403 — the inference provider rejected the credential (platform-side). */
  errorUpstreamAuth: string;
  /** 402 — the inference provider ran out of credit/quota (platform-side). */
  errorUpstreamCredits: string;
  /** 5xx / connection / timeout — provider transiently unavailable; retry is OK. */
  errorUpstreamDown: string;
  // answer actions + footer
  sourcesLabel: string;
  /** Sources-list label for a cited reference that resolves to no record —
   *  exports keep it visible as [?] instead of erasing the marker. */
  unverifiedRef: string;
  followupsLabel: string;
  copy: string;
  copied: string;
  /** Flash after a file download (CSV/XLSX) — distinct from clipboard "copied". */
  downloaded: string;
  /** Flash when a clipboard write failed (permissions, insecure context). */
  copyFailed: string;
  /** Flash when a file export failed (e.g. the xlsx chunk could not load). */
  exportFailed: string;
  briefing: string;
  csv: string;
  xlsx: string;
  /** GuIA/AIE decision-pack download — the Markdown procurement artifact. */
  pack: string;
  colSource: string;
  colTitle: string;
  colYear: string;
  colUrl: string;
  share: string;
  shareConvo: string;
  linkCopied: string;
  /** Flash when the share link had to drop older turns to fit the URL cap. */
  linkCopiedPartial: string;
  /** Flash when the conversation cannot be shared even after dropping turns. */
  shareTooLong: string;
  retry: string;
  helpful: string;
  notHelpful: string;
  // briefing transcript labels
  briefingYou: string;
  briefingAssistant: string;
  scrollToBottom: string;
  // grounding-verification badge
  claimsTraceable: string;
  claimsUnverified: string;
  revisedForAccuracy: string;
  // "show the working" trace
  corpusQueries: string;
  // Deep Briefing mode
  briefingMode: string;
  briefingHint: string;
  // corpus-breadth signal + contradiction surface
  verifiedCorpus: string;
  countriesWord: string;
  parametersWord: string;
  everyFigureCited: string;
  sourceContradictions: string;
  // source scope
  corpusOnlyLabel: string;
  corpusOnlyHint: string;
  /** Aria/title for the OpenRouter answer-model picker next to Send. */
  modelSelector: string;
  // value-level verification
  valuesMatchSource: string;
  // evidence-recency signal
  sourceVintage: string;
  // calibrated-confidence chip
  confidenceLabel: string;
  confidenceLevels: Record<ConfidenceLevel, string>;
  confidenceFactors: Record<ConfidenceFactorCode, string>;
  // figure-coverage stat chip: "X/Y cifras con fuente"
  figuresWithSource: string;
  // neutral count of material figures with no citation (fallback when the
  // coverage ratio is meaningless because nothing is cited)
  uncitedFigures: string;
  // sovereign-inference badge — inference ran on an in-region host
  sovereignMode: string;
  // proactive "cómo mejorar" pilots closing
  pilotsLead: string;
  designEstimate: string;
  pilotsExploreAll: string;
  // truncation / stop / empty / mid-revision / refusal affordances
  /** Muted "respuesta truncada · reintentar" affordance below a cut-short answer. */
  truncatedAnswer: string;
  /** Same disclosure without the retry verb, for older turns where retrying
   *  would re-ask the wrong (latest) question. */
  truncatedAnswerNote: string;
  /** Chip shown while a streamed draft is being re-checked for accuracy. */
  verifying: string;
  /** Muted note when the user stopped the stream mid-answer. */
  stoppedAnswer: string;
  /** In-answer marker for an unclosed viz/pilots/clarify block on the final render. */
  truncatedContent: string;
  /** Honest fallback when a completed turn has no content and no error. */
  emptyAnswer: string;
  /** Model declined the request (content refusal) — no retry offered. */
  errorDeclined: string;
  /** Inline notice when a chart failed to render (error-boundary fallback). */
  vizError: string;
  /** Screen-reader announcement when a streamed answer completes. */
  answerReady: string;

  /* ── clarifying / specifying questions ──────────────────────── */
  /** Header of the interactive clarify step. */
  clarifyTitle: string;
  /** Placeholder for an option-less (specifying) question. */
  clarifyFreeText: string;
  /** Label above the free-text alternative when chips are shown. */
  clarifyOwnAnswer: string;
  /** Submits the collected answers as the next turn. */
  clarifyContinue: string;

  /* ── map view ───────────────────────────────────────────────── */
  vizViewBars: string;
  vizViewMap: string;
  /** Tooltip/aria on the view switch. */
  vizViewSwitch: string;
  /** Hint under a map/bar chart: clicking an entity asks about it. */
  vizClickToAsk: string;
  /** Template for the question a click sends. {entity} {topic} */
  vizAskAbout: string;
  /** Shown when the map has no renderable geometry yet. */
  vizMapUnavailable: string;
  /** Legend caption for the choropleth's low→high ramp. */
  vizMapScale: string;
  /** Muted note that only N of the chart's entities are on the map. */
  vizMapCoverage: string;

  /* ── the law/article snapshot ───────────────────────────────── */
  lawsTitle: string;
  lawArticles: string;
  lawNoArticles: string;
  lawOfficialSource: string;
  lawStatus: string;
  lawAuthority: string;
  lawEnacted: string;
  lawClose: string;
  lawOpen: string;
  /** Attribution line under reproduced article text. */
  lawTextSource: string;

  /* ── news & social signal ───────────────────────────────────── */
  newsTitle: string;
  /** The honest marking: latest news, not verified data. */
  newsCaveat: string;

  /* ── cited people ───────────────────────────────────────────── */
  peopleTitle: string;
  peopleProfile: string;

  /* ── data-gap backlog ───────────────────────────────────────── */
  gapChip: string;
  gapChipHint: string;
  /** Appended when the ticket only lives in this instance's memory. */
  gapNotPersisted: string;

  /* ── scroll-aware starters ───────────────────────────────────── */
  /** Label above the starter shown on the launcher pill. */
  suggestedForSection: string;
  askThis: string;
}

export const CHAT_STRINGS: Record<Lang, ChatStrings> = {
  es: {
    launch: "Pregúntale a los datos",
    title: "Pregúntale a los datos",
    subtitle: "Respuestas citadas sobre 25 países y 10 ejes",
    placeholder: "Pregunta sobre un indicador, país o norma…",
    send: "Enviar",
    stop: "Detener",
    clear: "Limpiar",
    history: "Historial",
    thinking: "Pensando…",
    consulting: "Consultando datos",
    preparing: "Verificando datos y preparando respuesta…",
    emptyHint: "Pregunta sobre indicadores, regulación de IA, personas que deciden, casos, cómputo, pilotos o noticias.",
    tagline: "El copiloto de datos citado para la transición de IA y tecnología de frontera en América Latina.",
    groundedNote: "Cada cifra enlaza a su fuente exacta: verificable, no generada.",
    tracedLabel: "Trazable",
    starters: "Para empezar",
    disclaimer: "Respuestas generadas a partir de los datos de Futuros. Toda cifra enlaza a su fuente.",
    errorGeneric: "No pude completar la respuesta. Inténtalo de nuevo.",
    errorRate: "Demasiadas consultas. Espera un momento.",
    errorConfig: "El asistente no está configurado en este despliegue.",
    errorUpstream: "El proveedor de inferencia no devolvió respuesta. Reintenta en un momento.",
    errorUpstreamAuth: "El proveedor de inferencia rechazó la credencial (clave inválida o vencida). Es un problema de configuración de la plataforma, no de tu consulta; ya estamos al tanto.",
    errorUpstreamCredits: "El proveedor de inferencia alcanzó su límite de gasto (crédito agotado). Es un problema nuestro, no de tu consulta; reintenta más tarde.",
    errorUpstreamDown: "El proveedor de inferencia no está disponible en este momento. Reintenta en unos instantes.",
    sourcesLabel: "Fuentes",
    unverifiedRef: "Referencia sin verificar",
    followupsLabel: "Seguir explorando",
    copy: "Copiar",
    copied: "Copiado",
    downloaded: "Descargado",
    copyFailed: "No se pudo copiar",
    exportFailed: "No se pudo exportar",
    briefing: "Como briefing",
    csv: "Fuentes CSV",
    xlsx: "Excel",
    pack: "Paquete de decisión",
    colSource: "Fuente",
    colTitle: "Título",
    colYear: "Año",
    colUrl: "URL",
    share: "Compartir",
    shareConvo: "Compartir conversación",
    linkCopied: "Enlace copiado",
    linkCopiedPartial: "Enlace copiado (solo los turnos recientes)",
    shareTooLong: "La conversación es demasiado larga para compartir",
    retry: "Reintentar",
    helpful: "Útil",
    notHelpful: "No útil",
    briefingYou: "Pregunta",
    briefingAssistant: "Futuros",
    scrollToBottom: "Ir al final",
    claimsTraceable: "afirmaciones con fuente verificable",
    claimsUnverified: "sin verificar",
    revisedForAccuracy: "revisado para reforzar el respaldo de las fuentes",
    corpusQueries: "consultas al corpus",
    briefingMode: "Briefing",
    briefingHint: "Generar un informe estructurado y citado (situación, tendencia, pares, calidad de datos)",
    verifiedCorpus: "Corpus verificado",
    countriesWord: "países",
    parametersWord: "ejes",
    everyFigureCited: "cada cifra citada y trazable a su fuente",
    sourceContradictions: "contradicciones de fuentes",
    corpusOnlyLabel: "Solo corpus",
    corpusOnlyHint: "Responder solo desde el corpus verificado (sin búsqueda web)",
    modelSelector: "Modelo de respuesta",
    valuesMatchSource: "cifras coinciden con el valor de su fuente",
    sourceVintage: "Vigencia de fuentes:",
    confidenceLabel: "Confianza",
    sovereignMode: "Modo soberano · los datos permanecen en la región",
    confidenceLevels: { alta: "Alta", media: "Media", baja: "Baja" },
    confidenceFactors: {
      "all-traceable": "todas las afirmaciones citadas trazan a su fuente",
      "unverified-citations": "cita una fuente que ninguna consulta devolvió",
      "values-confirmed": "los valores citados coinciden con la fuente",
      "values-mismatch": "hay valores que no coinciden con su fuente",
      "values-unconfirmed": "algunos valores no se pudieron confirmar",
      "multi-source": "se apoya en varias fuentes",
      "single-source": "se apoya en una sola fuente",
      "no-grounding": "sin respaldo trazable",
      "uncited-figures": "incluye cifras sin cita",
      "recent-sources": "fuentes recientes",
      "aging-sources": "fuentes con antigüedad",
      "not-verified": "sin verificación automática de respaldo",
    },
    figuresWithSource: "cifras con fuente",
    uncitedFigures: "cifras sin cita directa",
    pilotsLead: "Cómo mejorar · pilotos relacionados",
    designEstimate: "estimación de diseño",
    pilotsExploreAll: "Todos los pilotos →",
    truncatedAnswer: "respuesta truncada · reintentar",
    truncatedAnswerNote: "respuesta truncada",
    verifying: "verificando exactitud…",
    stoppedAnswer: "detenido · incompleto",
    truncatedContent: "contenido truncado",
    emptyAnswer: "No pude completar la respuesta. Reintenta.",
    errorDeclined: "No puedo ayudar con esa solicitud.",
    vizError: "No se pudo mostrar esta visualización. Las cifras y sus fuentes siguen en el texto.",
    answerReady: "Respuesta lista",
    clarifyTitle: "Antes de responder",
    clarifyFreeText: "Escribe el alcance (ej.: solo la frontera norte)",
    clarifyOwnAnswer: "O escribe tu respuesta",
    clarifyContinue: "Continuar",
    vizViewBars: "Barras",
    vizViewMap: "Mapa",
    vizViewSwitch: "Cambiar entre barras y mapa",
    vizClickToAsk: "Toca un país para preguntar por él",
    vizAskAbout: "Profundiza en {entity}: {topic}",
    vizMapUnavailable: "El mapa no está disponible en este momento; las cifras siguen en la tabla.",
    vizMapScale: "menor → mayor",
    vizMapCoverage: "{shown} de {total} en el mapa",
    lawsTitle: "Marco legal citado",
    lawArticles: "Artículos",
    lawNoArticles: "La fuente publica el instrumento, no su articulado. No inferimos números de artículo.",
    lawOfficialSource: "Fuente oficial",
    lawStatus: "Estado",
    lawAuthority: "Autoridad",
    lawEnacted: "Sanción",
    lawClose: "Cerrar",
    lawOpen: "Ver la norma",
    lawTextSource: "Texto reproducido de la fuente, con atribución.",
    newsTitle: "Últimas noticias y señal social",
    newsCaveat: "Últimas noticias, no datos verificados: son señales de prensa y de conversación pública, sin la trazabilidad de los indicadores citados.",
    peopleTitle: "Quiénes deciden (perfiles citados)",
    peopleProfile: "Ver perfil",
    gapChip: "Registramos este vacío de datos",
    gapChipHint: "Abrir el registro público de datos que faltan",
    gapNotPersisted: "solo en esta sesión",
    suggestedForSection: "Sobre lo que estás viendo",
    askThis: "Preguntar esto",
  },
  en: {
    launch: "Ask the data",
    title: "Ask the data",
    subtitle: "Cited answers across 25 countries and 10 axes",
    placeholder: "Ask about an indicator, country, or law…",
    send: "Send",
    stop: "Stop",
    clear: "Clear",
    history: "History",
    thinking: "Thinking…",
    consulting: "Querying data",
    preparing: "Verifying data and preparing your answer…",
    emptyHint: "Ask about indicators, AI regulation, decision-makers, case studies, compute, pilots, or news.",
    tagline: "The cited data copilot for Latin America's AI & frontier-tech transition.",
    groundedNote: "Every figure links to its exact source: verifiable, not generated.",
    tracedLabel: "Traceable",
    starters: "To get started",
    disclaimer: "Answers generated from Futuros data. Every figure links to its source.",
    errorGeneric: "I couldn't complete the answer. Try again.",
    errorRate: "Too many requests. Give it a moment.",
    errorConfig: "The assistant is not configured on this deployment.",
    errorUpstream: "The inference provider returned no answer. Try again in a moment.",
    errorUpstreamAuth: "The inference provider rejected the credential (invalid or expired key). This is a platform configuration issue, not your query; we're on it.",
    errorUpstreamCredits: "The inference provider hit its spending limit (credit exhausted). This is on us, not your query; please try again later.",
    errorUpstreamDown: "The inference provider is temporarily unavailable. Try again shortly.",
    sourcesLabel: "Sources",
    unverifiedRef: "Unverified reference",
    followupsLabel: "Keep exploring",
    copy: "Copy",
    copied: "Copied",
    downloaded: "Downloaded",
    copyFailed: "Could not copy",
    exportFailed: "Export failed",
    briefing: "As briefing",
    csv: "Sources CSV",
    xlsx: "Excel",
    pack: "Decision pack",
    colSource: "Source",
    colTitle: "Title",
    colYear: "Year",
    colUrl: "URL",
    share: "Share",
    shareConvo: "Share conversation",
    linkCopied: "Link copied",
    linkCopiedPartial: "Link copied (recent turns only)",
    shareTooLong: "The conversation is too long to share",
    retry: "Retry",
    helpful: "Helpful",
    notHelpful: "Not helpful",
    briefingYou: "Question",
    briefingAssistant: "Futuros",
    scrollToBottom: "Jump to latest",
    claimsTraceable: "claims traceable to a source",
    claimsUnverified: "unverified",
    revisedForAccuracy: "revised to strengthen sourcing",
    corpusQueries: "corpus queries",
    briefingMode: "Briefing",
    briefingHint: "Generate a structured, cited briefing (situation, trend, peers, data quality)",
    verifiedCorpus: "Verified corpus",
    countriesWord: "countries",
    parametersWord: "axes",
    everyFigureCited: "every figure cited & traceable to its source",
    sourceContradictions: "source contradictions",
    corpusOnlyLabel: "Corpus only",
    corpusOnlyHint: "Answer only from the verified corpus (no web search)",
    modelSelector: "Answer model",
    valuesMatchSource: "figures match their source value",
    sourceVintage: "Source vintage:",
    confidenceLabel: "Confidence",
    sovereignMode: "Sovereign mode · data stays in-region",
    confidenceLevels: { alta: "High", media: "Medium", baja: "Low" },
    confidenceFactors: {
      "all-traceable": "every cited claim traces to its source",
      "unverified-citations": "cites a source no query returned",
      "values-confirmed": "cited values match the source",
      "values-mismatch": "some values do not match their source",
      "values-unconfirmed": "some cited values could not be confirmed",
      "multi-source": "rests on multiple sources",
      "single-source": "rests on a single source",
      "no-grounding": "no traceable grounding",
      "uncited-figures": "includes uncited figures",
      "recent-sources": "recent sources",
      "aging-sources": "aging sources",
      "not-verified": "grounding not automatically verified",
    },
    figuresWithSource: "figures with a source",
    uncitedFigures: "figures without a direct citation",
    pilotsLead: "How to move it · related pilots",
    designEstimate: "design estimate",
    pilotsExploreAll: "All pilots →",
    truncatedAnswer: "answer truncated · retry",
    truncatedAnswerNote: "answer truncated",
    verifying: "verifying accuracy…",
    stoppedAnswer: "stopped · incomplete",
    truncatedContent: "content truncated",
    emptyAnswer: "I couldn't complete the answer. Retry.",
    errorDeclined: "I can't help with that request.",
    vizError: "This chart could not be displayed. The figures and their sources remain in the text.",
    answerReady: "Answer ready",
    clarifyTitle: "Before answering",
    clarifyFreeText: "Type the scope (e.g. northern border only)",
    clarifyOwnAnswer: "Or write your own answer",
    clarifyContinue: "Continue",
    vizViewBars: "Bars",
    vizViewMap: "Map",
    vizViewSwitch: "Switch between bars and map",
    vizClickToAsk: "Tap a country to ask about it",
    vizAskAbout: "Go deeper on {entity}: {topic}",
    vizMapUnavailable: "The map is unavailable right now; the figures remain in the table.",
    vizMapScale: "lower → higher",
    vizMapCoverage: "{shown} of {total} on the map",
    lawsTitle: "Legal framework cited",
    lawArticles: "Articles",
    lawNoArticles: "The source publishes the instrument, not its article text. We never infer an article number.",
    lawOfficialSource: "Official source",
    lawStatus: "Status",
    lawAuthority: "Authority",
    lawEnacted: "Enacted",
    lawClose: "Close",
    lawOpen: "Open the law",
    lawTextSource: "Text reproduced from the source, with attribution.",
    newsTitle: "Latest news and social signal",
    newsCaveat: "Latest news, not verified data: these are press and public-conversation signals, without the traceability of the cited indicators.",
    peopleTitle: "Who decides (cited profiles)",
    peopleProfile: "View profile",
    gapChip: "We logged this data gap",
    gapChipHint: "Open the public backlog of missing data",
    gapNotPersisted: "this session only",
    suggestedForSection: "About what you are looking at",
    askThis: "Ask this",
  },
  pt: {
    launch: "Pergunte aos dados",
    title: "Pergunte aos dados",
    subtitle: "Respostas citadas em 25 países e 10 eixos",
    placeholder: "Pergunte sobre um indicador, país ou norma…",
    send: "Enviar",
    stop: "Parar",
    clear: "Limpar",
    history: "Histórico",
    thinking: "Pensando…",
    consulting: "Consultando dados",
    preparing: "Verificando dados e preparando resposta…",
    emptyHint: "Pergunte sobre indicadores, regulação de IA, pessoas que decidem, casos, computação, pilotos ou notícias.",
    tagline: "O copiloto de dados citado para a transição de IA e tecnologia de fronteira na América Latina.",
    groundedNote: "Cada número remete à sua fonte exata: verificável, não gerado.",
    tracedLabel: "Rastreável",
    starters: "Para começar",
    disclaimer: "Respostas geradas a partir dos dados do Futuros. Cada número liga à sua fonte.",
    errorGeneric: "Não consegui completar a resposta. Tente novamente.",
    errorRate: "Muitas solicitações. Aguarde um momento.",
    errorConfig: "O assistente não está configurado neste ambiente.",
    errorUpstream: "O provedor de inferência não retornou resposta. Tente novamente em instantes.",
    errorUpstreamAuth: "O provedor de inferência rejeitou a credencial (chave inválida ou expirada). É um problema de configuração da plataforma, não da sua consulta; já estamos cientes.",
    errorUpstreamCredits: "O provedor de inferência atingiu seu limite de gasto (crédito esgotado). O problema é nosso, não da sua consulta; tente novamente mais tarde.",
    errorUpstreamDown: "O provedor de inferência está indisponível no momento. Tente novamente em instantes.",
    sourcesLabel: "Fontes",
    unverifiedRef: "Referência não verificada",
    followupsLabel: "Continuar explorando",
    copy: "Copiar",
    copied: "Copiado",
    downloaded: "Baixado",
    copyFailed: "Não foi possível copiar",
    exportFailed: "Não foi possível exportar",
    briefing: "Como briefing",
    csv: "Fontes CSV",
    xlsx: "Excel",
    pack: "Pacote de decisão",
    colSource: "Fonte",
    colTitle: "Título",
    colYear: "Ano",
    colUrl: "URL",
    share: "Compartilhar",
    shareConvo: "Compartilhar conversa",
    linkCopied: "Link copiado",
    linkCopiedPartial: "Link copiado (apenas os turnos recentes)",
    shareTooLong: "A conversa é longa demais para compartilhar",
    retry: "Tentar de novo",
    helpful: "Útil",
    notHelpful: "Não útil",
    briefingYou: "Pergunta",
    briefingAssistant: "Futuros",
    scrollToBottom: "Ir ao final",
    claimsTraceable: "afirmações com fonte verificável",
    claimsUnverified: "sem verificação",
    revisedForAccuracy: "revisado para reforçar o embasamento das fontes",
    corpusQueries: "consultas ao corpus",
    briefingMode: "Briefing",
    briefingHint: "Gerar um informe estruturado e citado (situação, tendência, pares, qualidade dos dados)",
    verifiedCorpus: "Corpus verificado",
    countriesWord: "países",
    parametersWord: "eixos",
    everyFigureCited: "cada número citado e rastreável à sua fonte",
    sourceContradictions: "contradições de fontes",
    corpusOnlyLabel: "Apenas corpus",
    corpusOnlyHint: "Responder apenas a partir do corpus verificado (sem busca web)",
    modelSelector: "Modelo de resposta",
    valuesMatchSource: "números coincidem com o valor da sua fonte",
    sourceVintage: "Vigência das fontes:",
    confidenceLabel: "Confiança",
    sovereignMode: "Modo soberano · os dados permanecem na região",
    confidenceLevels: { alta: "Alta", media: "Média", baja: "Baixa" },
    confidenceFactors: {
      "all-traceable": "todas as afirmações citadas remetem à sua fonte",
      "unverified-citations": "cita uma fonte que nenhuma consulta retornou",
      "values-confirmed": "os valores citados coincidem com a fonte",
      "values-mismatch": "há valores que não coincidem com a fonte",
      "values-unconfirmed": "alguns valores não puderam ser confirmados",
      "multi-source": "apoia-se em várias fontes",
      "single-source": "apoia-se numa única fonte",
      "no-grounding": "sem respaldo rastreável",
      "uncited-figures": "inclui números sem citação",
      "recent-sources": "fontes recentes",
      "aging-sources": "fontes desatualizadas",
      "not-verified": "sem verificação automática de embasamento",
    },
    figuresWithSource: "números com fonte",
    uncitedFigures: "números sem citação direta",
    pilotsLead: "Como melhorar · pilotos relacionados",
    designEstimate: "estimativa de projeto",
    pilotsExploreAll: "Todos os pilotos →",
    truncatedAnswer: "resposta truncada · tentar de novo",
    truncatedAnswerNote: "resposta truncada",
    verifying: "verificando exatidão…",
    stoppedAnswer: "interrompido · incompleto",
    truncatedContent: "conteúdo truncado",
    emptyAnswer: "Não consegui completar a resposta. Tente de novo.",
    errorDeclined: "Não posso ajudar com essa solicitação.",
    vizError: "Não foi possível exibir esta visualização. Os números e suas fontes continuam no texto.",
    answerReady: "Resposta pronta",
    clarifyTitle: "Antes de responder",
    clarifyFreeText: "Escreva o escopo (ex.: apenas a fronteira norte)",
    clarifyOwnAnswer: "Ou escreva sua resposta",
    clarifyContinue: "Continuar",
    vizViewBars: "Barras",
    vizViewMap: "Mapa",
    vizViewSwitch: "Alternar entre barras e mapa",
    vizClickToAsk: "Toque num país para perguntar sobre ele",
    vizAskAbout: "Aprofunde em {entity}: {topic}",
    vizMapUnavailable: "O mapa não está disponível agora; os números continuam na tabela.",
    vizMapScale: "menor → maior",
    vizMapCoverage: "{shown} de {total} no mapa",
    lawsTitle: "Marco legal citado",
    lawArticles: "Artigos",
    lawNoArticles: "A fonte publica o instrumento, não o seu articulado. Nunca inferimos um número de artigo.",
    lawOfficialSource: "Fonte oficial",
    lawStatus: "Situação",
    lawAuthority: "Autoridade",
    lawEnacted: "Promulgação",
    lawClose: "Fechar",
    lawOpen: "Ver a norma",
    lawTextSource: "Texto reproduzido da fonte, com atribuição.",
    newsTitle: "Últimas notícias e sinal social",
    newsCaveat: "Últimas notícias, não dados verificados: são sinais de imprensa e de conversa pública, sem a rastreabilidade dos indicadores citados.",
    peopleTitle: "Quem decide (perfis citados)",
    peopleProfile: "Ver perfil",
    gapChip: "Registramos esta lacuna de dados",
    gapChipHint: "Abrir o backlog público de dados que faltam",
    gapNotPersisted: "apenas nesta sessão",
    suggestedForSection: "Sobre o que você está vendo",
    askThis: "Perguntar isto",
  },
};

export function errorMessage(code: string | undefined, s: ChatStrings, reason?: string): string {
  if (code === "rate_limited") return s.errorRate;
  if (code === "not_configured") return s.errorConfig;
  if (code === "declined") return s.errorDeclined;
  if (code === "upstream") {
    // Only advise "retry" when a retry can actually succeed. A bad/expired key
    // (auth) or an exhausted-credit account (credits) is a platform-side
    // condition — retrying is futile until an operator fixes it.
    if (reason === "auth") return s.errorUpstreamAuth;
    if (reason === "credits") return s.errorUpstreamCredits;
    if (reason === "unavailable") return s.errorUpstreamDown;
    return s.errorUpstream;
  }
  return s.errorGeneric;
}
