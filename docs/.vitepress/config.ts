import { defineConfig } from "vitepress";
import { withMermaid } from "vitepress-plugin-mermaid";
import { POSTHOG_INLINE_SCRIPT } from "./posthog-snippet";

// docs.futuros.xyz — GitBook-style documentation for the Futuros platform.
// Fully trilingual: ES is the root locale (stakeholder-facing default, stable
// URLs), with complete EN (/en/) and PT (/pt/) mirrors and VitePress's native
// locale switcher in the navbar — the docs counterpart of the SPA's
// LanguageSwitcher. Diagrams are Mermaid (vitepress-plugin-mermaid).

type L = "es" | "en" | "pt";

// One sidebar/nav structure, three label sets — locale links are prefixed.
const S = {
  start: { es: "Empezar", en: "Start", pt: "Começar" },
  what: { es: "¿Qué es Futuros?", en: "What is Futuros?", pt: "O que é Futuros?" },
  cycle: { es: "El ciclo de los cuatro pilares", en: "The four-pillar cycle", pt: "O ciclo dos quatro pilares" },
  tour: { es: "Recorrido por la plataforma", en: "Platform tour", pt: "Tour pela plataforma" },
  pillars: { es: "Los cuatro pilares", en: "The four pillars", pt: "Os quatro pilares" },
  p1: { es: "1 · Fideicomiso de Datos", en: "1 · Data Trust", pt: "1 · Fundo Fiduciário de Dados" },
  p2: { es: "2 · Modelo Soberano", en: "2 · Sovereign Model", pt: "2 · Modelo Soberano" },
  // Pillar 3 also carries the grant-frame alias (Motor de Gobernanza / Governance
  // Engine / Motor de Governança); the 3-pillar mapping lives in pilares/index.md.
  p3: {
    es: "3 · Gobernanza y Democracia (Motor de Gobernanza)",
    en: "3 · Governance & Democracy (Governance Engine)",
    pt: "3 · Governança e Democracia (Motor de Governança)",
  },
  p4: { es: "4 · Inteligencia de Frontera", en: "4 · Frontier Intelligence", pt: "4 · Inteligência de Fronteira" },
  how: { es: "Cómo funciona", en: "How it works", pt: "Como funciona" },
  pipeline: { es: "El pipeline de datos", en: "The data pipeline", pt: "O pipeline de dados" },
  fuentes: { es: "Fuentes públicas", en: "Public sources", pt: "Fontes públicas" },
  prov: { es: "Procedencia y citas", en: "Provenance & citations", pt: "Procedência e citações" },
  provNext: { es: "Procedencia: hoja de ruta", en: "Provenance: roadmap", pt: "Procedência: roteiro" },
  howItWorks: { es: "Cómo funciona (recorrido visual)", en: "How it works (visual walkthrough)", pt: "Como funciona (percurso visual)" },
  cuentas: { es: "Cuentas y acceso", en: "Accounts & sign-in", pt: "Contas e acesso" },
  chat: { es: "El asistente (chat)", en: "The assistant (chat)", pt: "O assistente (chat)" },
  screen: { es: "Filtro de políticas", en: "Policy screening", pt: "Triagem de políticas" },
  index: { es: "El Índice Futuros", en: "The Futuros Index", pt: "O Índice Futuros" },
  method: { es: "Metodología y honestidad", en: "Methodology & honesty", pt: "Metodologia e honestidade" },
  investigacion: { es: "Investigación académica", en: "Academic research", pt: "Pesquisa acadêmica" },
  instituto: { es: "Futuros Institute · invitación", en: "Futuros Institute · invitation", pt: "Futuros Institute · convite" },
  biblioteca: { es: "Biblioteca de investigación", en: "Research library", pt: "Biblioteca de pesquisa" },
  deck: { es: "Deck privado", en: "Private deck", pt: "Deck privado" },
  prensa: { es: "Notas de prensa confidenciales", en: "Confidential press briefs", pt: "Notas de imprensa confidenciais" },
  colombia: { es: "Colombia · Sala de Crisis", en: "Colombia · Sala de Crisis", pt: "Colômbia · Sala de Crisis" },
  colombiaContenido: {
    es: "Colombia · Contenido y datos",
    en: "Colombia · Content & data",
    pt: "Colômbia · Conteúdo e dados",
  },
  devs: { es: "Developers", en: "Developers", pt: "Developers" },
  api: { es: "API pública v1", en: "Public API v1", pt: "API pública v1" },
  mcp: { es: "Servidor MCP", en: "MCP server", pt: "Servidor MCP" },
  embeds: { es: "Embeds y marca blanca", en: "Embeds & white-label", pt: "Embeds e marca branca" },
  selfhost: { es: "Self-hosting (soberano)", en: "Self-hosting (sovereign)", pt: "Self-hosting (soberano)" },
  navPlatform: { es: "Plataforma", en: "Platform", pt: "Plataforma" },
  navApi: { es: "API", en: "API", pt: "API" },
  outline: { es: "En esta página", en: "On this page", pt: "Nesta página" },
  prev: { es: "Anterior", en: "Previous", pt: "Anterior" },
  next: { es: "Siguiente", en: "Next", pt: "Próximo" },
  footer: {
    es: "Cada cifra con su fuente — la trazabilidad es el contrato.",
    en: "Every figure with its source — traceability is the contract.",
    pt: "Cada número com sua fonte — a rastreabilidade é o contrato.",
  },
} as const;

