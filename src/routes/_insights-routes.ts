// Aggregator for the /movimientos proactive-insight board (SOW Phase 2.3).
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";

export function buildInsightsRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const movimientosRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/movimientos",
    component: lazyRouteComponent(() => import("./movimientos"), "MovimientosPage"),
  });
  const calendarioRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/calendario",
    component: lazyRouteComponent(() => import("./calendario"), "CalendarioPage"),
  });
  const briefingRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/briefing",
    component: lazyRouteComponent(() => import("./briefing"), "BriefingPage"),
  });
  const salaRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/sala",
    component: lazyRouteComponent(() => import("./sala"), "SalaPage"),
  });
  return [movimientosRoute, calendarioRoute, briefingRoute, salaRoute];
}
