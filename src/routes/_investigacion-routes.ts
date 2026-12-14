// /investigacion/* — the root is the Futuros Institute invitation landing
// (password-gated; program text comes from /api/investigacion/content), and
// the paper library lives at /investigacion/biblioteca. Registered here so the
// route tree needs only one spread in __tree.tsx.
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";

export function buildInvestigacionRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const bibliotecaRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/investigacion/biblioteca",
    component: lazyRouteComponent(() => import("./investigacion-biblioteca"), "InvestigacionPage"),
  });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/investigacion",
    component: lazyRouteComponent(() => import("./instituto"), "InstitutoPage"),
  });
  return [indexRoute, bibliotecaRoute];
}
