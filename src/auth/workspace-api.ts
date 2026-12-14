// fetch wrappers for /api/preferences, /api/saved, /api/civic and the account
// endpoints. Same-origin, cookie-authenticated; every error becomes a
// WorkspaceApiError with the HTTP status so hooks can roll back optimistic state
// and the migration can tell a permanent 4xx from a transient failure.

import type { CivicGetResponse, CivicKind, CivicPublicRow, CivicSummaryRow, PreferenceKey, SavedItem, SavedKind } from "./workspace-types";

export class WorkspaceApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
  ) {
    super(`${status} ${code}`);
    this.name = "WorkspaceApiError";
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let code = "http_error";
    try {
      code = String(((await res.json()) as { error?: string }).error ?? code);
    } catch {
      /* non-JSON error body */
    }
    throw new WorkspaceApiError(res.status, code);
  }
  return (await res.json()) as T;
}

export const preferencesApi = {
  getAll: () => call<{ ok: true; preferences: Record<string, unknown> }>("GET", "/api/preferences").then((r) => r.preferences),
  set: (entries: Array<{ key: PreferenceKey; value: unknown }>, opts: { ifAbsent?: boolean } = {}) =>
    call<{ ok: true; accepted: string[]; rejected: Array<{ key: string; reason: string }> }>("POST", "/api/preferences", {
      entries,
      ...(opts.ifAbsent ? { if_absent: true } : {}),
    }),
};

export const savedApi = {
  list: <P>(kind: SavedKind) => call<{ ok: true; items: SavedItem<P>[] }>("GET", `/api/saved?kind=${kind}`).then((r) => r.items),
  create: <P>(input: { kind: SavedKind; name: string; payload: P }, opts: { ifAbsent?: boolean } = {}) =>
    call<{ ok: true; item: SavedItem<P> }>("POST", "/api/saved", { ...input, ...(opts.ifAbsent ? { if_absent: true } : {}) }).then((r) => r.item),
  update: <P>(id: string, patch: { name?: string; payload?: P }) => call<{ ok: true; item: SavedItem<P> }>("PUT", "/api/saved", { id, ...patch }).then((r) => r.item),
  remove: (id: string) => call<{ ok: true }>("DELETE", `/api/saved?id=${encodeURIComponent(id)}`),
};

export const civicApi = {
  get: (kind: CivicKind, target: string) => call<CivicGetResponse>("GET", `/api/civic?kind=${kind}&target=${encodeURIComponent(target)}`),
  summary: (kind: CivicKind, prefix: string) =>
    call<{ ok: true; summary: Record<string, CivicSummaryRow> }>("GET", `/api/civic?kind=${kind}&summary=${encodeURIComponent(prefix)}`).then((r) => r.summary),
  write: (kind: CivicKind, target: string, payload: Record<string, unknown>) =>
    call<{ ok: true; item: CivicPublicRow | null }>("POST", "/api/civic", { kind, target, payload }).then((r) => r.item),
  edit: (id: string, text: string) => call<{ ok: true; item: CivicPublicRow | null }>("PATCH", "/api/civic", { id, payload: { text } }).then((r) => r.item),
  revoke: (id: string) => call<{ ok: true }>("DELETE", `/api/civic?id=${encodeURIComponent(id)}`),
};

export const accountApi = {
  requestExport: () => call<{ ok: true; parts: number; expires_at: string }>("POST", "/api/account/export", {}),
  deleteAccount: (email: string) => call<{ ok: true; purge_after: string }>("POST", "/api/account/delete", { email }),
};
