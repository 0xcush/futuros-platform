import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import type { Citation } from "../../types/parameter";
import { useCitationRegistry } from "./registry";
import { useSourceTrace } from "../SourceTrace";
import { track } from "@/lib/analytics";

/**
 * Back-compat shim: `useCitations()` still exposes register/resolve and an
 * `open(c)` method, but `open` now forwards to the unified SourceTrace
 * drawer instead of rendering a second drawer of its own. There is exactly
 * one drawer in the app.
 */
interface Ctx {
  open: (c: Citation) => void;
  close: () => void;
  registerCitations: (cs: Citation[]) => void;
  resolve: (id: string) => Citation | undefined;
}

const CitationCtx = createContext<Ctx | null>(null);

export function useCitations() {
  const ctx = useContext(CitationCtx);
  if (!ctx) throw new Error("CitationDrawerProvider missing");
  return ctx;
}

/** Non-throwing variant — for primitives (CiteRef) that may render on surfaces
 * (embeds, isolated widgets) where the provider isn't mounted. Returns null. */
export function useCitationsOptional() {
  return useContext(CitationCtx);
}

/**
 * Assumes a `CitationRegistryProvider` and `SourceTraceProvider` are mounted
 * above it. Pure shim — does not render a drawer.
 */
export function CitationDrawerProvider({ children }: { children: ReactNode }) {
  const { registerCitations, resolve } = useCitationRegistry();
  const { open: openTrace, close } = useSourceTrace();

  const open = useCallback(
    (c: Citation) => {
      // App-wide chokepoint for every citation/source click → high-signal
      // "is the visitor trust-checking the evidence?" engagement-depth event.
      track("source_click", { citation: c.id, source: c.source, year: c.year });
      // A bibliography row is a SOURCE, not a figure — the drawer's hero slot
      // is typeset for a number (`text-2xl tabular-nums`), so it stays empty
      // and the record's title goes to the value block's label instead.
      openTrace({
        citationId: c.id,
        value: "",
        year: c.year,
        label: c.title || c.id,
      });
    },
    [openTrace],
  );

  const value = useMemo(
    () => ({ open, close, registerCitations, resolve }),
    [open, close, registerCitations, resolve],
  );

  return <CitationCtx.Provider value={value}>{children}</CitationCtx.Provider>;
}
