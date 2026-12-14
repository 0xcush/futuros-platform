// Secondary analysis lenses (foresight, post-AGI economics, priorities,
// perception, 2035 backcasting, trade dependency, consensus, alerts, library,
// instability). Reachable from the hamburger SECONDARY_NAV and the ⌘K palette,
// never from the landing page or the primary nav.
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";

export function buildAnalysisRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const foresightRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/foresight",
    component: lazyRouteComponent(() => import("./foresight"), "ForesightPage"),
  });
  const economiaAgiRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/economia-agi",
    component: lazyRouteComponent(() => import("./economia-agi"), "EconomiaAgiPage"),
  });
  // `/prioridades` — user-weightable composite (OECD-BLI-style re-ranking).
  // Secondary lens, reachable via SECONDARY_NAV + ⌘K only.
  const prioridadesRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/prioridades",
    component: lazyRouteComponent(() => import("./prioridades"), "PrioridadesPage"),
  });
  // `/percepcion` — Gapminder-style misperception pre-test over the cited index.
  const percepcionRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/percepcion",
    component: lazyRouteComponent(() => import("./percepcion"), "PercepcionPage"),
  });
  // `/horizonte-2035` — backcasting: trajectory-to-2035 vs. an adjustable target.
  const horizonte2035Route = createRoute({
    getParentRoute: () => rootRoute,
    path: "/horizonte-2035",
    component: lazyRouteComponent(() => import("./horizonte-2035"), "Horizonte2035Page"),
  });
  // `/dependencia` — trade-dependency lens (US/China/EU/intra-LatAm shares).
  const dependenciaRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/dependencia",
    component: lazyRouteComponent(() => import("./dependencia"), "DependenciaPage"),
  });
  // `/consenso` — deliberation / self-positioning layer (Pol.is-inspired).
  const consensoRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/consenso",
    component: lazyRouteComponent(() => import("./consenso"), "ConsensoPage"),
  });
  // `/alertas` — self-serve subscription to the weekly "what changed" digest.
  const alertasRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/alertas",
    component: lazyRouteComponent(() => import("./alertas"), "AlertasPage"),
  });
  // `/biblioteca` — long-form research markdown (research/** + briefings).
  const bibliotecaRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/biblioteca",
    component: lazyRouteComponent(() => import("./biblioteca"), "BibliotecaPage"),
  });
  const bibliotecaDetailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/biblioteca/$slug",
    component: lazyRouteComponent(() => import("./biblioteca.$slug"), "BibliotecaDetailPage"),
  });
  // `/inestabilidad` — instability index.
  const inestabilidadRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/inestabilidad",
    component: lazyRouteComponent(() => import("./inestabilidad"), "InstabilityPage"),
  });
  return [foresightRoute, economiaAgiRoute, prioridadesRoute, percepcionRoute, horizonte2035Route, dependenciaRoute, consensoRoute, alertasRoute, bibliotecaRoute, bibliotecaDetailRoute, inestabilidadRoute];
}
