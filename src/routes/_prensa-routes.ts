// /prensa/$slug — confidential press briefs (password-gated per slug; the
// brief text comes from /api/prensa/content). Registered here so the route
// tree needs only one spread in __tree.tsx. Never linked from the site.
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";

export function buildPrensaRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const briefRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/prensa/$slug",
    component: lazyRouteComponent(() => import("./prensa"), "PrensaPage"),
  });
  return [briefRoute];
}
