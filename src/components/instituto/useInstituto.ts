// The /investigacion state machine: access check, unlock, the ceremony clock,
// the gated content fetch and the lock. The intake POST lives in
// ./intake-submit.ts (one submitter per page session). The transitions are the
// pure reducer in ./state; this hook only owns the side effects.
//
// The unlock cookie (futuros_inv) is httpOnly and scoped to /api/investigacion,
// so it is never read here: every state comes from GET /access.

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { useReducedMotionSafe } from "@/components/colombia/shared/motion";
import type { AccessStatus, InstitutoContent, InstitutoLang } from "@/lib/instituto-content";
import {
  CEREMONY_TIMING,
  CONTENT_GRACE_MS,
  gateMessageFor,
  initialInstState,
  instReducer,
  type GateMessage,
  type Receipt,
} from "./state";

const API = "/api/investigacion";
const SEEN_KEY = "futuros_inv_seen";
const JSON_HEADERS = { "Content-Type": "application/json" } as const;

function readSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

function writeSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, "1");
  } catch {
    /* private mode */
  }
}

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

/** Shape check: enough to render every section without a crash. */
export function isContent(v: unknown): v is InstitutoContent {
  if (!v || typeof v !== "object") return false;
  const c = v as Partial<InstitutoContent>;
  return (
    c.version === 1 &&
    !!c.program &&
    !!c.gap &&
    Array.isArray(c.gap.leaders) &&
    !!c.themes &&
    Array.isArray(c.themes.items) &&
    !!c.flywheel &&
    Array.isArray(c.flywheel.steps) &&
    !!c.cycle &&
    Array.isArray(c.cycle.items) &&
    !!c.timeline &&
    Array.isArray(c.timeline.phases) &&
    !!c.join
  );
}

/** Unlock with the shared password. Returns null on success or the gate message. */
export async function postAccess(password: string): Promise<GateMessage | null> {
  try {
    const res = await fetch(`${API}/access`, {
      method: "POST",
      credentials: "same-origin",
      headers: JSON_HEADERS,
      body: JSON.stringify({ password }),
    });
    return res.status === 200 ? null : gateMessageFor(res.status);
  } catch {
    return "network";
  }
}

export function useInstituto(lang: InstitutoLang) {
  const reduced = useReducedMotionSafe();
  const [state, dispatch] = useReducer(instReducer, initialInstState);
  const [content, setContent] = useState<InstitutoContent | null>(null);
  const reqId = useRef(0);
  const langRef = useRef(lang);
  langRef.current = lang;
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;

  const loadContent = useCallback(async () => {
    const id = ++reqId.current;
    dispatch({ type: "contentLoading" });
    try {
      const res = await fetch(`${API}/content?lang=${encodeURIComponent(langRef.current)}`, { credentials: "same-origin" });
      if (id !== reqId.current) return;
      if (res.status === 401) {
        setContent(null);
        dispatch({ type: "contentLocked" });
        return;
      }
      const body = res.ok ? await readJson(res) : null;
      if (id !== reqId.current) return;
      if (isContent(body)) {
        setContent(body);
        dispatch({ type: "contentReady" });
      } else {
        dispatch({ type: "contentFailed" });
      }
    } catch {
      if (id === reqId.current) dispatch({ type: "contentFailed" });
    }
  }, []);

  // First paint: ask the server whether this browser is already unlocked.
  useEffect(() => {
    let cancel = false;
    (async () => {
      try {
        const res = await fetch(`${API}/access`, { credentials: "same-origin" });
        const body = (await readJson(res)) as Partial<AccessStatus> | null;
        if (cancel) return;
        const unlocked = res.ok && body?.unlocked === true;
        dispatch({
          type: "access",
          unlocked,
          available: body?.available !== false,
          seen: readSeen(),
          reduced: reducedRef.current,
        });
        if (unlocked) void loadContent();
      } catch {
        if (!cancel) dispatch({ type: "accessFailed" });
      }
    })();
    return () => {
      cancel = true;
    };
  }, [loadContent]);

  // The ceremony clock. One run per ceremony; a skip or an unmount clears it.
  const { view, mode } = state;
  useEffect(() => {
    if (view !== "ceremony" || mode === "reduced") return;
    const t = CEREMONY_TIMING[mode];
    const timers = [
      mode === "full" ? window.setTimeout(() => dispatch({ type: "advance", phase: "open" }), t.open) : 0,
      window.setTimeout(() => dispatch({ type: "advance", phase: "welcome" }), t.welcome),
      window.setTimeout(() => dispatch({ type: "end" }), t.end),
    ];
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [view, mode]);

  // Late content: hold the skeleton for CONTENT_GRACE_MS, then offer a retry.
  const loading = state.content === "loading";
  useEffect(() => {
    if (view !== "page" || !loading) return;
    const id = window.setTimeout(() => dispatch({ type: "contentLate" }), CONTENT_GRACE_MS);
    return () => window.clearTimeout(id);
  }, [view, loading]);

  // A language switch refetches the program text in that language.
  const unlockedView = view === "page" || view === "ceremony";
  const firstLang = useRef(true);
  useEffect(() => {
    if (firstLang.current) {
      firstLang.current = false;
      return;
    }
    if (unlockedView) void loadContent();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  const unlock = useCallback(
    async (password: string) => {
      dispatch({ type: "submit" });
      const message = await postAccess(password);
      if (message) {
        dispatch({ type: "unlockFailed", message });
        return;
      }
      writeSeen();
      dispatch({ type: "unlocked", reduced: reducedRef.current });
      void loadContent();
    },
    [loadContent],
  );

  const skip = useCallback(() => dispatch({ type: "skip" }), []);

  const lock = useCallback(async () => {
    try {
      await fetch(`${API}/access`, { method: "DELETE", credentials: "same-origin" });
    } catch {
      /* the cookie expires on its own; the page locks either way */
    }
    reqId.current++;
    setContent(null);
    dispatch({ type: "locked" });
  }, []);

  const joined = useCallback((receipt: Receipt) => dispatch({ type: "joined", receipt }), []);

  return { state, content, reduced, unlock, skip, retry: loadContent, lock, reauth: postAccess, joined } as const;
}
