// Page-context starter questions. Empty chat boxes die; seeded ones get used.
// Route-aware: each major surface has its own pool of concrete questions about
// what that surface actually shows (screener thresholds on /mercados, ICR on
// /governance/regulacion, binding constraints on /soberania-computo…), picked
// by longest-prefix match on ctx.route and rotated with a per-session seed so
// repeat visitors see fresh entries. Country pages fold in country-specific
// templates via {country} interpolation.
//
// Labels come from the same catalog files the SPA already ships (cached
// long — they only change at deploy time), so a starter reads "¿Cómo está
// Paraguay en educación?" rather than "...PRY on educacion".

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ChatPageContext } from "@server/chat/types";
import type { Lang } from "@/i18n/I18nProvider";
import { countryName, paramName } from "@/lib/localize-geo";
import { recentCountryOnRoute } from "./browse-trail";
import { isoFromPath } from "./page-context";

interface GeoRow {
  iso_code: string;
  name_es: string;
  name_en?: string;
  name_pt?: string;
  level: string;
  sub_region?: string;
}
interface ParamRow {
  slug: string;
  name_es: string;
  name_en?: string;
  name_pt?: string;
}

/** Localized label off a baked catalog row, falling back to ES. */
function rowName(r: { name_es: string; name_en?: string; name_pt?: string }, lang: Lang): string {
  if (lang === "en") return r.name_en || r.name_es;
  if (lang === "pt") return r.name_pt || r.name_es;
  return r.name_es;
}

interface Catalog {
  country: (iso: string, lang: Lang) => string | undefined;
  subRegion: (iso: string) => string | undefined;
  parameter: (slug: string, lang: Lang) => string | undefined;
  defaultParamSlug: string;
}

async function fetchJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: "default" });
  if (!r.ok) throw new Error(`${url} ${r.status}`);
  return (await r.json()) as T;
}

export function useCatalog(): Catalog | undefined {
  const geos = useQuery({
    queryKey: ["chat", "geographies"],
    queryFn: () => fetchJson<GeoRow[]>("/data/geographies.json"),
    staleTime: 60 * 60_000,
  });
  const params = useQuery({
    queryKey: ["chat", "parameters"],
    queryFn: () => fetchJson<ParamRow[]>("/data/parameters.json"),
    staleTime: 60 * 60_000,
  });
  if (!geos.data || !params.data) return undefined;
  const geoById = new Map(geos.data.map((g) => [g.iso_code, g]));
  const paramBySlug = new Map(params.data.map((p) => [p.slug, p]));
  return {
    // EN/PT resolve off the TS registries, which carry the canonical exonyms;
    // ES stays on the baked row, the source-language label the rest of the SPA
    // shows. The row is the fallback for anything the registries don't cover.
    country: (iso, lang) => {
      const g = geoById.get(iso);
      if (!g) return undefined;
      return lang === "es" ? g.name_es : countryName(iso, lang) || rowName(g, lang);
    },
    subRegion: (iso) => geoById.get(iso)?.sub_region,
    parameter: (slug, lang) => {
      const p = paramBySlug.get(slug);
      if (!p) return undefined;
      return lang === "es" ? p.name_es : paramName(slug, lang) || rowName(p, lang);
    },
    defaultParamSlug: params.data[0]?.slug ?? "educacion",
  };
}

export interface CorpusScale {
  datasets: number;
  countries: number;
  parameters: number;
}

/** Deterministic corpus-breadth counts for the entry trust signal — how much
 *  VERIFIED, cited data backs the assistant (vs. a generic LLM over the open
 *  web). Pulled from the same catalog files the SPA already caches. */
export function useCorpusScale(): CorpusScale | undefined {
  const catalog = useQuery({
    queryKey: ["chat", "catalog"],
    queryFn: () => fetchJson<{ datasets: unknown[] }>("/data/catalog.json"),
    staleTime: 60 * 60_000,
  });
  const geos = useQuery({
    queryKey: ["chat", "geographies"],
    queryFn: () => fetchJson<GeoRow[]>("/data/geographies.json"),
    staleTime: 60 * 60_000,
  });
  const params = useQuery({
    queryKey: ["chat", "parameters"],
    queryFn: () => fetchJson<ParamRow[]>("/data/parameters.json"),
    staleTime: 60 * 60_000,
  });
  if (!catalog.data || !geos.data || !params.data) return undefined;
  return {
    datasets: catalog.data.datasets.length,
    countries: geos.data.filter((g) => g.level === "country").length,
    parameters: params.data.length,
  };
}

function tpl(lang: Lang, key: "status" | "compare" | "news" | "leader" | "pilots" | "contradiction", vars: Record<string, string>): string {
  const T: Record<Lang, Record<string, string>> = {
    es: {
      status: `¿Cómo está {country} en {param}?`,
      compare: `Compará {country} con {region} en {param}`,
      news: `¿Qué novedades hay en {param} en {country}?`,
      leader: `¿Quién lidera la región en {param}?`,
      pilots: `¿Qué pilotos hay para {country}?`,
      contradiction: `¿Hay datos contradictorios en {param}?`,
    },
    en: {
      status: `How is {country} doing on {param}?`,
      compare: `Compare {country} with {region} on {param}`,
      news: `What's new in {param} in {country}?`,
      leader: `Who leads the region on {param}?`,
      pilots: `What pilots exist for {country}?`,
      contradiction: `Are there conflicting figures on {param}?`,
    },
    pt: {
      status: `Como está {country} em {param}?`,
      compare: `Compare {country} com {region} em {param}`,
      news: `O que há de novo em {param} em {country}?`,
      leader: `Quem lidera a região em {param}?`,
      pilots: `Que pilotos existem para {country}?`,
      contradiction: `Há dados contraditórios em {param}?`,
    },
  };
  return T[lang][key].replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "");
}

