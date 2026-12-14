// Aggregator for the metrics-catalog (semantic-layer browser) route.
// Registered as a dedicated builder rather than inline in __tree.tsx.
// /diccionario — the data dictionary over public/data/metrics/registry.json.
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";

export function buildMetricsRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const diccionarioRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/diccionario",
    component: lazyRouteComponent(() => import("./diccionario"), "MetricsCatalogPage"),
  });
  const linajeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/linaje",
    component: lazyRouteComponent(() => import("./linaje"), "LinajePage"),
  });
  const confianzaRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/confianza",
    component: lazyRouteComponent(() => import("./confianza"), "ConfianzaPage"),
  });
  const indicesRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/indices",
    component: lazyRouteComponent(() => import("./indices"), "IndicesPage"),
  });
  const incertidumbreRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/incertidumbre",
    component: lazyRouteComponent(() => import("./incertidumbre"), "IncertidumbrePage"),
  });
  const ontologiaRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/ontologia",
    component: lazyRouteComponent(() => import("./ontologia"), "OntologiaPage"),
  });
  return [diccionarioRoute, linajeRoute, confianzaRoute, indicesRoute, incertidumbreRoute, ontologiaRoute];
}
