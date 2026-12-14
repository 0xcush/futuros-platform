// Pilot portfolio and instrument catalogue routes.
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";

export function buildPilotosRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const portfolioRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/pilotos/portfolio",
    component: lazyRouteComponent(
      () => import("./pilotos.portfolio"),
      "PilotosPortfolioPage",
    ),
  });
  const instrumentosRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/instrumentos",
    component: lazyRouteComponent(
      () => import("./instrumentos"),
      "InstrumentosPage",
    ),
  });
  return [portfolioRoute, instrumentosRoute];
}