export const REGIONAL_DEFAULTS: Record<Lang, string[]> = {
  es: [
    "¿Qué países ya tienen una ley de IA?",
    "¿Quién lidera la región en cómputo e IA?",
    "¿Qué reformas funcionaron y cuáles fracasaron?",
    "¿Dónde están las mayores brechas de desarrollo de la región?",
    "¿Qué país mejoró más en la última década?",
    "¿Cómo se mueve el índice compuesto regional este año?",
  ],
  en: [
    "Which countries already have an AI law?",
    "Who leads the region on compute and AI?",
    "Which reforms succeeded and which failed?",
    "Where are the region's biggest development gaps?",
    "Which country improved the most over the last decade?",
    "How is the regional composite index moving this year?",
  ],
  pt: [
    "Quais países já têm uma lei de IA?",
    "Quem lidera a região em computação e IA?",
    "Quais reformas deram certo e quais fracassaram?",
    "Onde estão as maiores lacunas de desenvolvimento da região?",
    "Qual país mais melhorou na última década?",
    "Como o índice composto regional se move neste ano?",
  ],
};

/** Per-surface question pools, keyed by route prefix (longest prefix wins;
 *  "/" is the root/atlas fallback). Entries with {country} are used only when
 *  the visitor is on a country page (interpolated), skipped otherwise. Every
 *  pool must carry ≥6 questions per language — enforced by suggested.test.ts. */
