import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCitations } from "@/components/citations/CitationDrawer";
import type { CitationsRealFile } from "@/lib/colombia-real-data";
import { REAL_DATA_PATHS } from "@/lib/colombia-real-data";
import type { ServicesStatusFile } from "./services";

/** Public path of the baked board. Real data — no demo banner, every figure cited. */
export const SERVICES_STATUS_PATH = "/data/colombia/real/services-status.json";

/** Baked JSON, rebuilt at deploy time — same staleness the rest of the app uses. */
const STATIC_STALE = 5 * 60_000;

async function fetchJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: "default" });
  if (!r.ok) throw new Error(`fetch ${url} failed: ${r.status} ${r.statusText}`);
  return (await r.json()) as T;
}

export function useServicesStatus() {
  return useQuery({
    queryKey: ["colombia", SERVICES_STATUS_PATH] as const,
    queryFn: () => fetchJson<ServicesStatusFile>(SERVICES_STATUS_PATH),
    staleTime: STATIC_STALE,
  });
}

/**
 * Load the REAL-data citation registry into the platform's citation context,
 * so every `<Traced/>`/`<CiteRef/>` marker on the board resolves to the actual
 * source record (bulletin URL, retrieval date) rather than a synthetic
 * reconstruction. The fixture-data registrar loads `citations-colombia.json`;
 * this one loads `citations-real.json` — the two registries are disjoint by id.
 */
export function useRegisterRealCitations(): void {
  const { registerCitations } = useCitations();
  const { data } = useQuery({
    queryKey: ["colombia", REAL_DATA_PATHS.citations] as const,
    queryFn: () => fetchJson<CitationsRealFile>(REAL_DATA_PATHS.citations),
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
        year: c.year,
        retrieved_at: c.retrieved_at,
        notes: c.note,
      })),
    );
  }, [data, registerCitations]);
}
