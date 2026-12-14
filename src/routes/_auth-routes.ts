// Auth routes: /login. Built with the same aggregator shape as _legal-routes.ts
// so __tree.tsx needs one spread. /invite/* lives in _cuenta-routes.ts.
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";
import { parseLoginSearch, type LoginSearch } from "@/auth/login-flow";

export function buildAuthRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const loginRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/login",
    validateSearch: (s: Record<string, unknown>): LoginSearch => parseLoginSearch(s),
    component: lazyRouteComponent(() => import("./login"), "LoginPage"),
  });
  return [loginRoute];
}
