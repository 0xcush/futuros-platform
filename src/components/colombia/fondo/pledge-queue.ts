import type { CounterpartyType } from "@/types/colombia";

/**
 * The demo pledge queue for «Contribuir al Fondo».
 *
 * Same shape and same discipline as `src/lib/local-queue.ts` (localStorage +
 * a `futuros:queue` event so an open panel refreshes), kept in this
 * folder because the shared queue's `QueueId` union is owned by another module and
 * a demo surface has no business widening it.
 *
 * Nothing here reaches a network. The panel takes an intent to contribute — type,
 * amount, organization — and holds it locally so the pitch can show the intake
 * flow end to end without pretending to move money, which a fund that does not
 * legally exist yet obviously cannot do.
 */

const KEY = "futuros_q_fondo_pledges";

export interface FondoPledge {
  id: string;
  ts: string;
  donor_type: CounterpartyType;
  amount_cop: number;
  org: string;
  contact?: string;
  note?: string;
  /** UI language the pledge was made in — useful when routing a follow-up. */
  lang: string;
}

function safeParse(raw: string | null): FondoPledge[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? (v as FondoPledge[]) : [];
  } catch {
    return [];
  }
}

export function readPledges(): FondoPledge[] {
  if (typeof localStorage === "undefined") return [];
  try {
    return safeParse(localStorage.getItem(KEY));
  } catch {
    return [];
  }
}

function write(items: FondoPledge[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
    window.dispatchEvent(new CustomEvent("futuros:queue", { detail: { key: KEY } }));
  } catch {}
}

export function pushPledge(pledge: FondoPledge): void {
  const items = readPledges();
  items.unshift(pledge);
  write(items);
}

export function clearPledges(): void {
  write([]);
}

export function newPledgeId(): string {
  return `fm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Total pledged in this browser — the panel's only aggregate. */
export function pledgedTotal(items: FondoPledge[]): number {
  return items.reduce((a, p) => a + (Number.isFinite(p.amount_cop) ? p.amount_cop : 0), 0);
}
