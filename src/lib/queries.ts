import { useQueries, useQuery } from "@tanstack/react-query";
import type { PilotIndexEntry } from "@/components/pilot/PilotCard";
import type { CaseStudyIndex } from "@/types/case-study";
import type { PersonaIndexEntry } from "@/types/persona-profile";
import type { FinancingInstrumentIndexEntry } from "@/types/financing-instrument";
import type {
  AIRunsBundle,
  Bill,
  PolicyProposal,
} from "@/components/governance/types";
import type { ResilienceData } from "@/lib/democracy-index";
import type { ResearchDocument, ResearchLibraryIndex } from "@/types/research-library";

/* ─── Query keys (co-located, single source of truth) ────────────────── */

export const queryKeys = {
  pilots: ["pilots", "index"] as const,
  financingInstruments: ["financing-instruments", "index"] as const,
  cases: ["cases", "index"] as const,
  personas: ["personas", "index"] as const,
  citations: ["citations"] as const,
  governanceProposals: ["governance", "proposals"] as const,
  governanceBills: ["governance", "bills"] as const,
  governanceRuns: ["governance", "ai-runs"] as const,
  oracleBills: ["oracle", "bills"] as const,
  marketsScreener: ["markets", "screener"] as const,
  insights: ["insights"] as const,
  elections: ["elections", "index"] as const,
  democracyResilience: ["democracy", "resilience"] as const,
  democracyDigitalFreedom: ["democracy", "digital-freedom"] as const,
  democracyOgp: ["democracy", "ogp"] as const,
  democracyHumanFreedom: ["democracy", "human-freedom"] as const,
  researchLibrary: ["research-library", "index"] as const,
  researchDocument: (slug: string) => ["research-library", "doc", slug] as const,
} as const;

/* ─── Tunables ───────────────────────────────────────────────────────── */

const STATIC_STALE = 5 * 60_000; // 5 min — baked JSON, rebuilt at deploy time
const FRESH_STALE = 60_000;      // 1 min — data that may change between builds

/* ─── Fetcher ────────────────────────────────────────────────────────── */

async function fetchJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: "default" });
  if (!r.ok) throw new Error(`fetch ${url} failed: ${r.status} ${r.statusText}`);
  return (await r.json()) as T;
}

/* ─── Personas index file shape (matches /data/personas/_index.json) ── */

interface PersonaIndexFile {
  count: number;
  generated_at: string;
  entries: PersonaIndexEntry[];
}

/* ─── Hooks ──────────────────────────────────────────────────────────── */

export function usePilotsIndex() {
  return useQuery({
    queryKey: queryKeys.pilots,
    queryFn: () => fetchJson<PilotIndexEntry[]>("/data/pilots/_index.json"),
    staleTime: STATIC_STALE,
  });
}

export function useFinancingInstrumentsIndex() {
  return useQuery({
    queryKey: queryKeys.financingInstruments,
    queryFn: () =>
      fetchJson<FinancingInstrumentIndexEntry[]>("/data/financing-instruments/_index.json"),
    staleTime: STATIC_STALE,
  });
}

export function useCasesIndex() {
  return useQuery({
    queryKey: queryKeys.cases,
    queryFn: () => fetchJson<CaseStudyIndex>("/data/cases/_index.json"),
    staleTime: STATIC_STALE,
  });
}

export function usePersonasIndex() {
  return useQuery({
    queryKey: queryKeys.personas,
    queryFn: () => fetchJson<PersonaIndexFile>("/data/personas/_index.json"),
    staleTime: STATIC_STALE,
  });
}

/* ─── Persona images manifest (Wikipedia-sourced thumbnails) ─────────── */

export interface PersonaImageEntry {
  id: string;
  src?: string;             // relative to /public, e.g. "personas/img/foo.jpg"
  source_url?: string;      // Wikipedia article URL (attribution)
  source_title?: string;
  lang?: string;
  status: "ok" | "cached" | "not_found" | "error";
}

interface PersonaImageManifest {
  generated_at: string;
  count: number;
  found: number;
  not_found: number;
  errored: number;
  entries: Record<string, PersonaImageEntry>;
}

export function usePersonaImages() {
  return useQuery({
    queryKey: ["personas", "images"] as const,
    queryFn: () => fetchJson<PersonaImageManifest>("/data/personas-images.json"),
    staleTime: STATIC_STALE,
    // Manifest may not exist on first deploys; treat as empty.
    retry: false,
    placeholderData: {
      generated_at: "",
      count: 0,
      found: 0,
      not_found: 0,
      errored: 0,
      entries: {},
    },
  });
}

