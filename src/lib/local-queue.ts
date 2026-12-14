// Typed localStorage queues for the demo's action bridge.
// In production, these would mirror to a backend; we keep everything client-side.

export type QueueId =
  | "futuros_q_pilots"
  | "futuros_q_intros"
  | "futuros_q_email_capture"
  | "futuros_q_votes";

export interface PilotSubmission {
  id: string;
  ts: string;
  name: string;
  email: string;
  country: string;
  parameter: string;
  abstract: string;
  lang: string;
}

export interface IntroRequest {
  id: string;
  ts: string;
  target: string;
  name: string;
  email: string;
  context: string;
  lang: string;
}

export interface EmailCapture {
  id: string;
  ts: string;
  email: string;
  source: string;
  lang: string;
}

export interface VoteRecord {
  id: string;
  ts: string;
  subjectId: string;
  voterId: string;
  delta: 1 | -1;
}

const ANON_COOKIE = "futuros_anon_id";

export function getAnonId(): string {
  if (typeof document === "undefined") return "anon-ssr";
  const m = document.cookie.match(/(?:^|;\s*)futuros_anon_id=([^;]+)/);
  if (m) return decodeURIComponent(m[1]);
  const id = `a-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
  // 1 year cookie
  const exp = new Date(Date.now() + 365 * 24 * 3600 * 1000).toUTCString();
  document.cookie = `${ANON_COOKIE}=${encodeURIComponent(id)}; expires=${exp}; path=/; SameSite=Lax`;
  return id;
}

function safeParse<T>(raw: string | null): T[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
}

export function readQueue<T>(key: QueueId): T[] {
  if (typeof localStorage === "undefined") return [];
  try {
    return safeParse<T>(localStorage.getItem(key));
  } catch {
    return [];
  }
}

export function writeQueue<T>(key: QueueId, items: T[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(items));
    // Notify listeners in the same tab
    window.dispatchEvent(new CustomEvent("futuros:queue", { detail: { key } }));
  } catch {}
}

export function pushQueue<T extends { id: string }>(key: QueueId, item: T): void {
  const items = readQueue<T>(key);
  items.unshift(item);
  writeQueue(key, items);
}

export function clearQueue(key: QueueId): void {
  writeQueue(key, []);
}

export function clearAllQueues(): void {
  const keys: QueueId[] = [
    "futuros_q_pilots",
    "futuros_q_intros",
    "futuros_q_email_capture",
    "futuros_q_votes",
  ];
  for (const k of keys) clearQueue(k);
}

export function newId(prefix = "x"): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
