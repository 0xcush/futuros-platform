// Aggregator for the frontier-technology route. Registered via a builder
// rather than inline in __tree.tsx.
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";

export function buildFrontierRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const route = createRoute({
    getParentRoute: () => rootRoute,
    path: "/frontera",
    component: lazyRouteComponent(() => import("./frontera"), "FronteraPage"),
  });
  return [route];
}