export const ROUTE_POOLS: Record<string, Record<Lang, string[]>> = {
  "/mercados": {
    es: [
      "¿Qué economías superan 3% de crecimiento proyectado según el WEO?",
      "¿Quién atrae más inversión extranjera directa como % del PIB?",
      "¿Qué países tienen inflación de un dígito y déficit bajo control?",
      "¿Qué economía mejoró más su posición en el ranking regional desde 2020?",
      "¿Cómo se compara {country} con la cohorte regional en crecimiento e inflación?",
      "¿Qué indicadores de {country} vienen de proyecciones y no de datos observados?",
      "¿Qué país tiene la trayectoria de PIB per cápita más empinada reindexada a 100?",
    ],
    en: [
      "Which economies exceed 3% projected growth per the IMF WEO?",
      "Who attracts the most FDI as a share of GDP?",
      "Which countries have single-digit inflation and a contained deficit?",
      "Which economy climbed the most in the regional ranking since 2020?",
      "How does {country} compare with the regional cohort on growth and inflation?",
      "Which of {country}'s indicators are projections rather than observed data?",
      "Which country has the steepest GDP-per-capita trajectory rebased to 100?",
    ],
    pt: [
      "Quais economias superam 3% de crescimento projetado segundo o WEO?",
      "Quem atrai mais investimento estrangeiro direto como % do PIB?",
      "Quais países têm inflação de um dígito e déficit sob controle?",
      "Qual economia mais subiu no ranking regional desde 2020?",
      "Como {country} se compara com a coorte regional em crescimento e inflação?",
      "Quais indicadores de {country} vêm de projeções e não de dados observados?",
      "Qual país tem a trajetória de PIB per capita mais íngreme rebaseada a 100?",
    ],
  },
  "/governance/regulacion": {
    es: [
      "¿Qué países ya tienen una ley de IA vigente?",
      "¿Quién lidera el Índice de Cobertura Regulatoria (ICR)?",
      "¿Cómo se distribuyen los instrumentos regulatorios por pilar?",
      "¿Qué instrumentos regulan la IA y los datos en {country}?",
      "¿Qué vacíos regulatorios tiene {country} en protección de datos?",
      "¿Qué país reguló primero las fintech y con qué resultado?",
      "¿Qué pilar tiene menos cobertura regulatoria en la región?",
    ],
    en: [
      "Which countries already have an AI law in force?",
      "Who leads the Regulatory Coverage Index (ICR)?",
      "How are regulatory instruments distributed across pillars?",
      "Which instruments regulate AI and data in {country}?",
      "What regulatory gaps does {country} have in data protection?",
      "Which country regulated fintech first, and with what result?",
      "Which pillar has the least regulatory coverage in the region?",
    ],
    pt: [
      "Quais países já têm uma lei de IA em vigor?",
      "Quem lidera o Índice de Cobertura Regulatória (ICR)?",
      "Como os instrumentos regulatórios se distribuem por pilar?",
      "Quais instrumentos regulam a IA e os dados em {country}?",
      "Quais lacunas regulatórias {country} tem em proteção de dados?",
      "Qual país regulou primeiro as fintechs e com que resultado?",
      "Qual pilar tem menos cobertura regulatória na região?",
    ],
  },
  "/governance/observatorio": {
    es: [
      "¿Qué país tiene el índice de resiliencia democrática más alto?",
      "¿Dónde se deteriora más rápido el estado de derecho?",
      "¿Qué subíndices explican la caída de la resiliencia en la región?",
      "¿Cómo está {country} en libertad de prensa y sociedad civil?",
      "¿Cómo se compara la resiliencia democrática de {country} con sus vecinos?",
      "¿Qué países divergen entre democracia electoral y liberal?",
    ],
    en: [
      "Which country has the highest democratic-resilience index?",
      "Where is the rule of law deteriorating fastest?",
      "Which sub-indices explain the region's resilience decline?",
      "How does {country} score on press freedom and civil society?",
      "How does {country}'s democratic resilience compare with its neighbors?",
      "Which countries diverge between electoral and liberal democracy?",
    ],
    pt: [
      "Qual país tem o índice de resiliência democrática mais alto?",
      "Onde o estado de direito se deteriora mais rápido?",
      "Quais subíndices explicam a queda da resiliência na região?",
      "Como está {country} em liberdade de imprensa e sociedade civil?",
      "Como a resiliência democrática de {country} se compara com os vizinhos?",
      "Quais países divergem entre democracia eleitoral e liberal?",
    ],
  },
  "/pilotos": {
    es: [
      "¿Qué pilotos están listos para inversión?",
      "¿Cuál es el piloto de mayor impacto estimado por dólar?",
      "¿Qué pilotos atacan la adaptación climática?",
      "¿Cómo se financian los pilotos y quién los ancla?",
      "¿Qué pilotos existen para {country}?",
      "¿Qué piloto conviene replicar primero en {country}?",
      "¿Qué pilotos están en fase de escalamiento?",
    ],
    en: [
      "Which pilots are investment-ready?",
      "Which pilot has the highest estimated impact per dollar?",
      "Which pilots target climate adaptation?",
      "How are the pilots financed and who anchors them?",
      "What pilots exist for {country}?",
      "Which pilot should {country} replicate first?",
      "Which pilots are in the scaling phase?",
    ],
    pt: [
      "Quais pilotos estão prontos para investimento?",
      "Qual piloto tem o maior impacto estimado por dólar?",
      "Quais pilotos atacam a adaptação climática?",
      "Como os pilotos são financiados e quem os ancora?",
      "Que pilotos existem para {country}?",
      "Qual piloto {country} deveria replicar primeiro?",
      "Quais pilotos estão em fase de escalonamento?",
    ],
  },
  "/personas": {
    es: [
      "¿Quiénes son los reguladores clave de datos en la región?",
      "¿Qué ministros de ciencia y tecnología están hoy en el cargo?",
      "¿Quién lidera los bancos centrales de la región?",
      "¿Qué actores conectan gobierno y sector privado en IA?",
      "¿Quién decide sobre política de IA en {country}?",
      "¿Con qué actores de {country} conviene hablar primero sobre un piloto?",
    ],
    en: [
      "Who are the region's key data regulators?",
      "Which science and technology ministers are in office today?",
      "Who leads the region's central banks?",
      "Which actors bridge government and the private sector on AI?",
      "Who decides AI policy in {country}?",
      "Which actors in {country} should a pilot talk to first?",
    ],
    pt: [
      "Quem são os reguladores-chave de dados na região?",
      "Quais ministros de ciência e tecnologia estão hoje no cargo?",
      "Quem lidera os bancos centrais da região?",
      "Quais atores conectam governo e setor privado em IA?",
      "Quem decide a política de IA em {country}?",
      "Com quais atores de {country} um piloto deveria falar primeiro?",
    ],
  },
  "/calendario": {
    es: [
      "¿Qué elecciones vienen en los próximos 12 meses?",
      "¿Cuándo es la próxima elección presidencial de la región?",
      "¿Qué balotajes están programados este año?",
      "¿Qué ventanas electorales afectan la agenda regional de IA?",
      "¿Cuándo vota {country} y qué se elige?",
      "¿Qué elecciones subnacionales hay este semestre?",
    ],
    en: [
      "Which elections are coming in the next 12 months?",
      "When is the region's next presidential election?",
      "Which runoffs are scheduled this year?",
      "Which election windows affect the regional AI agenda?",
      "When does {country} vote, and what is on the ballot?",
      "Which subnational elections happen this semester?",
    ],
    pt: [
      "Quais eleições vêm nos próximos 12 meses?",
      "Quando é a próxima eleição presidencial da região?",
      "Quais segundos turnos estão programados este ano?",
      "Quais janelas eleitorais afetam a agenda regional de IA?",
      "Quando {country} vota e o que se elege?",
      "Quais eleições subnacionais acontecem neste semestre?",
    ],
  },
  "/frontera": {
    es: [
      "¿Cuántos centros de datos de IA frontera hay en la región?",
      "¿Qué países registran reactores nucleares de potencia operables?",
      "¿Qué mide y qué no mide el corpus de tecnologías frontera?",
      "¿Por qué solo Chile y Colombia tienen datos de patentes?",
      "¿Qué indicadores de frontera tienen valor para {country}?",
      "¿Dónde están los ceros de fuente en cuántica y por qué importan?",
    ],
    en: [
      "How many frontier AI data centres does the region have?",
      "Which countries report operable nuclear power reactors?",
      "What does the frontier-technology corpus measure, and what does it not?",
      "Why do only Chile and Colombia carry patent values?",
      "Which frontier indicators carry a value for {country}?",
      "Where are the fetched zeros in quantum, and why do they matter?",
    ],
    pt: [
      "Quantos data centers de IA de fronteira existem na região?",
      "Quais países registram reatores nucleares de potência operáveis?",
      "O que o corpus de tecnologias de fronteira mede e o que não mede?",
      "Por que apenas Chile e Colômbia têm valores de patentes?",
      "Quais indicadores de fronteira têm valor para {country}?",
      "Onde estão os zeros obtidos em quântica e por que importam?",
    ],
  },
  "/soberania-computo": {
    es: [
      "¿Quién lidera el Índice de Soberanía de Cómputo?",
      "¿Qué países tienen energía limpia suficiente para datacenters de IA?",
      "¿Dónde conviene ubicar cómputo soberano regional y por qué?",
      "¿Cómo pesa la conectividad frente al capital en el ISC?",
      "¿Cuál es la restricción vinculante de {country} para alojar cómputo?",
      "¿Qué le falta a {country} para subir en el ranking de cómputo?",
    ],
    en: [
      "Who leads the Compute Sovereignty Index?",
      "Which countries have enough clean power for AI datacenters?",
      "Where should sovereign regional compute be sited, and why?",
      "How does connectivity weigh against capital in the ISC?",
      "What is {country}'s binding constraint for hosting compute?",
      "What does {country} lack to climb the compute ranking?",
    ],
    pt: [
      "Quem lidera o Índice de Soberania de Computação?",
      "Quais países têm energia limpa suficiente para datacenters de IA?",
      "Onde convém localizar a computação soberana regional e por quê?",
      "Como a conectividade pesa frente ao capital no ISC?",
      "Qual é a restrição vinculante de {country} para hospedar computação?",
      "O que falta a {country} para subir no ranking de computação?",
    ],
  },
  "/casos": {
    es: [
      "¿Qué reformas funcionaron y cuáles fracasaron?",
      "¿Qué caso regional conviene replicar en salud digital?",
      "¿Qué políticas de la región escalaron a nivel nacional?",
      "¿Qué casos de éxito hay en gobierno digital?",
      "¿Qué casos de éxito tiene {country} documentados?",
      "¿Qué aprendió la región de sus programas de transferencias?",
    ],
    en: [
      "Which reforms succeeded and which failed?",
      "Which regional case is worth replicating in digital health?",
      "Which policies in the region scaled to the national level?",
      "What success cases exist in digital government?",
      "What documented success cases does {country} have?",
      "What did the region learn from its cash-transfer programs?",
    ],
    pt: [
      "Quais reformas deram certo e quais fracassaram?",
      "Qual caso regional vale replicar em saúde digital?",
      "Quais políticas da região escalaram ao nível nacional?",
      "Quais casos de sucesso existem em governo digital?",
      "Quais casos de sucesso documentados {country} tem?",
      "O que a região aprendeu com seus programas de transferências?",
    ],
  },
  "/pulso": {
    es: [
      "¿Qué temas están subiendo hoy en la conversación regional?",
      "¿Qué parámetro concentra más atención mediática ahora?",
      "¿Dónde sube la atención sobre seguridad?",
      "¿Qué países muestran picos de atención inusuales?",
      "¿De qué se habla en {country} esta semana?",
      "¿Cómo se compara la atención sobre clima entre países?",
    ],
    en: [
      "Which topics are rising in the regional conversation today?",
      "Which parameter draws the most media attention right now?",
      "Where is attention on security rising?",
      "Which countries show unusual attention spikes?",
      "What is {country} talking about this week?",
      "How does attention on climate compare across countries?",
    ],
    pt: [
      "Quais temas estão subindo hoje na conversa regional?",
      "Qual parâmetro concentra mais atenção midiática agora?",
      "Onde sobe a atenção sobre segurança?",
      "Quais países mostram picos de atenção incomuns?",
      "Do que se fala em {country} esta semana?",
      "Como a atenção sobre clima se compara entre países?",
    ],
  },
  "/sala": {
    es: [
      "¿Cuál es la señal más severa de la región hoy?",
      "¿Qué país muestra mayor inestabilidad ahora?",
      "¿Qué indicador se movió más este mes?",
      "¿Hay contradicciones activas entre fuentes?",
      "¿Qué anomalías se detectaron en {country}?",
      "¿Qué evento electoral está más cerca y qué implica?",
    ],
    en: [
      "What is the region's most severe signal today?",
      "Which country shows the most instability right now?",
      "Which indicator moved the most this month?",
      "Are there active contradictions between sources?",
      "What anomalies were detected in {country}?",
      "Which election is nearest, and what does it imply?",
    ],
    pt: [
      "Qual é o sinal mais severo da região hoje?",
      "Qual país mostra maior instabilidade agora?",
      "Qual indicador mais se moveu neste mês?",
      "Há contradições ativas entre fontes?",
      "Quais anomalias foram detectadas em {country}?",
      "Qual eleição está mais próxima e o que implica?",
    ],
  },
  "/explorar": {
    es: [
      "¿Qué métricas correlacionan con el PIB per cápita en la región?",
      "¿Qué país mejoró más año contra año en educación?",
      "¿Qué indicadores puedo cruzar para medir informalidad?",
      "¿Qué series muestran quiebres desde la pandemia?",
      "Compará homicidios y desempleo entre {country} y sus vecinos",
      "¿Qué métricas divergen entre {country} y el promedio regional?",
    ],
    en: [
      "Which metrics correlate with GDP per capita in the region?",
      "Which country improved the most year over year in education?",
      "Which indicators can I cross to measure informality?",
      "Which series show breaks since the pandemic?",
      "Compare homicides and unemployment between {country} and its neighbors",
      "Which metrics diverge between {country} and the regional average?",
    ],
    pt: [
      "Quais métricas se correlacionam com o PIB per capita na região?",
      "Qual país mais melhorou ano a ano em educação?",
      "Quais indicadores posso cruzar para medir informalidade?",
      "Quais séries mostram quebras desde a pandemia?",
      "Compare homicídios e desemprego entre {country} e seus vizinhos",
      "Quais métricas divergem entre {country} e a média regional?",
    ],
  },
  "/accion-climatica": {
    es: [
      "¿Quién lidera el Índice de Acción Climática?",
      "¿Qué países redujeron emisiones sin frenar crecimiento?",
      "¿Qué componentes del IAC explican las brechas regionales?",
      "¿Qué país está más expuesto a riesgo climático físico?",
      "¿Cuál es la restricción climática vinculante de {country}?",
      "¿Cómo está {country} en energía renovable y deforestación?",
    ],
    en: [
      "Who leads the Climate Action Index?",
      "Which countries cut emissions without slowing growth?",
      "Which IAC components explain the regional gaps?",
      "Which country is most exposed to physical climate risk?",
      "What is {country}'s binding climate constraint?",
      "How does {country} score on renewables and deforestation?",
    ],
    pt: [
      "Quem lidera o Índice de Ação Climática?",
      "Quais países reduziram emissões sem frear o crescimento?",
      "Quais componentes do IAC explicam as lacunas regionais?",
      "Qual país está mais exposto a risco climático físico?",
      "Qual é a restrição climática vinculante de {country}?",
      "Como está {country} em energia renovável e desmatamento?",
    ],
  },
  "/economia-agi": {
    es: [
      "¿Quién está mejor dotado para una economía post-AGI?",
      "¿Qué pesa más: energía, minerales o confianza institucional?",
      "¿Cómo cambia el ranking si la energía limpia domina?",
      "¿Qué dotaciones de la región suben de valor con AGI?",
      "¿Qué complementos escasos post-AGI tiene {country}?",
      "¿Qué debería hacer {country} hoy para la transición AGI?",
    ],
    en: [
      "Who is best endowed for a post-AGI economy?",
      "What weighs more: energy, minerals, or institutional trust?",
      "How does the ranking change if clean energy dominates?",
      "Which regional endowments gain value under AGI?",
      "What scarce post-AGI complements does {country} hold?",
      "What should {country} do today for the AGI transition?",
    ],
    pt: [
      "Quem está mais bem dotado para uma economia pós-AGI?",
      "O que pesa mais: energia, minerais ou confiança institucional?",
      "Como o ranking muda se a energia limpa dominar?",
      "Quais dotações da região ganham valor com a AGI?",
      "Quais complementos escassos pós-AGI {country} possui?",
      "O que {country} deveria fazer hoje para a transição AGI?",
    ],
  },
  "/convergencia": {
    es: [
      "¿En qué países converge el desarrollo entre regiones internas?",
      "¿Dónde crece la desigualdad territorial?",
      "¿Qué pilar muestra más convergencia subnacional?",
      "¿Qué países cerraron brechas territoriales en educación?",
      "¿Las regiones pobres de {country} están alcanzando a las ricas?",
      "¿Qué dice la convergencia σ y β de {country} desde 1990?",
    ],
    en: [
      "In which countries is development converging across internal regions?",
      "Where is territorial inequality growing?",
      "Which pillar shows the most subnational convergence?",
      "Which countries closed territorial gaps in education?",
      "Are {country}'s poorer regions catching up with the richer ones?",
      "What do {country}'s σ and β convergence say since 1990?",
    ],
    pt: [
      "Em quais países o desenvolvimento converge entre regiões internas?",
      "Onde cresce a desigualdade territorial?",
      "Qual pilar mostra mais convergência subnacional?",
      "Quais países fecharam lacunas territoriais em educação?",
      "As regiões pobres de {country} estão alcançando as ricas?",
      "O que dizem as convergências σ e β de {country} desde 1990?",
    ],
  },
  "/prioridades": {
    es: [
      "¿Cómo cambia el ranking si priorizo seguridad sobre educación?",
      "¿Qué país es más sensible al cambio de ponderaciones?",
      "¿Qué pilares mueven más el ranking regional?",
      "¿Por qué no hay un único ranking verdadero?",
      "¿Dónde queda {country} si el clima pesa el doble?",
      "¿Qué ponderación favorece más a {country}?",
    ],
    en: [
      "How does the ranking change if I weight security over education?",
      "Which country is most sensitive to weight changes?",
      "Which pillars move the regional ranking the most?",
      "Why is there no single true ranking?",
      "Where does {country} land if climate weighs double?",
      "Which weighting favors {country} the most?",
    ],
    pt: [
      "Como o ranking muda se eu priorizar segurança sobre educação?",
      "Qual país é mais sensível à mudança de ponderações?",
      "Quais pilares mais movem o ranking regional?",
      "Por que não há um único ranking verdadeiro?",
      "Onde fica {country} se o clima pesar o dobro?",
      "Qual ponderação mais favorece {country}?",
    ],
  },
  "/dependencia": {
    es: [
      "¿Qué países dependen más de China que de Estados Unidos?",
      "¿Cuánto comercio intra-latinoamericano hay realmente?",
      "¿Quién está más expuesto a un shock comercial de EE.UU.?",
      "¿Cómo se movió el alineamiento comercial de la región en la década?",
      "¿Qué tan concentrado está el comercio de {country} (HHI)?",
      "¿Con qué bloques comercia {country} y qué tan diversificada está?",
    ],
    en: [
      "Which countries depend more on China than on the United States?",
      "How much intra-Latin American trade is there really?",
      "Who is most exposed to a US trade shock?",
      "How did the region's trade alignment shift over the decade?",
      "How concentrated is {country}'s trade (HHI)?",
      "Which blocs does {country} trade with, and how diversified is it?",
    ],
    pt: [
      "Quais países dependem mais da China do que dos Estados Unidos?",
      "Quanto comércio intra-latino-americano existe de fato?",
      "Quem está mais exposto a um choque comercial dos EUA?",
      "Como o alinhamento comercial da região se moveu na década?",
      "Quão concentrado está o comércio de {country} (HHI)?",
      "Com quais blocos {country} comercia e quão diversificada está?",
    ],
  },
  "/horizonte-2035": {
    es: [
      "¿Qué países llegan a la meta 2035 con su tendencia actual?",
      "¿Cuánto tiene que acelerar la región para cerrar la brecha 2035?",
      "¿Qué supuestos tiene la proyección a 2035?",
      "¿Qué país tiene la pendiente de mejora más empinada?",
      "¿{country} está en trayectoria para 2035?",
      "¿Dónde quedaría {country} en 2035 sin reformas?",
    ],
    en: [
      "Which countries reach the 2035 target on their current trend?",
      "How much must the region accelerate to close the 2035 gap?",
      "What assumptions sit behind the 2035 projection?",
      "Which country has the steepest improvement slope?",
      "Is {country} on track for 2035?",
      "Where would {country} land in 2035 without reforms?",
    ],
    pt: [
      "Quais países chegam à meta 2035 com a tendência atual?",
      "Quanto a região precisa acelerar para fechar a lacuna 2035?",
      "Quais pressupostos sustentam a projeção para 2035?",
      "Qual país tem a inclinação de melhora mais íngreme?",
      "{country} está na trajetória para 2035?",
      "Onde {country} ficaria em 2035 sem reformas?",
    ],
  },
  "/instituciones": {
    es: [
      "¿Cómo se conecta Futuros con CEPAL, BID y CAF?",
      "¿Qué datos abiertos expone la plataforma y en qué estándares?",
      "¿Qué indicadores ODS cubre la plataforma?",
      "¿Cómo puede un banco multilateral usar estos datos?",
      "¿Qué interoperabilidad hay con SDMX y DCAT?",
      "¿Qué agenda regional de IA impulsan las multilaterales?",
    ],
    en: [
      "How does Futuros plug into ECLAC, IDB, and CAF?",
      "What open data does the platform expose, and in which standards?",
      "Which SDG indicators does the platform cover?",
      "How can a multilateral bank use this data?",
      "What interoperability exists with SDMX and DCAT?",
      "What regional AI agenda are the multilaterals pushing?",
    ],
    pt: [
      "Como o Futuros se conecta com CEPAL, BID e CAF?",
      "Quais dados abertos a plataforma expõe e em quais padrões?",
      "Quais indicadores ODS a plataforma cobre?",
      "Como um banco multilateral pode usar estes dados?",
      "Que interoperabilidade existe com SDMX e DCAT?",
      "Que agenda regional de IA as multilaterais impulsionam?",
    ],
  },
  "/atlas": {
    es: [
      "¿Dónde están las mayores brechas de desarrollo de la región?",
      "¿Qué país mejoró más en la última década?",
      "¿Qué parámetro muestra la mayor dispersión entre países?",
      "¿Cómo se mueve el índice compuesto regional este año?",
      "¿Cómo se compara {country} con el promedio regional?",
      "¿Qué dice el fideicomiso de datos sobre la cobertura de {country}?",
      "¿Qué señales recientes explican el movimiento de {country} en el índice?",
      "¿En qué ejes {country} queda por debajo de sus vecinos?",
    ],
    en: [
      "Where are the region's biggest development gaps?",
      "Which country improved the most over the last decade?",
      "Which parameter shows the widest spread across countries?",
      "How is the regional composite index moving this year?",
      "How does {country} compare with the regional average?",
      "What does the data trust say about {country}'s coverage?",
      "What recent signals explain {country}'s move on the index?",
      "On which axes is {country} below its neighbors?",
    ],
    pt: [
      "Onde estão as maiores lacunas de desenvolvimento da região?",
      "Qual país mais melhorou na última década?",
      "Qual parâmetro mostra a maior dispersão entre países?",
      "Como o índice composto regional se move neste ano?",
      "Como {country} se compara com a média regional?",
      "O que o fundo fiduciário de dados diz sobre a cobertura de {country}?",
      "Quais sinais recentes explicam o movimento de {country} no índice?",
      "Em quais eixos {country} fica abaixo dos vizinhos?",
    ],
  },
  "/pilares": {
    es: [
      "¿Cómo funciona el ciclo de los tres pilares?",
      "¿Qué es el Fideicomiso de Datos y por qué importa?",
      "¿Qué une inteligencia soberana y frontera tecnológica?",
      "¿Cómo fortalece la IA la gobernanza democrática?",
      "¿Por qué el consentimiento de datos es el primer pilar?",
      "¿Cómo se alimentan entre sí fideicomiso, inteligencia y gobernanza?",
    ],
    en: [
      "How does the three-pillar flywheel work?",
      "What is the Data Trust and why does it matter?",
      "What joins sovereign intelligence and the technology frontier?",
      "How does AI strengthen democratic governance?",
      "Why is data consent the first pillar?",
      "How do the trust, intelligence, and governance pillars feed each other?",
    ],
    pt: [
      "Como funciona o ciclo dos três pilares?",
      "O que é o Fundo Fiduciário de Dados e por que importa?",
      "O que une inteligência soberana e fronteira tecnológica?",
      "Como a IA fortalece a governança democrática?",
      "Por que o consentimento de dados é o primeiro pilar?",
      "Como fideicomisso, inteligência e governança se alimentam mutuamente?",
    ],
  },
  "/": {
    es: [
      "¿Qué países ya tienen una ley de IA?",
      "¿Quién lidera la región en cómputo e IA?",
      "¿Qué reformas funcionaron y cuáles fracasaron?",
      "¿Qué país mejoró más en la última década?",
      "¿Dónde están las mayores brechas de desarrollo de la región?",
      "¿Cómo se mueve el índice compuesto regional este año?",
      "¿Cómo está {country} en el índice compuesto regional?",
    ],
    en: [
      "Which countries already have an AI law?",
      "Who leads the region on compute and AI?",
      "Which reforms succeeded and which failed?",
      "Which country improved the most over the last decade?",
      "Where are the region's biggest development gaps?",
      "How is the regional composite index moving this year?",
      "How does {country} score on the regional composite index?",
    ],
    pt: [
      "Quais países já têm uma lei de IA?",
      "Quem lidera a região em computação e IA?",
      "Quais reformas deram certo e quais fracassaram?",
      "Qual país mais melhorou na última década?",
      "Onde estão as maiores lacunas de desenvolvimento da região?",
      "Como o índice composto regional se move neste ano?",
      "Como está {country} no índice composto regional?",
    ],
  },
};