function themeFor(l: L) {
  const p = l === "es" ? "" : `/${l}`;
  return {
    siteTitle: "FUTUROS · docs",
    nav: [
      { text: S.navPlatform[l], link: "https://futuros.xyz" },
      { text: S.pillars[l], link: `${p}/pilares/` },
      { text: S.navApi[l], link: `${p}/dev/public-api` },
    ],
    sidebar: [
      {
        text: S.start[l],
        items: [
          { text: S.what[l], link: `${p}/` },
          { text: S.cycle[l], link: `${p}/pilares/` },
          { text: S.tour[l], link: `${p}/plataforma/recorrido` },
        ],
      },
      {
        text: S.pillars[l],
        items: [
          { text: S.p1[l], link: `${p}/pilares/fideicomiso-de-datos` },
          { text: S.p2[l], link: `${p}/pilares/modelo-soberano` },
          { text: S.p3[l], link: `${p}/pilares/gobernanza-y-democracia` },
          { text: S.p4[l], link: `${p}/pilares/inteligencia-de-frontera` },
        ],
      },
      {
        text: S.how[l],
        items: [
          { text: S.howItWorks[l], link: `${p}/plataforma/como-funciona` },
          { text: S.cuentas[l], link: `${p}/plataforma/cuentas` },
          { text: S.pipeline[l], link: `${p}/plataforma/pipeline-de-datos` },
          { text: S.fuentes[l], link: `${p}/plataforma/fuentes` },
          { text: S.prov[l], link: `${p}/plataforma/procedencia` },
          { text: S.provNext[l], link: `${p}/plataforma/procedencia-avanzada` },
          { text: S.chat[l], link: `${p}/plataforma/asistente` },
          { text: S.screen[l], link: `${p}/plataforma/cribado-politicas` },
          { text: S.index[l], link: `${p}/plataforma/indice-futuros` },
          { text: S.method[l], link: `${p}/plataforma/metodologia` },
          { text: S.investigacion[l], link: `${p}/plataforma/investigacion` },
          { text: S.instituto[l], link: `${p}/plataforma/instituto` },
          { text: S.biblioteca[l], link: `${p}/plataforma/biblioteca` },
          // Spanish only: the page has no en/pt translation.
          { text: S.colombia[l], link: `${p}/plataforma/colombia` },
          { text: S.colombiaContenido[l], link: `${p}/plataforma/colombia-contenido` },
        ],
      },
      {
        text: S.devs[l],
        items: [
          { text: S.api[l], link: `${p}/dev/public-api` },
          { text: S.mcp[l], link: `${p}/dev/mcp` },
          { text: S.embeds[l], link: `${p}/dev/embeds` },
          { text: S.selfhost[l], link: `${p}/dev/self-hosting` },
        ],
      },
    ],
    outline: { level: [2, 3] as [number, number], label: S.outline[l] },
    docFooter: { prev: S.prev[l], next: S.next[l] },
    footer: { message: S.footer[l], copyright: "Futuros · futuros.xyz" },
  };
}

export default withMermaid(
  defineConfig({
    lang: "es",
    title: "Futuros Docs",
    description:
      "Cómo funciona la plataforma Futuros: los cuatro pilares — fideicomiso de datos, modelo soberano, gobernanza y democracia, inteligencia de frontera.",
    head: [
      ["link", { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" }],
      ["meta", { name: "theme-color", content: "#ffffff" }],
      // Same PostHog project as futuros.xyz. Prod-gated inside the snippet.
      ["script", {}, POSTHOG_INLINE_SCRIPT],
    ],
    appearance: false,
    cleanUrls: true,
    lastUpdated: true,
    // Internal strategy docs that live under docs/ but are not part of the published site.
    srcExclude: ["comparative-research-overview.md"],
    locales: {
      root: {
        label: "Español",
        lang: "es",
        themeConfig: themeFor("es"),
      },
      en: {
        label: "English",
        lang: "en",
        link: "/en/",
        title: "Futuros Docs",
        description:
          "How the Futuros platform works: the four pillars — data trust, sovereign model, governance & democracy, frontier intelligence.",
        themeConfig: themeFor("en"),
      },
      pt: {
        label: "Português",
        lang: "pt-BR",
        link: "/pt/",
        title: "Futuros Docs",
        description:
          "Como funciona a plataforma Futuros: os quatro pilares — fundo fiduciário de dados, modelo soberano, governança e democracia, inteligência de fronteira.",
        themeConfig: themeFor("pt"),
      },
    },
    themeConfig: {
      search: {
        provider: "local",
        options: {
          locales: {
            root: {
              translations: {
                button: { buttonText: "Buscar", buttonAriaLabel: "Buscar" },
                modal: {
                  noResultsText: "Sin resultados para",
                  resetButtonTitle: "Limpiar búsqueda",
                  footer: { selectText: "abrir", navigateText: "navegar", closeText: "cerrar" },
                },
              },
            },
            pt: {
              translations: {
                button: { buttonText: "Pesquisar", buttonAriaLabel: "Pesquisar" },
                modal: {
                  noResultsText: "Sem resultados para",
                  resetButtonTitle: "Limpar pesquisa",
                  footer: { selectText: "abrir", navigateText: "navegar", closeText: "fechar" },
                },
              },
            },
          },
        },
      },
    },
    mermaid: {
      theme: "neutral",
      // Measure with the same font the page renders — mismatched metrics are
      // what clipped labels (mermaid defaults to Trebuchet MS, the site is
      // Inter). Three guards keep labels inside their boxes: this fontFamily,
      // the ≤48-chars-per-line label cap in check-mermaid.mjs (build-time),
      // and the foreignObject overflow safety net in futuros.css. Rendered
      // geometry is verified by .vitepress/diagcheck.mjs (bun run check:clip
      // against a running preview).
      fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, system-ui, sans-serif',
      fontSize: 14,
      flowchart: {
        padding: 12,
      },
    },
  }),
);
