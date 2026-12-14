// Colombia "Sala de Crisis" suite: every /colombia/* surface.
//
// /colombia                              command center (UNGRD balance, affected zones, promise tracker)
// /colombia/fondo-milagro                public hash-chained ledger of contributions and disbursements
// /colombia/registro, /colombia/alivios  damnificados registry and relief-measure eligibility
// /colombia/desaparecidos, /albergues    person finder and shelter network
// /colombia/logistica                    humanitarian-logistics control tower
// /colombia/reconstruccion[/$projectId]  reconstruction scoreboard and per-project trace
// /colombia/briefing, /propuesta         daily brief and the government pitch page
// /colombia/verificar                    donation-channel verifier
// /colombia/reloj                        technology-promise clock
// /colombia/servicios                    infrastructure restoration board
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";

/** `?corte=<report_id>` time-travels the brief to a past situation snapshot. */
interface BriefingSearch {
  corte?: string;
}

/** `?presenter=1` runs the pitch as a self-advancing deck. */
interface PropuestaSearch {
  presenter?: string;
}

/** `?q=<value>` pre-runs a verification so a verdict is shareable by URL. */
interface VerificarSearch {
  q?: string;
}

export function buildColombiaRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const salaRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/colombia",
    component: lazyRouteComponent(() => import("./colombia.index"), "ColombiaSalaPage"),
  });

  const fondoMilagroRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/colombia/fondo-milagro",
    component: lazyRouteComponent(() => import("./colombia.fondo-milagro"), "FondoMilagroPage"),
  });

  const registroRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/colombia/registro",
    component: lazyRouteComponent(() => import("./colombia.registro"), "ColombiaRegistroPage"),
  });

  const aliviosRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/colombia/alivios",
    component: lazyRouteComponent(() => import("./colombia.alivios"), "ColombiaAliviosPage"),
  });


  const desaparecidos = createRoute({
    getParentRoute: () => rootRoute,
    path: "/colombia/desaparecidos",
    component: lazyRouteComponent(() => import("./colombia.desaparecidos"), "ColombiaDesaparecidosPage"),
  });

  const albergues = createRoute({
    getParentRoute: () => rootRoute,
    path: "/colombia/albergues",
    component: lazyRouteComponent(() => import("./colombia.albergues"), "ColombiaAlberguesPage"),
  });


  const logisticaRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/colombia/logistica",
    component: lazyRouteComponent(() => import("./colombia.logistica"), "ColombiaLogisticaPage"),
  });

  const reconstruccionRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/colombia/reconstruccion",
    component: lazyRouteComponent(
      () => import("./colombia.reconstruccion"),
      "ColombiaReconstruccionPage",
    ),
  });

  const reconstruccionDetailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/colombia/reconstruccion/$projectId",
    component: lazyRouteComponent(
      () => import("./colombia.reconstruccion.$projectId"),
      "ColombiaProjectPage",
    ),
  });


  const briefingRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/colombia/briefing",
    validateSearch: (search: Record<string, unknown>): BriefingSearch => ({
      corte: typeof search.corte === "string" ? search.corte : undefined,
    }),
    component: lazyRouteComponent(() => import("./colombia.briefing"), "ColombiaBriefingPage"),
  });

  const propuestaRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/colombia/propuesta",
    validateSearch: (search: Record<string, unknown>): PropuestaSearch => ({
      presenter: typeof search.presenter === "string" ? search.presenter : undefined,
    }),
    component: lazyRouteComponent(() => import("./colombia.propuesta"), "ColombiaPropuestaPage"),
  });


  const verificarRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/colombia/verificar",
    validateSearch: (search: Record<string, unknown>): VerificarSearch => ({
      q: typeof search.q === "string" && search.q ? search.q : undefined,
    }),
    component: lazyRouteComponent(() => import("./colombia.verificar"), "ColombiaVerificarPage"),
  });


  const relojRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/colombia/reloj",
    component: lazyRouteComponent(() => import("./colombia.reloj"), "ColombiaRelojPage"),
  });


  const serviciosRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/colombia/servicios",
    component: lazyRouteComponent(() => import("./colombia.servicios"), "ColombiaServiciosPage"),
  });

  return [
    salaRoute,
    fondoMilagroRoute,
    registroRoute,
    aliviosRoute,
    desaparecidos,
    albergues,
    logisticaRoute,
    reconstruccionRoute,
    reconstruccionDetailRoute,
    briefingRoute,
    propuestaRoute,
    verificarRoute,
    relojRoute,
    serviciosRoute,
  ];
}