/** Trailing-slash-insensitive route, "/" when absent. */
export function normalizeRoute(route?: string): string {
  if (!route) return "/";
  const r = route.replace(/\/+$/, "");
  return r === "" ? "/" : r;
}

/** Longest-prefix ROUTE_POOLS key for a route ("/mercados/BRA" → "/mercados";
 *  "/atlas/BRA" → "/atlas"; unknown routes fall back to "/"). Prefixes match
 *  on path-segment boundaries. */
export function routePoolKey(route?: string): string {
  let r = normalizeRoute(route);
  r = r.replace(/^\/gobernanza(?=\/|$)/, "/governance");
  if (r === "/atlas" || r.startsWith("/atlas/")) r = "/atlas";
  let best = "/";
  for (const key of Object.keys(ROUTE_POOLS)) {
    if (key === "/") continue;
    if ((r === key || r.startsWith(key + "/")) && key.length > best.length) best = key;
  }
  return best;
}

/** Deterministic Fisher–Yates over a mulberry32 PRNG seeded from `seed` —
 *  same seed, same order; the per-session seed rotates which entries show. */
export function seededShuffle<T>(arr: T[], seed: number): T[] {
  let s = Math.floor(seed * 0xffffffff) >>> 0;
  const rand = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/* ── scroll awareness ─────────────────────────────────────────────
 *
 * The route pools are good and were never used: they only ever surfaced inside
 * an OPEN and EMPTY panel, and they did not move as the reader moved down a
 * long page. A visitor two thousand pixels into /governance/regulacion was
 * offered the same five questions as one who had just landed.
 *
 * The signal is the section the reader is actually looking at. Rather than
 * asking every route to tag itself (fifty files owned by other modules), the spy
 * observes the headings each page already renders inside the shared
 * `#main-content` landmark and reports the last one to cross the top of the
 * viewport. `[data-chat-section]` is honored first for any surface that wants
 * to name its own sections later. Pure DOM read, no writes.
 */

const SECTION_SELECTOR = "[data-chat-section], main h1, main h2, main h3";

const foldWords = (s: string): string[] =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4);

