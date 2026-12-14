// Pure helpers for the /chat sidebar: day buckets + title search. No dates are
// formatted here (the buckets are i18n keys), so there is no locale to get
// wrong; the row timestamp itself is rendered by fmtDateShort(iso, lang).

export type GroupKey = "today" | "yesterday" | "week" | "month" | "older";

export const GROUP_ORDER: readonly GroupKey[] = ["today", "yesterday", "week", "month", "older"] as const;

export interface ConversationGroup<T> {
  key: GroupKey;
  items: T[];
}

const DAY_MS = 86_400_000;

function startOfLocalDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Calendar-day distance between `iso` and `now` in the viewer's local time. */
export function groupKeyFor(iso: string, now: Date = new Date()): GroupKey {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return "older";
  const days = Math.round((startOfLocalDay(now) - startOfLocalDay(t)) / DAY_MS);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return "week";
  if (days < 30) return "month";
  return "older";
}

export function groupConversationsByDay<T extends { last_message_at: string }>(rows: T[], now: Date = new Date()): ConversationGroup<T>[] {
  const sorted = rows.slice().sort((a, b) => (a.last_message_at < b.last_message_at ? 1 : a.last_message_at > b.last_message_at ? -1 : 0));
  const buckets = new Map<GroupKey, T[]>();
  for (const r of sorted) {
    const k = groupKeyFor(r.last_message_at, now);
    const list = buckets.get(k) ?? [];
    list.push(r);
    buckets.set(k, list);
  }
  return GROUP_ORDER.filter((k) => buckets.has(k)).map((k) => ({ key: k, items: buckets.get(k)! }));
}

function fold(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

export function filterByTitle<T extends { title: string }>(rows: T[], q: string): T[] {
  const needle = fold(q);
  if (!needle) return rows;
  return rows.filter((r) => fold(r.title).includes(needle));
}