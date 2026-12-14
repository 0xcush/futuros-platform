import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCitationsOptional } from "@/components/citations/CitationDrawer";
import type {
  AffectedZonesFile,
  AidShipmentsFile,
  CitationsColombiaFile,
  CollectionPointsFile,
  FondoLedgerFile,
  HouseholdsFile,
  MissingPersonsFile,
  PromisesFile,
  ReconstructionProjectsFile,
  ReliefProgramsFile,
  SheltersFile,
  SituationReport,
  SituationReportsFile,
} from "@/types/colombia";

/**
 * useColombiaData — the only way a Colombia surface reads data.
 *
 * Every hook takes its file path as an argument and uses that path as the query
 * key. That is the whole design: when the real data is baked as
 * `/data/colombia/real/…` behind the same schema, a surface switches source by
 * passing a different path, the cache keys stay disjoint, and no component
 * changes. Nothing here knows whether it is reading a fixture or a real file —
 * the envelope's `synthetic` flag tells the UI, not the loader.
 *
 * Shared by every Colombia surface. Read-only, no selectors beyond the trivial ones.
 */

export const COLOMBIA_FIXTURES = {
  situationReports: "/data/colombia/fixtures/situation-reports.json",
  affectedZones: "/data/colombia/fixtures/affected-zones.json",
  fondoLedger: "/data/colombia/fixtures/fondo-ledger.json",
  reconstructionProjects: "/data/colombia/fixtures/reconstruction-projects.json",
  reliefPrograms: "/data/colombia/fixtures/relief-programs.json",
  households: "/data/colombia/fixtures/households.json",
  missingPersons: "/data/colombia/fixtures/missing-persons.json",
  shelters: "/data/colombia/fixtures/shelters.json",
  aidShipments: "/data/colombia/fixtures/aid-shipments.json",
  collectionPoints: "/data/colombia/fixtures/collection-points.json",
  promises: "/data/colombia/fixtures/promises.json",
  citations: "/data/colombia/fixtures/citations-colombia.json",
} as const;

/** Baked JSON, rebuilt at deploy time — same staleness the rest of the app uses. */
const STATIC_STALE = 5 * 60_000;

async function fetchJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: "default" });
  if (!r.ok) throw new Error(`fetch ${url} failed: ${r.status} ${r.statusText}`);
  return (await r.json()) as T;
}

function useColombiaFile<T>(path: string) {
  return useQuery({
    queryKey: ["colombia", path] as const,
    queryFn: () => fetchJson<T>(path),
    staleTime: STATIC_STALE,
  });
}

export const useSituationReports = (path: string = COLOMBIA_FIXTURES.situationReports) =>
  useColombiaFile<SituationReportsFile>(path);

export const useAffectedZones = (path: string = COLOMBIA_FIXTURES.affectedZones) =>
  useColombiaFile<AffectedZonesFile>(path);

export const useFondoLedger = (path: string = COLOMBIA_FIXTURES.fondoLedger) =>
  useColombiaFile<FondoLedgerFile>(path);

export const useReconstructionProjects = (
  path: string = COLOMBIA_FIXTURES.reconstructionProjects,
) => useColombiaFile<ReconstructionProjectsFile>(path);

export const useReliefPrograms = (path: string = COLOMBIA_FIXTURES.reliefPrograms) =>
  useColombiaFile<ReliefProgramsFile>(path);

export const useHouseholds = (path: string = COLOMBIA_FIXTURES.households) =>
  useColombiaFile<HouseholdsFile>(path);

export const useMissingPersons = (path: string = COLOMBIA_FIXTURES.missingPersons) =>
  useColombiaFile<MissingPersonsFile>(path);

export const useShelters = (path: string = COLOMBIA_FIXTURES.shelters) =>
  useColombiaFile<SheltersFile>(path);

export const useAidShipments = (path: string = COLOMBIA_FIXTURES.aidShipments) =>
  useColombiaFile<AidShipmentsFile>(path);

export const useCollectionPoints = (path: string = COLOMBIA_FIXTURES.collectionPoints) =>
  useColombiaFile<CollectionPointsFile>(path);

export const usePromises = (path: string = COLOMBIA_FIXTURES.promises) =>
  useColombiaFile<PromisesFile>(path);

export const useColombiaCitations = (path: string = COLOMBIA_FIXTURES.citations) =>
  useColombiaFile<CitationsColombiaFile>(path);

/**
 * Newest report by `published_at`. Every KPI surface needs it and none of them
 * should re-implement the sort, because "latest" must mean the same thing on
 * the command center, the briefing and the pitch page.
 */
export function latestReport(reports: SituationReport[] | undefined): SituationReport | undefined {
  if (!reports?.length) return undefined;
  return [...reports].sort((a, b) => (a.published_at < b.published_at ? 1 : -1))[0];
}

/** The report immediately preceding `report`, for delta arrows. */
export function previousReport(
  reports: SituationReport[] | undefined,
  report: SituationReport | undefined,
): SituationReport | undefined {
  if (!reports?.length || !report) return undefined;
  const sorted = [...reports].sort((a, b) => (a.published_at < b.published_at ? 1 : -1));
  const i = sorted.findIndex((r) => r.report_id === report.report_id);
  return i >= 0 ? sorted[i + 1] : undefined;
}

/**
 * Load the Colombia source records into the platform's citation registry.
 *
 * The registry is a React context each surface fills from its own payload, so a
 * page that renders `<Traced cite="col-ungrd-balance-2026-08-12"/>` without
 * calling this gets the synthetic source-registry fallback instead — a made-up
 * title and publisher standing in as evidence for a real UNGRD figure. Every
 * Colombia surface with a `<Traced/>` marker calls it once at mount.
 */
export function useRegisterColombiaCitations(): void {
  const registry = useCitationsOptional();
  const { data } = useColombiaCitations();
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
