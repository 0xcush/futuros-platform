// Governance subpages plus the Democracy & Rule-of-Law Observatory, each
// registered under /governance/... and the Spanish alias /gobernanza/...
// They are not part of the static tree in __tree.tsx, so callers that link to
// them use a plain anchor or cast the `to` prop.
import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";

/**
 * Each governance subpage is registered twice: once under `/governance/…` and
 * once under the Spanish alias `/gobernanza/…`. The English path stays
 * canonical so no shared link breaks. Both entries serve the same lazy
 * component: one page behind two paths, not two implementations.
 */
export function buildGovernanceRoutes(rootRoute: AnyRoute): AnyRoute[] {
  const governancePage = (segment: string, component: ReturnType<typeof lazyRouteComponent>) =>
    ["/governance", "/gobernanza"].map((prefix) =>
      createRoute({
        getParentRoute: () => rootRoute,
        path: `${prefix}/${segment}`,
        component,
      }),
    );

  return [
    ...governancePage(
      "elecciones",
      lazyRouteComponent(() => import("./governance.elecciones"), "EleccionesPage"),
    ),
    ...governancePage(
      "constitucional",
      lazyRouteComponent(() => import("./governance.constitucional"), "ConstitucionalPage"),
    ),
    ...governancePage(
      "ia",
      lazyRouteComponent(() => import("./governance.ia"), "IAGovernancePage"),
    ),
    ...governancePage(
      "regulacion",
      lazyRouteComponent(() => import("./governance.regulacion"), "RegulacionPage"),
    ),
    ...governancePage(
      "regulacion/instrumentos",
      lazyRouteComponent(() => import("./governance.regulacion.instrumentos"), "RegulacionInstrumentosPage"),
    ),
    ...governancePage(
      "cribado",
      lazyRouteComponent(() => import("./governance.cribado"), "CribadoPage"),
    ),
    ...governancePage(
      "observatorio",
      lazyRouteComponent(() => import("./governance.observatorio"), "ObservatorioPage"),
    ),
    ...governancePage(
      "observatorio/metodologia",
      lazyRouteComponent(
        () => import("./governance.observatorio.metodologia"),
        "ObservatorioMetodologiaPage",
      ),
    ),
  ];
}
