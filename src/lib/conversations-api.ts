// Typed fetchers for /api/conversations*. Same-origin JSON, the
// session cookie rides automatically. Every non-2xx becomes a
// ConversationsApiError carrying the status and the server's `error` code so
// the store can tell "signed out" (401) from "no database here" (503) from
// "someone else's thread" (404).

import type { ConversationMessage, ConversationSummary, PersistTurnPayload } from "@server/chat/types";

export class ConversationsApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
  ) {
    super(`conversations ${status} ${code}`);
    this.name = "ConversationsApiError";
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    credentials: "same-origin",
  });
  // Refuse non-JSON before reading the body. A scripted or hung transport that
  // returns an open stream (no Content-Type) would otherwise block forever on
  // `res.json()`, and the chat store's post-turn retry awaits this call.
  const ct = res.headers.get("content-type") ?? "";
  if (!ct.includes("application/json")) {
    try {
      await res.body?.cancel();
    } catch {
      /* already closed */
    }
    throw new ConversationsApiError(res.ok ? 502 : res.status, res.ok ? "invalid_json" : `http_${res.status}`);
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    const code = (body as { error?: string } | null)?.error ?? `http_${res.status}`;
    throw new ConversationsApiError(res.status, code);
  }
  return body as T;
}

export type ListScope = "personal" | "all";

export async function listConversations(opts: { scope: ListScope; q?: string; limit?: number }): Promise<ConversationSummary[]> {
  const p = new URLSearchParams({ org: opts.scope });
  if (opts.q?.trim()) p.set("q", opts.q.trim());
  if (opts.limit) p.set("limit", String(opts.limit));
  const r = await call<{ conversations: ConversationSummary[] }>(`/api/conversations?${p.toString()}`);
  return r.conversations;
}

export function getConversation(id: string): Promise<{ conversation: ConversationSummary; messages: ConversationMessage[] }> {
  return call(`/api/conversations/${encodeURIComponent(id)}`);
}

export function createConversation(body: { title?: string; turn?: PersistTurnPayload }): Promise<{ conversation: ConversationSummary; user_seq?: number; assistant_seq?: number | null }> {
  return call("/api/conversations", { method: "POST", body: JSON.stringify(body) });
}

export function renameConversation(id: string, title: string): Promise<{ conversation: ConversationSummary }> {
  return call(`/api/conversations/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ title }) });
}

export function setConversationVisibility(id: string, visibility: "private" | "org"): Promise<{ conversation: ConversationSummary }> {
  return call(`/api/conversations/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ visibility }) });
}

export function deleteConversation(id: string): Promise<{ ok: true }> {
  return call(`/api/conversations/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function persistTurn(id: string, payload: PersistTurnPayload): Promise<{ user_seq: number; assistant_seq: number | null }> {
  return call(`/api/conversations/${encodeURIComponent(id)}/messages`, { method: "POST", body: JSON.stringify(payload) });
}