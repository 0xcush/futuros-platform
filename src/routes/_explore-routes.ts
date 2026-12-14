// Aggregator for the /explorar self-serve exploration workbench (SOW Phase 1).
// Registered as a dedicated builder rather than inline in __tree.tsx.
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";

export function buildExploreRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const explorarRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/explorar",
    component: lazyRouteComponent(() => import("./explorar"), "ExplorarPage"),
  });
  const indiceRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/indice",
    component: lazyRouteComponent(() => import("./indice"), "IndicePage"),
  });
  const correlacionesRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/correlaciones",
    component: lazyRouteComponent(() => import("./correlaciones"), "CorrelacionesPage"),
  });
  const similaresRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/similares",
    component: lazyRouteComponent(() => import("./similares"), "SimilaresPage"),
  });
  return [explorarRoute, indiceRoute, correlacionesRoute, similaresRoute];
}
