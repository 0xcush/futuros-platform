// Aggregator for the multilateral / institutional layer. Registered here
// rather than inline in __tree.tsx.
//
// `/instituciones` — "Para instituciones": how Futuros plugs into what the
// multilateral system (BID, CAF, CEPAL, World Bank, UN, OECD) already runs,
// plus the standards-conformant open-data layer. Reachable via SECONDARY_NAV
// + ⌘K palette.
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";

export function buildInstitucionalRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const institucionesRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/instituciones",
    component: lazyRouteComponent(() => import("./instituciones"), "InstitucionesPage"),
  });
  return [institucionesRoute];
}
