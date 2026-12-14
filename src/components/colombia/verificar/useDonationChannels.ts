import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCitationsOptional } from "@/components/citations/CitationDrawer";
import { REAL_DATA_PATHS } from "@/lib/colombia-real-data";
import type { CitationsRealFile } from "@/lib/colombia-real-data";
import type { DonationChannelsFile } from "./types";

export const DONATION_CHANNELS_PATH = "/data/colombia/real/donation-channels.json";

/** Baked JSON, same staleness discipline as `useColombiaData`. */
const STATIC_STALE = 5 * 60_000;

async function fetchJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: "default" });
  if (!r.ok) throw new Error(`fetch ${url} failed: ${r.status} ${r.statusText}`);
  return (await r.json()) as T;
}

/** The verified donation-channel registry, real data with citations. */
export function useDonationChannels() {
  return useQuery({
    queryKey: ["colombia", DONATION_CHANNELS_PATH] as const,
    queryFn: () => fetchJson<DonationChannelsFile>(DONATION_CHANNELS_PATH),
    staleTime: STATIC_STALE,
  });
}

/**
 * Feed the REAL Colombia source records (citations-real.json) into the
 * platform's citation registry, so the `<Traced/>` markers on NITs and account
 * numbers resolve to the actual press articles instead of a synthetic
 * fallback. Idempotent: the registry is a Map keyed by id.
 */
export function useVerificarCitations(): void {
  const registry = useCitationsOptional();
  const { data } = useQuery({
    queryKey: ["colombia", REAL_DATA_PATHS.citations] as const,
    queryFn: () => fetchJson<CitationsRealFile>(REAL_DATA_PATHS.citations),
    staleTime: STATIC_STALE,
  });
  useEffect(() => {
    if (!data?.citations?.length || !registry) return;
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
