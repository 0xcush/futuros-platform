/**
 * Allocator-panel routes (allocator sidecar). Registered from __tree.tsx.
 */
import { createRoute, lazyRouteComponent, type AnyRoute } from "@tanstack/react-router";

export function buildAllocatorRoutes(rootRoute: AnyRoute): AnyRoute[] {
  return [
    createRoute({
      getParentRoute: () => rootRoute,
      path: "/asignadores",
      component: lazyRouteComponent(() => import("./asignadores"), "AsignadoresPage"),
    }),
  ];
}
