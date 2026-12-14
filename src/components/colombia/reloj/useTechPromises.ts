import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCitationsOptional } from "@/components/citations/CitationDrawer";
import { loadColombiaReal, REAL_DATA_PATHS } from "@/lib/colombia-real-data";
import type { TechPromisesFile } from "./types";

/** Public path of the baked promises file (real data, manual_cited). */
export const TECH_PROMISES_PATH = "/data/colombia/real/promesas-tecnologicas.json";

/** Same staleness the rest of the Colombia suite uses for baked JSON. */
const STATIC_STALE = 5 * 60_000;

export function useTechPromises() {
  return useQuery({
    queryKey: ["colombia", TECH_PROMISES_PATH] as const,
    queryFn: async (): Promise<TechPromisesFile> => {
      const r = await fetch(TECH_PROMISES_PATH, { cache: "default" });
      if (!r.ok) throw new Error(`fetch ${TECH_PROMISES_PATH} failed: ${r.status}`);
      return (await r.json()) as TechPromisesFile;
    },
    staleTime: STATIC_STALE,
  });
}

/**
 * Register the REAL citation registry (`citations-real.json`) into the
 * platform's citation context, so every `<Traced/>` / `<CiteRef/>` marker on
 * this page resolves to the actual source record (title, publisher, URL)
 * instead of a synthetic fallback. Mirrors `useRegisterColombiaCitations`,
 * which serves the fixture data.
 */
export function useRegisterRelojCitations(): void {
  const registry = useCitationsOptional();
  const { data } = useQuery({
    queryKey: ["colombia", REAL_DATA_PATHS.citations] as const,
    queryFn: () => loadColombiaReal.citations(),
    staleTime: STATIC_STALE,
  });
  useEffect(() => {
    if (!data || !registry) return;
    registry.registerCitations(
      data.citations.map((c) => ({
        id: c.id,
        source: c.source,
        title: c.title,
        url: c.url,
        year: c.year,
        retrieved_at: c.retrieved_at,
      })),
    );
  }, [data, registry]);
}
