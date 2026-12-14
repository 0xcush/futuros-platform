import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { track } from "@/lib/analytics";
import { savedApi } from "./workspace-api";
import { useWorkspaceUser } from "./workspace-auth";
import type { SavedItem, SavedKind, SingletonKind } from "./workspace-types";

const key = (kind: SavedKind) => ["workspace", "saved", kind] as const;

export function useSavedItems<P>(kind: SavedKind) {
  const { user, pending } = useWorkspaceUser();
  const qc = useQueryClient();
  const qk = key(kind);
  const q = useQuery({ queryKey: qk, queryFn: () => savedApi.list<P>(kind), enabled: !!user, staleTime: 60_000 });

  const createM = useMutation({
    mutationFn: (input: { name: string; payload: P }) => savedApi.create<P>({ kind, ...input }),
    onMutate: async (input) => {
      await qc.cancelQueries({ queryKey: qk });
      const prev = qc.getQueryData<SavedItem<P>[]>(qk) ?? [];
      const now = new Date().toISOString();
      const tmp: SavedItem<P> = { id: `tmp-${now}`, kind, name: input.name, payload: input.payload, created_at: now, updated_at: now };
      qc.setQueryData<SavedItem<P>[]>(qk, [tmp, ...prev.filter((r) => r.name !== input.name || input.name === "")]);
      return { prev };
    },
    onError: (_e, _v, ctx) => ctx && qc.setQueryData(qk, ctx.prev),
    onSuccess: () => track("saved_item_created", { kind }),
    onSettled: () => qc.invalidateQueries({ queryKey: qk }),
  });

  const updateM = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: { name?: string; payload?: P } }) => savedApi.update<P>(id, patch),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: qk });
      const prev = qc.getQueryData<SavedItem<P>[]>(qk) ?? [];
      qc.setQueryData<SavedItem<P>[]>(qk, prev.map((r) => (r.id === id ? { ...r, ...patch, updated_at: new Date().toISOString() } : r)));
      return { prev };
    },
    onError: (_e, _v, ctx) => ctx && qc.setQueryData(qk, ctx.prev),
    onSettled: () => qc.invalidateQueries({ queryKey: qk }),
  });

  const removeM = useMutation({
    mutationFn: (id: string) => savedApi.remove(id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: qk });
      const prev = qc.getQueryData<SavedItem<P>[]>(qk) ?? [];
      qc.setQueryData<SavedItem<P>[]>(qk, prev.filter((r) => r.id !== id));
      return { prev };
    },
    onError: (_e, _v, ctx) => ctx && qc.setQueryData(qk, ctx.prev),
    onSettled: () => qc.invalidateQueries({ queryKey: qk }),
  });

  const create = useCallback(
    async (input: { name: string; payload: P }) => {
      try {
        return await createM.mutateAsync(input);
      } catch {
        return null;
      }
    },
    [createM.mutateAsync],
  );
  const update = useCallback((id: string, patch: { name?: string; payload?: P }) => updateM.mutate({ id, patch }), [updateM.mutate]);
  const remove = useCallback((id: string) => removeM.mutate(id), [removeM.mutate]);

  return { items: q.data ?? [], isLoaded: !pending && (!user || q.isSuccess), create, update, remove };
}

/** watchlist / compare trays: exactly one row per user, payload is the value. */
export function useSingletonSaved<P>(kind: SingletonKind, fallback: P): [P, (next: P) => void, { isLoaded: boolean }] {
  const { items, isLoaded, create, update } = useSavedItems<P>(kind);
  const row = items[0];
  const set = useCallback(
    (next: P) => {
      // Before the account copy has loaded `next` was computed from the empty
      // fallback; writing it would clobber the saved list.
      if (!isLoaded) return;
      if (row && !row.id.startsWith("tmp-")) update(row.id, { payload: next });
      else void create({ name: "", payload: next });
    },
    [isLoaded, row?.id, create, update],
  );
  return [row ? row.payload : fallback, set, { isLoaded }];
}
