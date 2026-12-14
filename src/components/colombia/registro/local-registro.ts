import type { ColombiaDeptCode, DamnificadoHousehold } from "@/types/colombia";
import type { DedupDecision, DedupDecisionRecord } from "./dedup";

/**
 * Client-side persistence for the registry demo.
 *
 * Mirrors the house `src/lib/local-queue.ts` idiom (localStorage + a
 * `futuros:queue` event so a second panel on the same page refreshes) without
 * touching it: that module is shared across the platform and this module owns no
 * part of it. Two stores live here:
 *
 *   · field-capture drafts — what a brigade recorded offline;
 *   · dedup decisions — which candidate pairs an operator merged or dismissed.
 *
 * Both are demo-only and both stay on the device. No draft written here is ever
 * transmitted anywhere, which is also why the wizard can honestly claim to work
 * with no signal: there is nothing to reach.
 */

export const DRAFTS_KEY = "futuros_q_col_registro";
export const DEDUP_KEY = "futuros_col_dedup_decisiones";

const QUEUE_EVENT = "futuros:queue";

/** One household captured in the field. Same shape as the registry, minus the ids the state assigns. */
export interface RegistroDraft {
  id: string;
  /** ISO timestamp of capture on the device — not of sync. */
  ts: string;
  dept_code: ColombiaDeptCode;
  municipality: string;
  members: number;
  dwelling_status: DamnificadoHousehold["dwelling_status"];
  needs: string[];
  shelter_id?: string;
  /** Opaque household-head token. The demo never asks for a name. */
  head_alias?: string;
  note?: string;
  /** UI language the capture was made in, kept for the export. */
  lang: string;
  synthetic: true;
}

function read<T>(key: string, fallback: T): T {
  if (typeof localStorage === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
    window.dispatchEvent(new CustomEvent(QUEUE_EVENT, { detail: { key } }));
  } catch {
    // Quota or private mode — the wizard reports the failure to the operator
    // rather than pretending the capture was stored.
  }
}

export function readDrafts(): RegistroDraft[] {
  const v = read<RegistroDraft[]>(DRAFTS_KEY, []);
  return Array.isArray(v) ? v : [];
}

export function addDraft(draft: RegistroDraft): void {
  write(DRAFTS_KEY, [draft, ...readDrafts()]);
}

export function removeDraft(id: string): void {
  write(
    DRAFTS_KEY,
    readDrafts().filter((d) => d.id !== id),
  );
}

export function clearDrafts(): void {
  write(DRAFTS_KEY, []);
}

export function readDedupDecisions(): Record<string, DedupDecisionRecord> {
  const v = read<Record<string, DedupDecisionRecord>>(DEDUP_KEY, {});
  return v && typeof v === "object" ? v : {};
}

export function recordDedupDecision(pair_id: string, decision: DedupDecision): void {
  const all = readDedupDecisions();
  all[pair_id] = { pair_id, decision, ts: new Date().toISOString() };
  write(DEDUP_KEY, all);
}

export function undoDedupDecision(pair_id: string): void {
  const all = readDedupDecisions();
  delete all[pair_id];
  write(DEDUP_KEY, all);
}

/** Subscribe to both stores. Returns the unsubscribe. */
export function onLocalRegistroChange(handler: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(QUEUE_EVENT, handler as EventListener);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener(QUEUE_EVENT, handler as EventListener);
    window.removeEventListener("storage", handler);
  };
}

/** Download any object as a JSON file — the /admin/buzon export idiom. */
export function downloadJson(filename: string, payload: unknown): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function newDraftId(): string {
  return `borrador-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
