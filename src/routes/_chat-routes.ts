// /chat — account conversation history. Builder pattern mirrors
// _legal-routes.ts so __tree.tsx needs one spread.
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";

export function buildChatRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const chatRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/chat",
    component: lazyRouteComponent(() => import("./chat"), "ChatPage"),
  });
  return [chatRoute];
}