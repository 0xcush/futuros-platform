// Legal stubs: terms of use + privacy. Linked from the marketing landing footer.
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";

export function buildLegalRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const terminosRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/terminos",
    component: lazyRouteComponent(() => import("./terminos"), "TerminosPage"),
  });
  const privacidadRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/privacidad",
    component: lazyRouteComponent(() => import("./privacidad"), "PrivacidadPage"),
  });
  return [terminosRoute, privacidadRoute];
}
