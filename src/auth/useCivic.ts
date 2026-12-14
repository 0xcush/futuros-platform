import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { track } from "@/lib/analytics";
import { civicApi } from "./workspace-api";
import { useWorkspaceUser } from "./workspace-auth";
import type { CivicGetResponse, CivicKind, CivicSummaryRow } from "./workspace-types";

export const CIVIC_QUERY_ROOT = ["civic"] as const;
const key = (kind: CivicKind, target: string) => ["civic", kind, target] as const;

/**
 * One civic surface: the user's own act (`mine`) + the aggregate for `target`.
 * Writes are optimistic for the one-per-person kinds (vote, qvote, consensus):
 * `mine` and the counts move immediately, then the server copy replaces them.
 */
export function useCivic(kind: CivicKind, target: string) {
  const { user, pending } = useWorkspaceUser();
  const qc = useQueryClient();
  const qk = key(kind, target);
  const q = useQuery({ queryKey: qk, queryFn: () => civicApi.get(kind, target), enabled: !!user && !!target, staleTime: 30_000 });

  const writeM = useMutation({
    mutationFn: (payload: Record<string, unknown>) => civicApi.write(kind, target, payload),
    onMutate: async (payload) => {
      await qc.cancelQueries({ queryKey: qk });
      const prev = qc.getQueryData<CivicGetResponse>(qk);
      if (prev && (kind === "vote" || kind === "qvote" || kind === "consensus")) {
        const now = new Date().toISOString();
        const next: CivicGetResponse = { ...prev, mine: { id: prev.mine?.id ?? "tmp", kind, target, payload, created_at: now, mine: true } };
        if (kind === "vote" && prev.counts) {
          const counts = { ...prev.counts };
          const was = prev.mine?.payload.value as keyof typeof counts | undefined;
          const is = payload.value as keyof typeof counts;
          if (was && was in counts) counts[was] = Math.max(0, counts[was] - 1);
          if (is in counts) counts[is] += 1;
          next.counts = counts;
        }
        if (kind === "qvote" && typeof prev.count === "number" && !prev.mine) next.count = prev.count + 1;
        qc.setQueryData(qk, next);
      }
      return { prev };
    },
    onError: (_e, _v, ctx) => ctx?.prev && qc.setQueryData(qk, ctx.prev),
    onSuccess: () => track("civic_action", { kind, target_ns: target.split(":")[0] }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: qk });
      void qc.invalidateQueries({ queryKey: ["civic", "summary"] });
    },
  });

  const revokeM = useMutation({
    mutationFn: (id: string) => civicApi.revoke(id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: qk });
      const prev = qc.getQueryData<CivicGetResponse>(qk);
      if (prev) {
        const next: CivicGetResponse = { ...prev };
        if (prev.mine?.id === id) {
          next.mine = null;
          if (kind === "vote" && prev.counts) {
            const was = prev.mine.payload.value as keyof typeof prev.counts;
            next.counts = { ...prev.counts, [was]: Math.max(0, (prev.counts[was] ?? 1) - 1) };
          }
          if (kind === "qvote" && typeof prev.count === "number") next.count = Math.max(0, prev.count - 1);
        }
        if (prev.items) next.items = prev.items.filter((r) => r.id !== id);
        qc.setQueryData(qk, next);
      }
      return { prev };
    },
    onError: (_e, _v, ctx) => ctx?.prev && qc.setQueryData(qk, ctx.prev),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: qk });
      void qc.invalidateQueries({ queryKey: ["civic", "summary"] });
    },
  });

  const editM = useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) => civicApi.edit(id, text),
    onSettled: () => void qc.invalidateQueries({ queryKey: qk }),
  });

  const write = useCallback(async (payload: Record<string, unknown>) => { try { await writeM.mutateAsync(payload); } catch { /* rolled back */ } }, [writeM.mutateAsync]);
  const revoke = useCallback(async (id: string) => { try { await revokeM.mutateAsync(id); } catch { /* rolled back */ } }, [revokeM.mutateAsync]);
  const edit = useCallback(async (id: string, text: string) => { try { await editM.mutateAsync({ id, text }); } catch { /* unchanged */ } }, [editM.mutateAsync]);

  return { data: q.data ?? null, isLoaded: !pending && (!user || q.isSuccess), write, revoke, edit };
}

export function useCivicSummary(kind: "vote" | "amendment", prefix: string) {
  const { user, pending } = useWorkspaceUser();
  const q = useQuery({ queryKey: ["civic", "summary", kind, prefix] as const, queryFn: () => civicApi.summary(kind, prefix), enabled: !!user, staleTime: 30_000 });
  return { summary: (q.data ?? {}) as Record<string, CivicSummaryRow>, isLoaded: !pending && (!user || q.isSuccess) };
}
