import { useEffect } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useAtlasStore } from "@/store/atlasStore";
import { useTourStore } from "@/store/tourStore";
import { countryByIso } from "@/data/geographies";
import { atlasIsoFromPath, isAtlasPath } from "@/lib/atlas-route";

const PARAM_STATE = "state";
const PARAM_PARAMETER = "parameter";
/** Legacy URLs carried the country here. The route redirect drops it. */
const PARAM_COUNTRY_LEGACY = "country";
/**
 * One-shot tour trigger. AtlasPage strips it with a raw `replaceState` the
 * moment a deep-linked run opens, precisely so a refresh does not re-open the
 * tour — but the router's own location still holds it, so spreading the current
 * search below would republish `?tour=` into the URL the first time a selection
 * moved. It is never ours to write.
 */
const PARAM_TOUR = "tour";

/**
 * Atlas ↔ URL sync.
 *
 * The country lives in the PATH (`/atlas/<ISO3>`, see `atlas-route.ts`); the
 * state and the open parameter stay in the query, because they are selections
 * *within* a country page rather than pages of their own. Both directions go
 * through the router now: the previous implementation wrote the URL with a raw
 * `history.replaceState`, which is exactly why selecting a country produced no
 * history entry and Back walked out of /atlas altogether.
 *
 * History semantics, deliberate:
 *   - country change → PUSH. That is the navigation a reader made, and Back
 *     must return them to the region view (or to the previous country).
 *   - state / parameter toggle → REPLACE. Accordion toggles would otherwise
 *     bury the country page under a stack of Back presses.
 *
 * Both effects read the store through `getState()` instead of the subscribed
 * render values. They can run in the same commit — the hydrate effect calls a
 * store action and the push effect runs immediately after, still holding the
 * pre-action render values — and a stale read there would push the URL back to
 * the state the hydrate had just replaced, wiping a deep link on first paint.
 */
export function useAtlasUrlSync() {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const search = useRouterState({
    select: (s) => s.location.search as Record<string, unknown>,
  });
  // True while a route navigation is in flight. The atlas page stays mounted
  // through the pending phase of navigating *away* (most visibly when the
  // onboarding tour hops to the lazy /pilotos route), so we must not write
  // history during that window.
  const isNavigating = useRouterState({ select: (s) => s.isLoading });

  // The onboarding tour drives the atlas store directly (`tour/actions.ts`) and
  // re-issues `navigate({ to: step.route })` on every beat. Letting the two
  // directions below run under it would fight that orchestrator: the store
  // writes would push /atlas/<iso> and the next beat's navigate back to /atlas
  // would then hydrate the selection away mid-run. While a run is open the tour
  // owns both, exactly as it did before the country route existed. `tourOpen`
  // is a dependency of the push effect, so the moment a run closes the URL is
  // reconciled from whatever the tour left in the store.
  const tourOpen = useTourStore((s) => s.open);

  const countryIso = useAtlasStore((s) => s.countryIso);
  const stateCode = useAtlasStore((s) => s.stateCode);
  const openParameter = useAtlasStore((s) => s.openParameter);

  const urlIso = atlasIsoFromPath(pathname);
  const urlState = typeof search[PARAM_STATE] === "string" ? (search[PARAM_STATE] as string) : null;
  const urlParameter =
    typeof search[PARAM_PARAMETER] === "string" ? (search[PARAM_PARAMETER] as string) : null;

  // 1) URL → store. Runs on mount and on every router location change, which
  //    includes browser back/forward: TanStack updates its own location from
  //    popstate, so no separate listener is needed.
  //
  //    `tourOpen` is read fresh here and is deliberately NOT a dependency. As a
  //    dependency it would re-run this effect the moment a run CLOSES, and a
  //    tour that selected a country would then be undone by the country-less URL
  //    it never wrote — the atlas would snap back to the region view exactly as
  //    the visitor takes the wheel. On close it is the push effect below that
  //    must win, so only that one lists `tourOpen`.
  useEffect(() => {
    if (useTourStore.getState().open) return;
    if (!isAtlasPath(pathname)) return;
    const store = useAtlasStore.getState();

    if (urlIso !== store.countryIso) {
      if (urlIso) {
        store.selectCountry(urlIso);
        if (urlState) useAtlasStore.getState().selectState(urlState);
      } else {
        store.resetToRegion();
      }
    } else if (urlIso && urlState !== store.stateCode) {
      // Same country, the state moved (or was cleared).
      if (urlState) store.selectState(urlState);
      else store.selectCountry(urlIso);
    }

    const after = useAtlasStore.getState();
    if (urlParameter !== after.openParameter) {
      if (urlParameter) after.toggleParameter(urlParameter);
      else after.closeParameter();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see the note above:
    // `tourOpen` is read, never depended on.
  }, [pathname, urlIso, urlState, urlParameter]);

  // 2) store → URL. Every selection path funnels through the store (map click,
  //    countries list, breadcrumb, back chip, command palette), so this is the
  //    single place that turns a selection into a navigation.
  useEffect(() => {
    if (tourOpen) return;
    if (isNavigating) return;
    if (!isAtlasPath(pathname)) return;

    const store = useAtlasStore.getState();
    const nextIso = store.countryIso && countryByIso(store.countryIso) ? store.countryIso : null;
    const nextState = nextIso ? store.stateCode : null;
    const nextParameter = store.openParameter;

    const isoChanged = nextIso !== urlIso;
    if (!isoChanged && nextState === urlState && nextParameter === urlParameter) return;

    const nextSearch: Record<string, unknown> = { ...search };
    delete nextSearch[PARAM_COUNTRY_LEGACY];
    delete nextSearch[PARAM_TOUR];
    if (nextState) nextSearch[PARAM_STATE] = nextState;
    else delete nextSearch[PARAM_STATE];
    if (nextParameter) nextSearch[PARAM_PARAMETER] = nextParameter;
    else delete nextSearch[PARAM_PARAMETER];

    void navigate(
      nextIso
        ? ({
            to: "/atlas/$iso",
            params: { iso: nextIso },
            search: nextSearch,
            replace: !isoChanged,
          } as never)
        : ({ to: "/atlas", search: nextSearch, replace: !isoChanged } as never),
    );
  }, [
    countryIso,
    stateCode,
    openParameter,
    pathname,
    urlIso,
    urlState,
    urlParameter,
    search,
    isNavigating,
    tourOpen,
    navigate,
  ]);
}
