/**
 * Browser-local queues for the two demo workflows on /colombia/desaparecidos:
 * a family filing a report, and an analyst triaging a cross-match.
 *
 * Same pattern as `src/lib/local-queue.ts` (the /admin/buzon bridge) but on its
 * own keys, because these two queues belong to the demo and must not appear in
 * the platform's existing inbox. Nothing is ever transmitted: the whole point
 * of the demo is that a government can watch the workflow end to end before a
 * single real datum exists anywhere.
 *
 * ## Why the report form has no name field
 *
 * A public missing-persons index is scraped within hours of going live. The
 * fields captured here are exactly the ones a *public* index needs to work —
 * initials, age band, sex, municipality, last-seen note — and none of the ones
 * that would make it a directory of vulnerable people. In a real deployment the
 * identifying detail travels on the institutional channel to Medicina Legal and
 * the Fiscalía, never through this form. The demo models that split rather than
 * pretending it away.
 */

export const REPORT_QUEUE_KEY = "futuros_col_q_desaparecidos";
export const MATCH_DECISIONS_KEY = "futuros_col_match_decisions";

/** A report as a family would file it, minus everything that identifies anyone. */
export interface CaseReportDraft {
  id: string;
  ts: string;
  /** Initials only, e.g. "J.M." */
  initials: string;
  age_range: string;
  sex: "F" | "M" | "NR";
  dept_code: string;
  municipality: string;
  /** Free text: where and when the person was last seen. */
  last_seen: string;
  /** Who is filing: familiar / vecino / institución. */
  reporter_relation: string;
  /** How the institution should reach back: whatsapp / llamada / presencial. */
  contact_channel: string;
  lang: string;
  synthetic: true;
}

export type MatchDecision = "confirmado" | "descartado";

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
    window.dispatchEvent(new CustomEvent("futuros:queue", { detail: { key } }));
  } catch {}
}

export function readReports(): CaseReportDraft[] {
  const v = read<CaseReportDraft[]>(REPORT_QUEUE_KEY, []);
  return Array.isArray(v) ? v : [];
}

export function pushReport(item: CaseReportDraft): void {
  write(REPORT_QUEUE_KEY, [item, ...readReports()]);
}

export function clearReports(): void {
  write(REPORT_QUEUE_KEY, []);
}

export function readDecisions(): Record<string, MatchDecision> {
  const v = read<Record<string, MatchDecision>>(MATCH_DECISIONS_KEY, {});
  return v && typeof v === "object" ? v : {};
}

/** Setting a decision to `null` returns the match to the queue — every triage step is reversible. */
export function setDecision(matchId: string, decision: MatchDecision | null): void {
  const all = readDecisions();
  if (decision === null) delete all[matchId];
  else all[matchId] = decision;
  write(MATCH_DECISIONS_KEY, all);
}

export function clearDecisions(): void {
  write(MATCH_DECISIONS_KEY, {});
}

export function newDemoId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
}

/** Download any JSON payload — the export half of "the queue is yours, not ours". */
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
