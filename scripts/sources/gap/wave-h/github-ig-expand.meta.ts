import type { SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * GitHub Innovation Graph, expanded datasets (organizations, repositories,
 * economy_collaborators, languages, licenses). Reuses the built-in GITHUB
 * source (same publisher, same CC0 repo, same per-economy url_template), so
 * this module ships prefix rules only.
 *
 * The prefixes are deliberately specific: ingest prunes every citation whose id
 * starts with a run prefix + "-", so none of these may be a leading segment of
 * the core adapter's `github-developers-*` / `github-git-pushes-*` ids.
 */
export const SOURCES: SourceModule["SOURCES"] = {};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["github-collab-latam-", "GITHUB"],
  ["github-lang-python-", "GITHUB"],
  ["github-collab-us-", "GITHUB"],
  ["github-lic-mit-", "GITHUB"],
  ["github-repos-", "GITHUB"],
  ["github-orgs-", "GITHUB"],
];
