// /comparar: instrument comparator.
import { createRoute } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";
import { CompararPage } from "./comparar";

export function buildCompararRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const compararRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/comparar",
    component: CompararPage,
  });
  return [compararRoute];
}
