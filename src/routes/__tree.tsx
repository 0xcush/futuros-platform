// Route registration: this file declares the root layout and the core routes.
// Every other area lives in a `_<area>-routes.ts` builder (`build<Area>Routes`)
// that takes the root route and returns its routes; spread each builder into
// the `addChildren` list at the bottom of this file.
import { useEffect, type ReactNode } from "react";
import {
  createRootRoute,
  createRoute,
  Outlet,
  redirect,
  ScrollRestoration,
  lazyRouteComponent,
  retainSearchParams,
  useRouterState,
} from "@tanstack/react-router";
import { I18nProvider } from "@/i18n/I18nProvider";
import { CitationDrawerProvider } from "@/components/citations/CitationDrawer";
import { CitationRegistryProvider } from "@/components/citations/registry";
import { SourceTraceProvider } from "@/components/SourceTrace";
import { MobileNav } from "@/components/MobileNav";
import { InstallPrompt } from "@/components/InstallPrompt";
import { Toaster } from "@/components/ui/Toast";
import { AtlasOnboarding } from "@/components/AtlasOnboarding";
import { ChatLauncher } from "@/components/chat/ChatLauncher";
import { SkipLink } from "@/components/SkipLink";
import { CommandPaletteProvider } from "@/components/palette/CommandPalette";
import { useLang, useT } from "@/i18n/I18nProvider";
import { documentTitleFor } from "@/lib/document-title";
import { isAtlasPath } from "@/lib/atlas-route";
import { isDeckPath } from "@/lib/deck-path";
import { isInvestigacionLandingPath } from "@/lib/instituto-path";
import { isPrensaPath } from "@/lib/prensa-path";
import { countryByIso } from "@/data/geographies";

/**
 * The atlas country page (`/atlas/<ISO3>`) is the same surface as `/atlas` with
 * a country selected — the map stays put and only the right pane swaps. Keying
 * the fade on the raw pathname would unmount MapPane on every country click and
 * replay the whole-page fade, so every atlas URL shares one key.
 */
function fadeKeyFor(pathname: string): string {
  return isAtlasPath(pathname) ? "/atlas" : pathname;
}

function PageFade() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  // Re-mounting the wrapper keys the fade-in animation per route change.
  // `id="main-content"` + `tabIndex={-1}` is the universal skip-link landmark
  // (every page renders its own <main> inside this wrapper). See <SkipLink/>.
  return (
    <div
      key={fadeKeyFor(pathname)}
      id="main-content"
      tabIndex={-1}
      className="page-fade-in flex flex-col flex-1 min-h-0 outline-none"
    >
      <Outlet />
    </div>
  );
}

/**
 * Per-route, per-locale `<title>` + `og:title`.
 *
 * I18nProvider used to own the title and wrote `app.title` on a `[lang]` effect,
 * so all seven public routes shared one tab label — and the globally mounted
 * Share button piped that one label into `navigator.share()`. It keeps the
 * description and `og:locale` (both genuinely app-level); the title is now a
 * function of the route as well as the language. `documentTitleFor` is pure and
 * unit-tested in `src/lib/document-title.test.ts`.
 *
 * This fixes what a *reader* sees. Crawlers still read the pre-JS shell, so
 * social unfurls stay per-language but not per-route until there are
 * prerendered per-route shells — deliberately not papered over.
 */
function DocumentTitle() {
  const { lang } = useLang();
  const t = useT();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  useEffect(() => {
    try {
      // Neutral titles on the private surfaces: a tab or a share sheet should not
      // announce what is behind the gate.
      const title = isDeckPath(pathname)
        ? "Futuros · Private deck"
        : isInvestigacionLandingPath(pathname)
          ? "Futuros · Invitación"
          : isPrensaPath(pathname)
            ? "Futuros · Documento confidencial"
            : documentTitleFor(pathname, lang, t);
      if (!title) return;
      document.title = title;
      const og = document.head.querySelector('meta[property="og:title"]');
      if (og) og.setAttribute("content", title);
    } catch {}
  }, [pathname, lang, t]);
  return null;
}

