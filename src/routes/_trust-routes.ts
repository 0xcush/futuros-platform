// Aggregator for data-trust (Pillar 1) routes. Kept in its own builder rather than
// inline in __tree.tsx.
//
// `/contribuir` — the data trust's contribution front door: pledge data under explicit
// consent + a chosen license, receive a hash-verifiable (sha-256), on-chain-ready provenance receipt +
// reputation points, and see the public trust registry. Backed by /api/contribute.
//
// `/como-funciona` — the partner-facing technical walkthrough of how data is captured,
// verified, protected and published (public-data + contributed-data tracks, live labs).
//
// `/acceso` — prepaid API keys for programmatic Chat API + MCP (Stripe Checkout).
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";

export function buildTrustRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const contribuirRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/contribuir",
    component: lazyRouteComponent(() => import("./contribuir"), "ContribuirPage"),
  });
  const accesoRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/acceso",
    component: lazyRouteComponent(() => import("./acceso"), "AccesoPage"),
  });
  const comoFuncionaRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/como-funciona",
    component: lazyRouteComponent(() => import("./como-funciona"), "ComoFuncionaPage"),
  });
  return [contribuirRoute, accesoRoute, comoFuncionaRoute];
}
