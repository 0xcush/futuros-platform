import { useQuery } from "@tanstack/react-query";
import type { GlobalInitiativesFile } from "./referentes";

/** Real data — cited, no demo banner. Same loader shape as every other surface. */
export const GLOBAL_INITIATIVES_PATH = "/data/colombia/real/global-initiatives.json";

/** Baked JSON, rebuilt at deploy time — same staleness the rest of the app uses. */
const STATIC_STALE = 5 * 60_000;

async function fetchJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: "default" });
  if (!r.ok) throw new Error(`fetch ${url} failed: ${r.status} ${r.statusText}`);
  return (await r.json()) as T;
}

export function useGlobalInitiatives() {
  return useQuery({
    queryKey: ["colombia", GLOBAL_INITIATIVES_PATH] as const,
    queryFn: () => fetchJson<GlobalInitiativesFile>(GLOBAL_INITIATIVES_PATH),
    staleTime: STATIC_STALE,
  });
}
