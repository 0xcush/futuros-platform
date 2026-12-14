import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCitationsOptional } from "@/components/citations/CitationDrawer";
import type { SitrepsFile } from "@/lib/colombia-real-data";
import type { CatDdoTermsFile, PledgesFile, TrmFile } from "@/types/colombia-pledges";
import type { CitationsRealFile } from "@/lib/colombia-real-data";

/**
 * Data access for the international-response section — the REAL data, kept
 * apart from the fixture hooks in `shared/useColombiaData` on purpose: that
 * module is shared by all streams and lists the fixture paths; these three
 * files exist only in `public/data/colombia/real/` and everything they feed
 * renders with a citation instead of a demo banner.
 */

export const INTL_PATHS = {
  pledges: "/data/colombia/real/pledges.json",
  catDdoTerms: "/data/colombia/real/cat-ddo-terms.json",
  trm: "/data/colombia/real/trm.json",
  sitreps: "/data/colombia/real/sitreps.json",
  citationsReal: "/data/colombia/citations-real.json",
} as const;

const STATIC_STALE = 5 * 60_000;

async function fetchJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: "default" });
  if (!r.ok) throw new Error(`fetch ${url} failed: ${r.status} ${r.statusText}`);
  return (await r.json()) as T;
}

function useIntlFile<T>(path: string) {
  return useQuery({
    queryKey: ["colombia", path] as const,
    queryFn: () => fetchJson<T>(path),
    staleTime: STATIC_STALE,
  });
}

export const usePledges = () => useIntlFile<PledgesFile>(INTL_PATHS.pledges);
export const useCatDdoTerms = () => useIntlFile<CatDdoTermsFile>(INTL_PATHS.catDdoTerms);
export const useTrm = () => useIntlFile<TrmFile>(INTL_PATHS.trm);
export const useRealSitreps = () => useIntlFile<SitrepsFile>(INTL_PATHS.sitreps);

/**
 * Register the REAL-data sources so every `<Traced/>` marker in this section
 * resolves to the actual record (title, publisher, retrieval date, licence)
 * instead of a synthetic reconstruction. Idempotent: the registry merges by id.
 */
export function useRegisterRealCitations(): void {
  const registry = useCitationsOptional();
  const { data } = useIntlFile<CitationsRealFile>(INTL_PATHS.citationsReal);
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
        notes: c.note,
      })),
    );
  }, [data, registry]);
}
