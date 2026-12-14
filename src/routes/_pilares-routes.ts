// Aggregator for the strategic-thesis route. Kept in its own builder rather than
// inline in __tree.tsx.
//
// `/pilares` — the platform thesis: the four strategic pillars (Fideicomiso de Datos →
// Modelo Soberano → Gobernanza y Democracia → Inteligencia de Frontera) as a single
// reinforcing flywheel. A "why/how" lens over the whole platform, distinct from the 10
// sectoral pillars. Canonical source: state/FOUR_PILLARS.md.
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";

export function buildPilaresRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const pilaresRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/pilares",
    component: lazyRouteComponent(() => import("./pilares"), "PilaresPage"),
  });
  return [pilaresRoute];
}
