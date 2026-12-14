// Aggregator for the /pulso (social-pulse board) route. Registered as a dedicated
// builder rather than inline in __tree.tsx.
//
// /pulso — regional social-trend leaderboard over public/data/social-trends/_index.json
// (volume / velocity / sentiment per parameter × country, baked by bake-trends.ts).
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";

export function buildPulsoRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const pulsoRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/pulso",
    component: lazyRouteComponent(() => import("./pulso"), "PulsoPage"),
  });
  return [pulsoRoute];
}
