// Account routes: profile, organization management, invitation accept, API keys, embed tokens.
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";

export function buildCuentaRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const cuentaRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/cuenta",
    component: lazyRouteComponent(() => import("./cuenta"), "CuentaPage"),
  });
  const organizacion = createRoute({
    getParentRoute: () => rootRoute,
    path: "/cuenta/organizacion",
    component: lazyRouteComponent(() => import("./cuenta.organizacion"), "CuentaOrganizacionPage"),
  });
  // /invite/* is public at the wall and in the client guard (public-paths.ts);
  // the page itself sends anonymous visitors through /login?next=/invite/<id>.
  const invite = createRoute({
    getParentRoute: () => rootRoute,
    path: "/invite/$id",
    component: lazyRouteComponent(() => import("./invite.$id"), "InvitePage"),
  });
  const claves = createRoute({
    getParentRoute: () => rootRoute,
    path: "/cuenta/claves",
    component: lazyRouteComponent(() => import("./cuenta.claves"), "CuentaClavesPage"),
  });
  const embeds = createRoute({
    getParentRoute: () => rootRoute,
    path: "/cuenta/embeds",
    component: lazyRouteComponent(() => import("./cuenta.embeds"), "CuentaEmbedsPage"),
  });
  return [cuentaRoute, organizacion, invite, claves, embeds];
}
