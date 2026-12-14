/**
 * Keeps the client auth guard off a /prensa/<slug> brief.
 *
 * AuthProvider (src/auth/AuthProvider.tsx) re-checks the session when the tab
 * becomes visible again (at most once a minute, `shouldRecheck`) and sends an
 * anonymous visitor to /login unless the path is in CLIENT_PUBLIC_PATHS. The
 * readers of a press brief have no Futuros account, so that re-check would
 * throw them onto the login wall after the tab spent a minute in the
 * background.
 *
 * While a brief is mounted we pin `lastCheckedAt` to +Infinity: then
 * `now - lastCheckedAt` is -Infinity, `shouldRecheck` is false and the focus
 * handler returns before it fetches or redirects. Any `load()` that stamps a
 * fresh time is pinned again synchronously (zustand notifies subscribers
 * inside `setState`). On release `lastCheckedAt` goes back to 0 ("never
 * checked"), so the next focus elsewhere in the app re-checks as usual.
 *
 * The edge wall stays the security boundary; this only stops a cosmetic
 * client redirect on a path the wall already lets through.
 */
interface PinnableStore {
  getState(): { lastCheckedAt: number };
  setState(partial: { lastCheckedAt: number }): void;
  subscribe(listener: () => void): () => void;
}

export const PINNED_CHECKED_AT = Number.POSITIVE_INFINITY;

export function pinSessionRecheck(store: PinnableStore): () => void {
  const pin = () => {
    if (store.getState().lastCheckedAt !== PINNED_CHECKED_AT) {
      store.setState({ lastCheckedAt: PINNED_CHECKED_AT });
    }
  };
  pin();
  const unsubscribe = store.subscribe(pin);
  return () => {
    unsubscribe();
    store.setState({ lastCheckedAt: 0 });
  };
}
