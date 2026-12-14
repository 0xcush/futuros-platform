// /deck — private investor deck. Registered here so the route tree needs
// only one spread in __tree.tsx.
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";

export function buildDeckRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const deckRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/deck",
    component: lazyRouteComponent(() => import("./deck"), "DeckPage"),
  });
  return [deckRoute];
}
