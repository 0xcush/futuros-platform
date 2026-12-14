import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { preferencesApi } from "./workspace-api";
import { useWorkspaceUser } from "./workspace-auth";
import type { PreferenceKey } from "./workspace-types";

export const WORKSPACE_QUERY_ROOT = ["workspace"] as const;
export const PREFS_QUERY_KEY = ["workspace", "preferences"] as const;
type Prefs = Record<string, unknown>;

/**
 * One server-backed preference. The whole preference map is one query (one
 * round-trip per boot), writes are optimistic and roll back on error.
 * Before the user/query resolves, `fallback` is returned and isLoaded=false;
 * callers that would flash wrong UI (tour, coachmark) wait on isLoaded.
 */
export function usePreference<T>(key: PreferenceKey, fallback: T): [T, (next: T) => void, { isLoaded: boolean }] {
  const { user, pending } = useWorkspaceUser();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: PREFS_QUERY_KEY, queryFn: preferencesApi.getAll, enabled: !!user, staleTime: 5 * 60_000 });
  const m = useMutation({
    mutationFn: (entries: Array<{ key: PreferenceKey; value: unknown }>) => preferencesApi.set(entries),
    onMutate: async (entries) => {
      await qc.cancelQueries({ queryKey: PREFS_QUERY_KEY });
      const prev = qc.getQueryData<Prefs>(PREFS_QUERY_KEY);
      qc.setQueryData<Prefs>(PREFS_QUERY_KEY, (old) => ({ ...(old ?? {}), ...Object.fromEntries(entries.map((e) => [e.key, e.value])) }));
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) qc.setQueryData(PREFS_QUERY_KEY, ctx.prev);
    },
  });
  const mutate = m.mutate;
  const set = useCallback((next: T) => mutate([{ key, value: next }]), [key, mutate]);
  const value = (q.data && key in q.data ? q.data[key] : fallback) as T;
  // Anonymous visitors (public pages, wall disabled) never fetch: loaded = true.
  return [value, set, { isLoaded: !pending && (!user || q.isSuccess) }];
}
