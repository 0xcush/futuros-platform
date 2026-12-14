import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import type { Citation } from "../../types/parameter";

/**
 * Citation registry — a tiny store that maps citation_id → Citation. Pages
 * register their parameter-payload citations on mount; chips and drawers
 * resolve from here. Kept separate from the drawer surfaces so providers
 * can compose without cycles.
 */
interface RegistryCtx {
  registerCitations: (cs: Citation[]) => void;
  resolve: (id: string) => Citation | undefined;
}

const Ctx = createContext<RegistryCtx | null>(null);

export function CitationRegistryProvider({ children }: { children: ReactNode }) {
  const [registry, setRegistry] = useState<Map<string, Citation>>(new Map());
  // Keys and probes are lowercased: citation ids are minted lowercase, but the
  // chat model sometimes upcases an ISO tail ([[cite:icr-BRA]]). The server's
  // grounding check accepts those case-insensitively, so the chip resolution
  // must too — otherwise the exact-case miss falls back to a synthetic record
  // (generic bucket label) instead of the real source. The corpus has zero
  // ids that differ only by case, so lowercasing cannot collide.
  const registerCitations = useCallback((cs: Citation[]) => {
    setRegistry((prev) => {
      const next = new Map(prev);
      cs.forEach((c) => next.set(c.id.toLowerCase(), c));
      return next;
    });
  }, []);
  const resolve = useCallback((id: string) => registry.get(id.toLowerCase()), [registry]);

  return (
    <Ctx.Provider value={{ registerCitations, resolve }}>{children}</Ctx.Provider>
  );
}

export function useCitationRegistry() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("CitationRegistryProvider missing");
  return ctx;
}
