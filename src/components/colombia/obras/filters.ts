import type {
  ColombiaDeptCode,
  ProjectSector,
  ProjectStatus,
  ReconstructionProject,
  RiskFlag,
} from "@/types/colombia";
import type { ProjectRiskFlag } from "./risk-rules";

/**
 * Filter state for the pipeline table, and the one function that applies it.
 *
 * `null` means "no restriction on this facet" rather than an empty set, so a
 * filter the reader never touched can never silently exclude everything. The
 * text query matches name, municipality and contractor together: those are the
 * three things a citizen actually knows about a work near them, and making them
 * pick which field to search in is the kind of interface that stops veeduría
 * before it starts.
 *
 * Kept pure and outside the component so the table's contents are testable
 * without rendering, and so the URL could carry this state later without a
 * rewrite.
 */
export interface ProjectFilterState {
  sector: ProjectSector | null;
  dept: ColombiaDeptCode | null;
  status: ProjectStatus | null;
  /** Show only works carrying a flag at or above this severity. */
  severity: RiskFlag["severity"] | null;
  query: string;
}

export const EMPTY_FILTERS: ProjectFilterState = {
  sector: null,
  dept: null,
  status: null,
  severity: null,
  query: "",
};

export function isFilterActive(f: ProjectFilterState): boolean {
  return Boolean(f.sector || f.dept || f.status || f.severity || f.query.trim());
}

/** Severities that satisfy a "at least this grave" filter. */
const AT_LEAST: Record<RiskFlag["severity"], RiskFlag["severity"][]> = {
  critical: ["critical"],
  warn: ["critical", "warn"],
  info: ["critical", "warn", "info"],
};

/**
 * Accent-insensitive, case-insensitive contains.
 *
 * Colombian place names are full of accents (Chocó, Quibdó, Calarcá) and nobody
 * types them into a search box. A search that misses "choco" is a search that
 * looks broken.
 */
function matches(haystack: string | undefined, needle: string): boolean {
  if (!haystack) return false;
  const norm = (s: string) =>
    s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return norm(haystack).includes(needle);
}

export function applyProjectFilters(
  projects: readonly ReconstructionProject[],
  filters: ProjectFilterState,
  flagsByProject: Map<string, ProjectRiskFlag[]>,
): ReconstructionProject[] {
  const q = filters.query
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  return projects.filter((p) => {
    if (filters.sector && p.sector !== filters.sector) return false;
    if (filters.dept && p.dept_code !== filters.dept) return false;
    if (filters.status && p.status !== filters.status) return false;
    if (filters.severity) {
      const wanted = AT_LEAST[filters.severity];
      const flags = flagsByProject.get(p.project_id) ?? [];
      if (!flags.some((f) => wanted.includes(f.severity))) return false;
    }
    if (q && !matches(p.name, q) && !matches(p.municipality, q) && !matches(p.contractor, q)) {
      return false;
    }
    return true;
  });
}