/**
 * App chrome (nav, chat, install prompt, onboarding, workspace sync) stays off
 * the confidential /prensa/<slug> briefs: their readers have no account and the
 * page is a standalone document.
 */
function AppChrome({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return isPrensaPath(pathname) ? null : <>{children}</>;
}

// Atlas stays eager — it's the canonical landing surface and the user's
// first paint. Everything else lazy-loads on demand. TanStack Router's
// `defaultPreload: "intent"` will pre-fetch the chunk when the user
// hovers/focuses a link, so taps still feel instant.
import { AtlasPage } from "./atlas";
import { buildCompararRoutes } from "./_comparar-routes";
import { buildPilotosRoutes } from "./_pilotos-routes";
import { buildGovernanceRoutes } from "./_governance-routes";
import { buildAnalysisRoutes } from "./_analysis-routes";
import { buildSubnationalRoutes } from "./_subnational-routes";
import { buildTriangulationRoutes } from "./_triangulation-routes";
import { buildAllocatorRoutes } from "./_allocator-routes";
import { buildComputeRoutes } from "./_compute-routes";
import { buildFrontierRoutes } from "./_frontier-routes";
import { buildClimaRoutes } from "./_clima-routes";
import { buildMercadosRoutes } from "./_mercados-routes";
import { buildInstitucionalRoutes } from "./_institucional-routes";
import { buildMetricsRoutes } from "./_metrics-routes";
import { buildExploreRoutes } from "./_explore-routes";
import { buildInsightsRoutes } from "./_insights-routes";
import { buildHubRoutes } from "./_hub-routes";
import { buildPulsoRoutes } from "./_pulso-routes";
import { buildTrustRoutes } from "./_trust-routes";
import { buildPilaresRoutes } from "./_pilares-routes";
import { buildLegalRoutes } from "./_legal-routes";
import { buildCuentaRoutes } from "./_cuenta-routes";
import { buildChatRoutes } from "./_chat-routes";
import { buildAuthRoutes } from "./_auth-routes";
import { buildDeckRoutes } from "./_deck-routes";
import { buildInvestigacionRoutes } from "./_investigacion-routes";
import { buildPrensaRoutes } from "./_prensa-routes";
import { loginUrlFor, useAuthStore } from "@/auth/session-store";
import { WorkspaceSync } from "@/auth/WorkspaceSync";
import { isClientPublicPath } from "@/auth/public-paths";
import { OnboardingModal } from "@/auth/OnboardingModal";
import { buildColombiaRoutes } from "./_colombia-routes";
import { pinSessionRecheck } from "@/lib/prensa-auth-pin";

/**
 * On /prensa/<slug>, AuthProvider's tab-focus session re-check must not send
 * the reader (who has no account) to /login: the pin holds `shouldRecheck`
 * false while a brief is on screen (src/lib/prensa-auth-pin.ts).
 */
function PrensaSessionPin() {
  const onPrensa = useRouterState({ select: (s) => isPrensaPath(s.location.pathname) });
  useEffect(() => (onPrensa ? pinSessionRecheck(useAuthStore) : undefined), [onPrensa]);
  return null;
}

const rootRoute = createRootRoute({
  // Cosmetic client guard. The edge wall in middleware.ts already
  // answered 302/401 for anonymous requests; this only makes the redirect
  // instant on client-side navigations and when the SPA shell was served from
  // the service worker. One get-session fetch per boot (ensureLoaded dedupes).
  // AUTH_WALL_DISABLED=1 (header on get-session) skips the redirect so the
  // site behaves like today while the wall ships dormant.
  beforeLoad: async ({ location }) => {
    if (isClientPublicPath(location.pathname)) return;
    // /prensa/<slug>: confidential press briefs for invitees with no account
    // (the wall lets exactly this shape through, server/auth/wall.ts).
    if (isPrensaPath(location.pathname)) return;
    const status = await useAuthStore.getState().ensureLoaded();
    if (useAuthStore.getState().wallDisabled) return;
    if (status === "authed") return;
    // href form avoids a typed-search mismatch while /login's validateSearch
    // still parses `next` on the destination route.
    throw redirect({ href: loginUrlFor(location.pathname, location.searchStr) });
  },
  // `?lang=` is the only cross-route search param, and TanStack replaces search with `{}`
  // whenever a <Link> or navigate() omits it — which 154 of our 164 navigation sites do.
  // Retaining it on the ROOT route covers every child, so a shared or in-app-navigated URL
  // keeps the reader's language instead of silently reverting to Spanish.
  // validateSearch is required so retainSearchParams(["lang"]) is keyed on a real
  // schema (without it, keyof {} is `never` once beforeLoad is present).
  validateSearch: (s: Record<string, unknown>): { lang?: string } =>
    typeof s.lang === "string" ? { lang: s.lang } : {},
  search: { middlewares: [retainSearchParams(["lang"])] },
  component: () => (
    <I18nProvider>
      <CitationRegistryProvider>
        <SourceTraceProvider>
          <CitationDrawerProvider>
            <CommandPaletteProvider>
              <DocumentTitle />
              <PrensaSessionPin />
              <AppChrome>
                <WorkspaceSync />
                <SkipLink />
              </AppChrome>
              <PageFade />
              <AppChrome>
                <MobileNav />
                <InstallPrompt />
                <Toaster />
                <OnboardingModal />
                <AtlasOnboarding />
                <ChatLauncher />
              </AppChrome>
              <ScrollRestoration />
            </CommandPaletteProvider>
          </CitationDrawerProvider>
        </SourceTraceProvider>
      </CitationRegistryProvider>
    </I18nProvider>
  ),
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/atlas" });
  },
});