/** How well a starter question matches the section heading in view: shared
 *  content words, normalized by the heading's own length so a long heading is
 *  not automatically the best match. 0 when there is no heading. */
export function sectionScore(question: string, section?: string): number {
  if (!section) return 0;
  const want = new Set(foldWords(section));
  if (!want.size) return 0;
  let hit = 0;
  for (const w of new Set(foldWords(question))) if (want.has(w)) hit++;
  return hit / want.size;
}

/** The heading the reader is currently under, or undefined. Re-evaluated on
 *  scroll (rAF-throttled) and whenever the route changes.
 *
 *  `enabled` exists because both consumers only need it half the time (the
 *  launcher pill when the panel is CLOSED, the starter list when it is OPEN);
 *  gating avoids two live scroll listeners on every page. The heading node list
 *  is re-queried at most twice a second — reading `getBoundingClientRect` on a
 *  cached list is cheap, re-running `querySelectorAll` every frame is not. */
export function useVisibleSection(route?: string, enabled = true): string | undefined {
  const [section, setSection] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (!enabled || typeof document === "undefined" || typeof window === "undefined") return;
    let frame = 0;
    let nodes: HTMLElement[] = [];
    let queriedAt = 0;
    const read = () => {
      frame = 0;
      const now = Date.now();
      if (!nodes.length || now - queriedAt > 500) {
        nodes = Array.from(document.querySelectorAll<HTMLElement>(SECTION_SELECTOR));
        queriedAt = now;
      }
      if (!nodes.length) {
        setSection(undefined);
        return;
      }
      // The last heading whose top is above the reading line (a third down the
      // viewport) is the section the reader is in.
      const line = window.innerHeight / 3;
      let current: string | undefined;
      for (const n of nodes) {
        const top = n.getBoundingClientRect().top;
        if (top > line) break;
        const text = (n.dataset.chatSection || n.textContent || "").trim();
        if (text) current = text.slice(0, 120);
      }
      setSection(current);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [route, enabled]);
  return enabled ? section : undefined;
}

