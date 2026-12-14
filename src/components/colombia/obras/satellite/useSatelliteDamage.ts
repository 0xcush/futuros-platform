import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCitations } from "@/components/citations/CitationDrawer";
import {
  CITATIONS_REAL_PATH,
  SATELLITE_DAMAGE_PATH,
  type CitationsRealFile,
  type SatelliteDamageFile,
} from "./satellite-data";

/**
 * Load the baked EMSR916 activation surface, plus the real-data citation
 * records the panel's `<Traced/>` markers resolve against.
 *
 * The registration step matters: the obras page already registers the fixture
 * citations (`useObrasCitations`), but the satellite figures cite ids that live
 * in `citations-real.json` — without registering those too, the footnote on
 * "182 edificaciones afectadas" would resolve to a synthetic stand-in record
 * instead of the Copernicus activation page.
 */

const STATIC_STALE = 5 * 60_000;

async function fetchJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: "default" });
  if (!r.ok) throw new Error(`fetch ${url} failed: ${r.status} ${r.statusText}`);
  return (await r.json()) as T;
}

export function useSatelliteDamage() {
  return useQuery({
    queryKey: ["colombia", SATELLITE_DAMAGE_PATH] as const,
    queryFn: () => fetchJson<SatelliteDamageFile>(SATELLITE_DAMAGE_PATH),
    staleTime: STATIC_STALE,
  });
}

/** Register citations-real.json into the drawer registry. Idempotent (Map by id). */
export function useRealColombiaCitations(): void {
  const { registerCitations } = useCitations();
  const { data } = useQuery({
    queryKey: ["colombia", CITATIONS_REAL_PATH] as const,
    queryFn: () => fetchJson<CitationsRealFile>(CITATIONS_REAL_PATH),
    staleTime: STATIC_STALE,
  });

  useEffect(() => {
    if (!data?.citations?.length) return;
    registerCitations(
      data.citations.map((c) => ({
        id: c.id,
        source: c.source,
        title: c.title,
        url: c.url,
        retrieved_at: c.retrieved_at,
        year: c.year,
        notes: c.note,
      })),
    );
  }, [data, registerCitations]);
}