/**
 * /atlas is a LAYOUT route: it renders AtlasPage itself and carries two
 * children that render nothing. That shape is load-bearing for the single-page atlas —
 * `/atlas` and `/atlas/$iso` must resolve to the same *parent* match, or
 * TanStack would tear AtlasPage down and rebuild it (map included) on every
 * country click. The country is read from the location by `atlas-url-sync`,
 * which is also what keeps the store, the URL and the Back button in one story.
 */
const atlasRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/atlas",
  component: AtlasPage,
});

const atlasIndexRoute = createRoute({
  getParentRoute: () => atlasRoute,
  path: "/",
  // Legacy links carry the country in `?country=` — governance/regulación,
  // /foresight, the embed builder, chat citations and anything already shared.
  // They keep working by redirecting onto the country route, and the rest of
  // the query is forwarded explicitly: `retainSearchParams(["lang"])` does not
  // cover a thrown redirect, so `?parameter=` would otherwise be dropped on the
  // way in (the in-repo precedent at the "/" route does exactly that).
  beforeLoad: ({ search }) => {
    const s = (search ?? {}) as Record<string, unknown>;
    const raw = typeof s.country === "string" ? s.country.trim().toUpperCase() : "";
    if (!raw || !countryByIso(raw)) return;
    const { country: _country, ...rest } = s;
    throw redirect({
      to: "/atlas/$iso",
      params: { iso: raw },
      search: rest,
      replace: true,
    });
  },
});

const atlasCountryRoute = createRoute({
  getParentRoute: () => atlasRoute,
  path: "$iso",
});

const metodologiaRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/metodologia",
  component: lazyRouteComponent(() => import("./metodologia"), "MetodologiaPage"),
});

const coalicionesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/coaliciones",
  component: lazyRouteComponent(() => import("./coaliciones"), "CoalicionesPage"),
});

const estrategiaRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/estrategia",
  component: lazyRouteComponent(() => import("./estrategia"), "EstrategiaPage"),
});

const estrategiaRegionalRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/estrategia/regional",
  component: lazyRouteComponent(() => import("./estrategia.regional"), "EstrategiaRegionalPage"),
});

const datosAbiertosRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/datos-abiertos",
  component: lazyRouteComponent(() => import("./datos-abiertos"), "DatosAbiertosPage"),
});

const corpusRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/corpus",
  component: lazyRouteComponent(() => import("./corpus"), "CorpusPage"),
});

const resumenRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/resumen",
  component: lazyRouteComponent(() => import("./resumen"), "ResumenPage"),
});

const simulacionesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/simulaciones",
  component: lazyRouteComponent(() => import("./simulaciones"), "SimulacionesIndexPage"),
});

const casosIndexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/casos",
  component: lazyRouteComponent(() => import("./casos"), "CasosIndexPage"),
});

const casoDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/casos/$slug",
  component: lazyRouteComponent(() => import("./casos.$slug"), "CasoDetailPage"),
});

const pilotosIndexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/pilotos",
  component: lazyRouteComponent(() => import("./pilotos"), "PilotosIndexPage"),
});

const pilotosCompareRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/pilotos/compare",
  component: lazyRouteComponent(() => import("./pilotos.compare"), "PilotosComparePage"),
});

const pilotoDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/pilotos/$slug",
  component: lazyRouteComponent(() => import("./pilotos.$slug"), "PilotoDetailPage"),
});

const enviarPilotoRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/enviar-piloto",
  component: lazyRouteComponent(() => import("./enviar-piloto"), "EnviarPilotoPage"),
});

const enviarPilotoColaRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/enviar-piloto/cola",
  component: lazyRouteComponent(() => import("./enviar-piloto.cola"), "EnviarPilotoColaPage"),
});

const buzonRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/admin/buzon",
  component: lazyRouteComponent(() => import("./admin/buzon"), "BuzonPage"),
});

const inconsistenciesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/admin/inconsistencies",
  component: lazyRouteComponent(() => import("./admin/inconsistencies"), "InconsistenciesAdminPage"),
});

const personasIndexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/personas",
  component: lazyRouteComponent(() => import("./personas"), "PersonasIndexPage"),
});

const personasCompareRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/personas/compare",
  component: lazyRouteComponent(() => import("./personas.compare"), "PersonasComparePage"),
});

const personasInfluenceGraphRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/personas/red",
  component: lazyRouteComponent(() => import("./personas.red"), "PersonasInfluenceGraphPage"),
});

const personaProfileRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/personas/$id",
  component: lazyRouteComponent(() => import("./personas.$id"), "PersonaProfilePage"),
});

const governanceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/governance",
  component: lazyRouteComponent(() => import("./governance"), "GovernanceIndexPage"),
});

const governanceProposalsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/governance/propuestas",
  component: lazyRouteComponent(() => import("./governance.propuestas"), "GovernanceProposalsPage"),
});

const governanceProposalDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/governance/propuestas/$id",
  component: lazyRouteComponent(() => import("./governance.propuestas.$id"), "GovernanceProposalDetailPage"),
});

const governanceOracleRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/governance/oracle",
  component: lazyRouteComponent(() => import("./governance.oracle"), "GovernanceOraclePage"),
});

const governanceTransparenciaRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/governance/transparencia",
  component: lazyRouteComponent(() => import("./governance.transparencia"), "GovernanceTransparenciaPage"),
});

/* === /gobernanza — Spanish aliases ======================
 *
 * Every other public slug is Spanish (/pilotos, /personas, /comparar,
 * /inteligencia, /enviar-piloto); /governance was the one English outlier.
 * Step 1 registers the Spanish path alongside the English one and serves the
 * SAME component from both, so the alias works today and no shared link, no
 * chat citation and no docs page breaks. Making Spanish canonical — a redirect
 * plus a ~70-site link sweep that reaches server/chat/datasets.ts and the
 * public docs — is step 2, deliberately deferred.
 *
 * The sibling aliases for /gobernanza/{elecciones,constitucional,ia,regulacion}
 * and /gobernanza/observatorio* live in `_governance-routes.ts`
 * next to the English routes they mirror.
 */
const gobernanzaRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/gobernanza",
  component: lazyRouteComponent(() => import("./governance"), "GovernanceIndexPage"),
});

const gobernanzaProposalsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/gobernanza/propuestas",
  component: lazyRouteComponent(() => import("./governance.propuestas"), "GovernanceProposalsPage"),
});

const gobernanzaProposalDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/gobernanza/propuestas/$id",
  component: lazyRouteComponent(() => import("./governance.propuestas.$id"), "GovernanceProposalDetailPage"),
});

const gobernanzaOracleRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/gobernanza/oracle",
  component: lazyRouteComponent(() => import("./governance.oracle"), "GovernanceOraclePage"),
});

const gobernanzaTransparenciaRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/gobernanza/transparencia",
  component: lazyRouteComponent(() => import("./governance.transparencia"), "GovernanceTransparenciaPage"),
});

// === embeddable widgets (no app chrome — MobileNav/AtlasOnboarding no-op under /embed) ===
const embedStatRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/embed/stat",
  component: lazyRouteComponent(() => import("./embed.stat"), "EmbedStatPage"),
});

const embedChartRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/embed/chart",
  component: lazyRouteComponent(() => import("./embed.chart"), "EmbedChartPage"),
});

const embedBoardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/embed/board",
  component: lazyRouteComponent(() => import("./embed.board"), "EmbedBoardPage"),
});

const incrustarRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/incrustar",
  component: lazyRouteComponent(() => import("./incrustar"), "IncrustarPage"),
});

// The public data-gap backlog. Reads GET /api/backlog, which the
// chat handler writes to whenever a retrieval comes back corpus-empty; the chat
// answer links here, so "no tenemos ese dato" is followed by a public record.
const vaciosRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/vacios",
  component: lazyRouteComponent(() => import("./vacios"), "VaciosPage"),
});

export const routeTree = rootRoute.addChildren([
  indexRoute,
  atlasRoute.addChildren([atlasIndexRoute, atlasCountryRoute]),
  metodologiaRoute,
  coalicionesRoute,
  estrategiaRoute,
  estrategiaRegionalRoute,
  datosAbiertosRoute,
  corpusRoute,
  resumenRoute,
  simulacionesRoute,
  casosIndexRoute,
  casoDetailRoute,
  pilotosIndexRoute,
  pilotosCompareRoute,
  pilotoDetailRoute,
  enviarPilotoRoute,
  enviarPilotoColaRoute,
  buzonRoute,
  inconsistenciesRoute,
  personasIndexRoute,
  personasCompareRoute,
  personasInfluenceGraphRoute,
  personaProfileRoute,
  governanceRoute,
  governanceProposalsRoute,
  governanceProposalDetailRoute,
  governanceOracleRoute,
  governanceTransparenciaRoute,
  gobernanzaRoute,
  gobernanzaProposalsRoute,
  gobernanzaProposalDetailRoute,
  gobernanzaOracleRoute,
  gobernanzaTransparenciaRoute,
  embedStatRoute,
  embedChartRoute,
  embedBoardRoute,
  incrustarRoute,
  vaciosRoute,
  ...buildCompararRoutes(rootRoute),
  ...buildPilotosRoutes(rootRoute),
  ...buildGovernanceRoutes(rootRoute),
  ...buildAnalysisRoutes(rootRoute),
  ...buildSubnationalRoutes(rootRoute),
  ...buildTriangulationRoutes(rootRoute),
  ...buildAllocatorRoutes(rootRoute),
  ...buildComputeRoutes(rootRoute),
  ...buildFrontierRoutes(rootRoute),
  ...buildClimaRoutes(rootRoute),
  ...buildMercadosRoutes(rootRoute),
  ...buildInstitucionalRoutes(rootRoute),
  ...buildMetricsRoutes(rootRoute),
  ...buildExploreRoutes(rootRoute),
  ...buildInsightsRoutes(rootRoute),
  ...buildHubRoutes(rootRoute),
  ...buildPulsoRoutes(rootRoute),
  ...buildTrustRoutes(rootRoute),
  ...buildPilaresRoutes(rootRoute),
  ...buildLegalRoutes(rootRoute),
  ...buildCuentaRoutes(rootRoute),
  ...buildChatRoutes(rootRoute),
  ...buildAuthRoutes(rootRoute),
  ...buildDeckRoutes(rootRoute),
  ...buildInvestigacionRoutes(rootRoute),
  ...buildPrensaRoutes(rootRoute),
  ...buildColombiaRoutes(rootRoute),
]);
