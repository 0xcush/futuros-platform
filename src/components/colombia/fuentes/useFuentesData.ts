/**
 * useFuentesData.ts — loaders for the situational-feed panel.
 *
 * Same pattern as `useColombiaData`: the file path is the query key, react-query
 * caches per path, and nothing here knows more than the envelope tells it. The
 * one extra job is registering `citations-real.json` into the platform citation
 * registry, because every `<Traced/>` marker in the panel resolves against that
 * registry — without this, a real IFRC figure would render with the synthetic
 * source-registry fallback standing in as its evidence.
 */

import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCitationsOptional } from "@/components/citations/CitationDrawer";
import type { CitationsRealFile } from "@/lib/colombia-real-data";
import {
  FEEDS_PATHS,
  type ExternalTrackersFile,
  type FeedsFile,
  type GdacsFile,
  type IfrcAppealFile,
} from "./feeds";

/** Baked JSON, rebuilt at deploy time — same staleness the rest of the app uses. */
const STATIC_STALE = 5 * 60_000;

async function fetchJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: "default" });
  if (!r.ok) throw new Error(`fetch ${url} failed: ${r.status} ${r.statusText}`);
  return (await r.json()) as T;
}

function useFuentesFile<T>(path: string) {
  return useQuery({
    queryKey: ["colombia", path] as const,
    queryFn: () => fetchJson<T>(path),
    staleTime: STATIC_STALE,
  });
}

export const useFeeds = () => useFuentesFile<FeedsFile>(FEEDS_PATHS.feeds);
export const useIfrcAppeal = () => useFuentesFile<IfrcAppealFile>(FEEDS_PATHS.ifrcAppeal);
export const useGdacs = () => useFuentesFile<GdacsFile>(FEEDS_PATHS.gdacs);
export const useExternalTrackers = () => useFuentesFile<ExternalTrackersFile>(FEEDS_PATHS.externalTrackers);

/**
 * Load the real-data citation registry (`citations-real.json`) into the
 * platform's citation context, so `<Traced cite="col-…"/>` markers on real
 * figures resolve to the actual source records the ingest scripts wrote.
 */
export function useRegisterColombiaRealCitations(): void {
  const registry = useCitationsOptional();
  const { data } = useFuentesFile<CitationsRealFile>(FEEDS_PATHS.citations);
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
