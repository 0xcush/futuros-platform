// Aggregator for the /inteligencia BI suite hub (Launchpad analog).
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";

export function buildHubRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const hubRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/inteligencia",
    component: lazyRouteComponent(() => import("./inteligencia"), "InteligenciaPage"),
  });
  return [hubRoute];
}
