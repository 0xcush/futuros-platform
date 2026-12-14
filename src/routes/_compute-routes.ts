// Aggregator for the compute-sovereignty route. Registered via a builder rather than inline in __tree.tsx.
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";

export function buildComputeRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const route = createRoute({
    getParentRoute: () => rootRoute,
    path: "/soberania-computo",
    component: lazyRouteComponent(() => import("./soberania-computo"), "SoberaniaComputoPage"),
  });
  return [route];
}
