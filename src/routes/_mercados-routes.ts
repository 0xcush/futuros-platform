// Aggregator for the /mercados (Business Intelligence investment screener)
// routes. Registered as a dedicated builder rather than inline in __tree.tsx.
//
// /mercados — cross-country investment screener over public/data/markets/
// screener-index.json (curated, cited investment panel). Reachable from the
// primary nav, SECONDARY_NAV and the ⌘K palette.
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";

export function buildMercadosRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const mercadosRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/mercados",
    component: lazyRouteComponent(() => import("./mercados"), "MercadosPage"),
  });
  const mercadosCountryRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/mercados/$iso",
    component: lazyRouteComponent(() => import("./mercados.$iso"), "MercadosCountryPage"),
  });
  return [mercadosRoute, mercadosCountryRoute];
}
