// Aggregator for the cross-source-validation route. Registered via a builder
// rather than inline in __tree.tsx.
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";

export function buildTriangulationRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const triangulacionRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/triangulacion",
    component: lazyRouteComponent(() => import("./triangulacion"), "TriangulacionPage"),
  });
  return [triangulacionRoute];
}
