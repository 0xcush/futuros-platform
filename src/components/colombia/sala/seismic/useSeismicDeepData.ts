/**
 * useSeismicDeepData — loaders for the deep seismic layer bakes.
 *
 * Same pattern as `useColombiaData` (path-keyed react-query over baked JSON),
 * kept in this directory rather than added to the shared hook file so the
 * seismic module touches no shared surface. Also registers the real-data
 * citation records, because these files cite `citations-real.json` ids that
 * the sala page (which registers the fixture registry) does not know about.
 */

import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCitationsOptional } from "@/components/citations/CitationDrawer";
import type { CitationsRealFile } from "@/lib/colombia-real-data";
import { REAL_DATA_PATHS } from "@/lib/colombia-real-data";
import {
  SEISMIC_DEEP_PATHS,
  type DyfiFile,
  type PagerEstimatesFile,
  type SeismicCatalogFile,
  type ShakemapDepartmentsFile,
} from "./seismic-deep-model";

const STATIC_STALE = 5 * 60_000;

async function fetchJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: "default" });
  if (!r.ok) throw new Error(`fetch ${url} failed: ${r.status} ${r.statusText}`);
  return (await r.json()) as T;
}

function useRealFile<T>(path: string) {
  return useQuery({
    queryKey: ["colombia", path] as const,
    queryFn: () => fetchJson<T>(path),
    staleTime: STATIC_STALE,
  });
}

export const useSeismicCatalog = () => useRealFile<SeismicCatalogFile>(SEISMIC_DEEP_PATHS.catalog);
export const useShakemapDepartments = () =>
  useRealFile<ShakemapDepartmentsFile>(SEISMIC_DEEP_PATHS.departments);
export const usePagerEstimates = () => useRealFile<PagerEstimatesFile>(SEISMIC_DEEP_PATHS.pager);
export const useDyfi = () => useRealFile<DyfiFile>(SEISMIC_DEEP_PATHS.dyfi);

/**
 * Register `citations-real.json` into the platform citation registry, so a
 * `<Traced cite="col-usgs-…"/>` marker resolves to the real USGS record
 * instead of a synthetic source-registry reconstruction. Merging is additive;
 * calling this from more than one mounted component is harmless.
 */
export function useRegisterRealCitations(): void {
  const registry = useCitationsOptional();
  const { data } = useRealFile<CitationsRealFile>(REAL_DATA_PATHS.citations);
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