/**
 * Combined governance index loader. Mirrors the three parallel fetches in
 * `/governance` (proposals, bills, ai-runs). `ai-runs` could change between
 * builds, so it gets the shorter `FRESH_STALE`.
 */
export function useGovernanceData() {
  const results = useQueries({
    queries: [
      {
        queryKey: queryKeys.governanceProposals,
        queryFn: () => fetchJson<PolicyProposal[]>("/data/policies/proposals.json"),
        staleTime: STATIC_STALE,
      },
      {
        queryKey: queryKeys.governanceBills,
        queryFn: () => fetchJson<Bill[]>("/data/legislation/bills.json"),
        staleTime: STATIC_STALE,
      },
      {
        queryKey: queryKeys.governanceRuns,
        queryFn: () => fetchJson<AIRunsBundle>("/data/ai-runs.json"),
        staleTime: FRESH_STALE,
      },
    ],
  });
  const [proposals, bills, runs] = results;

  return {
    data: {
      proposals: proposals.data,
      bills: bills.data,
      runs: runs.data,
    },
    isPending: results.some((r) => r.isPending),
    isError: results.some((r) => r.isError),
    error: results.find((r) => r.error)?.error ?? null,
    refetch: () => Promise.all(results.map((r) => r.refetch())),
  };
}

/** Oracle = bills.json (same source as governance, but its own surface). */
export function useOracleData() {
  return useQuery({
    queryKey: queryKeys.oracleBills,
    queryFn: () => fetchJson<Bill[]>("/data/legislation/bills.json"),
    staleTime: STATIC_STALE,
  });
}

/* ─── Citations (large ~2.3MB array, parse once per session) ─────────── */

export interface CitationEntry {
  id: string;
  title?: string;
  source?: string;
  year?: number | string;
  url?: string;
  retrieved_at?: string;
}

/**
 * Loads the full citations index. The file is ~2.3MB. It is only consumed
 * lazily, on first actual need — never prefetched at app boot — and only by
 * surfaces that genuinely want the whole corpus (e.g. /resumen's source count)
 * or as the per-country shard's fallback. Cached with Infinity stale/gc so it
 * parses exactly once per session; the (array | wrapped) shapes are normalised
 * here so callers get a flat list.
 *
 * NB: arbitrary citation-ID resolution (the SourceTrace drawer) does NOT use
 * this — it resolves from the in-memory CitationRegistry + the synchronous
 * source-registry fallback, so it never pulls this file.
 */
export function useCitations() {
  return useQuery({
    queryKey: queryKeys.citations,
    queryFn: async (): Promise<CitationEntry[]> => {
      const d = await fetchJson<
        CitationEntry[] | { citations?: CitationEntry[]; entries?: CitationEntry[] }
      >("/data/citations.json");
      return Array.isArray(d) ? d : (d.citations ?? d.entries ?? []);
    },
    staleTime: Infinity,
    gcTime: Infinity,
  });
}

/* ─── Elections index (briefing, calendario, governance) ───────────── */

export interface ElectionEntry {
  id?: string;
  iso3: string;
  title: string;
  date: string;
  level: string;
  status?: string;
  runoff_date?: string;
  body?: string;
  notes?: string;
  official_url?: string;
}

export interface ElectionsIndex {
  generated_at?: string;
  count?: number;
  entries: ElectionEntry[];
}

export function useElectionsIndex() {
  return useQuery({
    queryKey: queryKeys.elections,
    queryFn: () => fetchJson<ElectionsIndex>("/data/elections/_index.json"),
    staleTime: STATIC_STALE,
  });
}

/* ─── Markets screener + insights (briefing, movimientos, sala) ────── */

export function useMarketsScreener<T = unknown>() {
  return useQuery({
    queryKey: queryKeys.marketsScreener,
    queryFn: () => fetchJson<T>("/data/markets/screener-index.json"),
    staleTime: STATIC_STALE,
  });
}

export function useInsights<T = unknown>() {
  return useQuery({
    queryKey: queryKeys.insights,
    queryFn: () => fetchJson<T>("/data/insights/insights.json"),
    staleTime: STATIC_STALE,
  });
}

