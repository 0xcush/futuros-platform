// Aggregator for the subnational-temporal routes. Registered via a
// builder rather than inline in __tree.tsx.
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";

export function buildSubnationalRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const convergenciaRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/convergencia",
    component: lazyRouteComponent(() => import("./convergencia"), "ConvergenciaPage"),
  });
  return [convergenciaRoute];
}
