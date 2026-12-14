// Aggregator for the climate-action route. Registered via a builder rather than inline in __tree.tsx.
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";

export function buildClimaRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const route = createRoute({
    getParentRoute: () => rootRoute,
    path: "/accion-climatica",
    component: lazyRouteComponent(() => import("./accion-climatica"), "AccionClimaticaPage"),
  });
  return [route];
}