const STARTER_COUNT = 6;

/** ISO for {country} route templates: explicit context first, then the recent
 *  browse trail on the same route prefix (e.g. sala with ?c= cleared). */
function countryIsoForStarters(ctx: ChatPageContext): string | undefined {
  if (ctx.country) return ctx.country;
  const fromRoute = ctx.route ? isoFromPath(ctx.route) : undefined;
  if (fromRoute) return fromRoute;
  return recentCountryOnRoute(ctx.route ?? "/");
}

/** 6 localized starter questions for the current page context: the route's
 *  pool leads (seeded rotation), country/parameter templates and regional
 *  defaults fill the rest; deduped. Same seed → same set.
 *
 *  `section` (the heading the reader is currently under) re-ranks the route
 *  pool so the questions track the page as it is read, instead of freezing on
 *  whatever the route offered at the top. Ranking only — nothing is added or
 *  removed, so a pool with no section match keeps its seeded order exactly.
 *
 *  REGIONAL_DEFAULTS and the generic country/parameter templates are demoted:
 *  they only surface on the root atlas landing or when the route pool cannot
 *  fill the quota. Parameter templates require an *open* parameter card, never
 *  the catalog's first slug by default. */
export function starterQuestions(ctx: ChatPageContext, lang: Lang, cat?: Catalog, seed = 0, section?: string): string[] {
  const routeKey = routePoolKey(ctx.route);
  const countryIso = countryIsoForStarters(ctx);
  const country = countryIso && cat ? cat.country(countryIso, lang) : undefined;

  const routeQs = ROUTE_POOLS[routeKey][lang].flatMap((q) =>
    q.includes("{country}") ? (country ? [q.replace(/\{country\}/g, country)] : []) : [q],
  );

  // Supplemental templates — only when the visitor has explicitly opened a
  // parameter card (atlas) or is on a parameter-only regional view.
  const supplemental: string[] = [];
  if (country && ctx.parameter && cat) {
    const paramLabel = cat.parameter(ctx.parameter, lang)?.toLowerCase();
    if (paramLabel) {
      const region = countryIso ? cat.subRegion(countryIso) : undefined;
      supplemental.push(
        tpl(lang, "status", { country, param: paramLabel }),
        region
          ? tpl(lang, "compare", { country, region, param: paramLabel })
          : tpl(lang, "news", { country, param: paramLabel }),
      );
    }
  } else if (ctx.parameter && cat) {
    const paramLabel = cat.parameter(ctx.parameter, lang)?.toLowerCase();
    if (paramLabel) {
      supplemental.push(tpl(lang, "leader", { param: paramLabel }), tpl(lang, "contradiction", { param: paramLabel }));
    }
  }

  const rank = (qs: string[]) =>
    qs
      .map((q, i) => ({ q, i, s: sectionScore(q, section) }))
      .sort((a, b) => b.s - a.s || a.i - b.i)
      .map((r) => r.q);

  const rankedRoute = rank(seededShuffle(routeQs, seed));
  const shuffledSupplemental = seededShuffle(supplemental, seed);
  const shuffledDefaults = routeKey === "/" ? seededShuffle(REGIONAL_DEFAULTS[lang], seed) : [];

  const supplementalSlots = shuffledSupplemental.length ? Math.min(2, shuffledSupplemental.length) : 0;
  const routeQuota = STARTER_COUNT - supplementalSlots;
  const ordered = [
    ...rankedRoute.slice(0, routeQuota),
    ...shuffledSupplemental.slice(0, supplementalSlots),
    ...rankedRoute.slice(routeQuota),
    ...shuffledDefaults,
  ];

  const out: string[] = [];
  for (const q of ordered) {
    if (!out.includes(q)) out.push(q);
    if (out.length === STARTER_COUNT) break;
  }
  // Sparse pools (e.g. /atlas region view with every {country} template gated)
  // still owe a full starter set — regional defaults are last-resort filler.
  if (out.length < STARTER_COUNT) {
    for (const q of seededShuffle(REGIONAL_DEFAULTS[lang], seed)) {
      if (!out.includes(q)) out.push(q);
      if (out.length === STARTER_COUNT) break;
    }
  }
  return out;
}
