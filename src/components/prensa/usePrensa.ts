// State machine for /prensa/$slug: checking → gate | page | notfound.
// Status and unlock talk to /api/prensa/access; the brief itself only ever
// arrives from /api/prensa/content, after the per-slug cookie is set.
import { useCallback, useEffect, useRef, useState } from "react";
import type { PrensaAccessStatus, PrensaBrief } from "@/lib/prensa-content";

export type PrensaMessage = "wrong" | "rate" | "unavailable" | "expired" | "network";

export type PrensaView = "checking" | "gate" | "loading" | "page" | "notfound";

export interface PrensaState {
  view: PrensaView;
  preparedFor: string | null;
  available: boolean;
  busy: boolean;
  message: PrensaMessage | null;
  brief: PrensaBrief | null;
}

const INITIAL: PrensaState = { view: "checking", preparedFor: null, available: true, busy: false, message: null, brief: null };

const q = (slug: string) => `?slug=${encodeURIComponent(slug)}`;

export function usePrensa(slug: string) {
  const [state, setState] = useState<PrensaState>(INITIAL);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const patch = useCallback((p: Partial<PrensaState>) => {
    if (alive.current) setState((s) => ({ ...s, ...p }));
  }, []);

  const loadBrief = useCallback(async () => {
    patch({ view: "loading" });
    try {
      const res = await fetch(`/api/prensa/content${q(slug)}`, { credentials: "same-origin", cache: "no-store" });
      if (res.status === 404) return patch({ view: "notfound" });
      if (res.status === 401) return patch({ view: "gate", busy: false, message: "expired", brief: null });
      if (res.status === 503) return patch({ view: "gate", busy: false, available: false, message: "unavailable" });
      if (res.status === 429) return patch({ view: "gate", busy: false, message: "rate" });
      if (!res.ok) return patch({ view: "gate", busy: false, message: "network" });
      const brief = (await res.json()) as PrensaBrief;
      patch({ view: "page", busy: false, message: null, brief });
    } catch {
      patch({ view: "gate", busy: false, message: "network" });
    }
  }, [patch, slug]);

  useEffect(() => {
    setState(INITIAL);
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/prensa/access${q(slug)}`, { credentials: "same-origin", cache: "no-store" });
        if (cancelled) return;
        if (res.status === 404) return patch({ view: "notfound" });
        if (!res.ok) return patch({ view: "gate", message: "network" });
        const st = (await res.json()) as PrensaAccessStatus;
        if (cancelled) return;
        patch({ preparedFor: st.preparedFor, available: st.available });
        if (st.unlocked) await loadBrief();
        else patch({ view: "gate", message: st.available ? null : "unavailable" });
      } catch {
        if (!cancelled) patch({ view: "gate", message: "network" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [slug, patch, loadBrief]);

  const unlock = useCallback(
    async (password: string) => {
      patch({ busy: true, message: null });
      try {
        const res = await fetch(`/api/prensa/access${q(slug)}`, {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password }),
        });
        if (res.ok) return void (await loadBrief());
        const message: PrensaMessage =
          res.status === 401 ? "wrong" : res.status === 429 ? "rate" : res.status === 503 ? "unavailable" : "network";
        if (res.status === 404) return patch({ view: "notfound", busy: false });
        patch({ busy: false, message, ...(message === "unavailable" ? { available: false } : {}) });
      } catch {
        patch({ busy: false, message: "network" });
      }
    },
    [patch, slug, loadBrief],
  );

  const lock = useCallback(async () => {
    try {
      await fetch(`/api/prensa/access${q(slug)}`, { method: "DELETE", credentials: "same-origin" });
    } catch {
      /* the cookie expires on its own */
    }
    patch({ view: "gate", brief: null, message: null, busy: false });
  }, [patch, slug]);

  return { state, unlock, lock };
}