/**
 * Parallel loader for /briefing — screener + insights + elections. Mirrors
 * the three ad-hoc useEffect fetches; callers gate on `data` being complete.
 */
export function useBriefingData<TScreener = unknown, TInsights = unknown>() {
  const results = useQueries({
    queries: [
      {
        queryKey: queryKeys.marketsScreener,
        queryFn: () => fetchJson<TScreener>("/data/markets/screener-index.json"),
        staleTime: STATIC_STALE,
      },
      {
        queryKey: queryKeys.insights,
        queryFn: () => fetchJson<TInsights>("/data/insights/insights.json"),
        staleTime: STATIC_STALE,
      },
      {
        queryKey: queryKeys.elections,
        queryFn: () => fetchJson<ElectionsIndex>("/data/elections/_index.json"),
        staleTime: STATIC_STALE,
      },
    ],
  });
  const [screener, insights, elections] = results;

  return {
    data: {
      screener: screener.data,
      insights: insights.data,
      elections: elections.data,
    },
    isPending: results.some((r) => r.isPending),
    isError: results.some((r) => r.isError),
    error: results.find((r) => r.error)?.error ?? null,
    refetch: () => Promise.all(results.map((r) => r.refetch())),
  };
}

/* ─── Democracy observatory panels ───────────────────────────────────── */

export function useDemocracyResilience() {
  return useQuery({
    queryKey: queryKeys.democracyResilience,
    queryFn: () => fetchJson<ResilienceData>("/data/democracy/resilience.json"),
    staleTime: STATIC_STALE,
  });
}

export function useDigitalFreedom() {
  return useQuery({
    queryKey: queryKeys.democracyDigitalFreedom,
    queryFn: () => fetchJson<{ countries: unknown[] }>("/data/democracy/digital-freedom.json"),
    staleTime: STATIC_STALE,
  });
}

export function useOpenGov() {
  return useQuery({
    queryKey: queryKeys.democracyOgp,
    queryFn: () => fetchJson<{ countries: unknown[] }>("/data/democracy/ogp.json"),
    staleTime: STATIC_STALE,
  });
}

export function useHumanFreedom() {
  return useQuery({
    queryKey: queryKeys.democracyHumanFreedom,
    queryFn: () =>
      fetchJson<{ data_vintage_year: number; countries: Record<string, unknown> }>(
        "/data/democracy/human-freedom.json",
      ),
    staleTime: STATIC_STALE,
  });
}

export function useResearchLibraryIndex() {
  return useQuery({
    queryKey: queryKeys.researchLibrary,
    queryFn: () => fetchJson<ResearchLibraryIndex>("/data/research-library.json"),
    staleTime: STATIC_STALE,
  });
}

export function useResearchDocument(slug: string) {
  return useQuery({
    queryKey: queryKeys.researchDocument(slug),
    queryFn: () => fetchJson<ResearchDocument>(`/research/${encodeURIComponent(slug)}.json`),
    staleTime: STATIC_STALE,
    enabled: !!slug,
  });
}

/**
 * Per-country citation shard — the country Fuentes panel (and the country
 * brief export) only ever needs one country's ~250 rows, not the full ~6,855.
 * `scripts/split-citations.ts` emits public/data/citations/<iso>.json by the
 * same `-<iso>-` id rule CountrySources filters on; this hook fetches just that
 * shard (~30x smaller). If a shard is missing (e.g. a fresh deploy that hasn't
 * re-baked), it falls back to filtering the full file so the panel never breaks.
 */
export function useCountryCitations(iso: string) {
  return useQuery({
    queryKey: ["citations", "country", iso] as const,
    queryFn: async (): Promise<CitationEntry[]> => {
      const upper = iso.toUpperCase();
      try {
        const shard = await fetchJson<CitationEntry[]>(`/data/citations/${upper}.json`);
        if (Array.isArray(shard)) return shard;
      } catch {
        // fall through to full-file fallback
      }
      const d = await fetchJson<
        CitationEntry[] | { citations?: CitationEntry[]; entries?: CitationEntry[] }
      >("/data/citations.json");
      const all = Array.isArray(d) ? d : (d.citations ?? d.entries ?? []);
      const needle = `-${iso.toLowerCase()}-`;
      return all.filter((c) => (c.id ?? "").toLowerCase().includes(needle));
    },
    staleTime: Infinity,
    gcTime: Infinity,
    enabled: !!iso,
  });
}
