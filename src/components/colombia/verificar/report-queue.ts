/**
 * Demo intake queue for «Reportar cuenta sospechosa».
 *
 * Same shape and same discipline as the fondo pledge queue: localStorage plus
 * a `futuros:queue` event so an open panel refreshes, and a JSON export so the
 * demo can show the hand-off artifact. Nothing reaches a network: an intake
 * that pretended to file real fraud reports would be worse than none.
 */

const KEY = "futuros_q_colombia_reportes_cuentas";

export interface SuspiciousReport {
  id: string;
  ts: string;
  /** The account / NIT / key / name being reported, as the citizen typed it. */
  value: string;
  /** Where it circulated: red social, QR, llamada, correo, otro. */
  seen_on: string;
  note?: string;
  /** Verdict the verifier gave when the report was filed, if it was consulted. */
  verdict?: string;
  lang: string;
}

function safeParse(raw: string | null): SuspiciousReport[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? (v as SuspiciousReport[]) : [];
  } catch {
    return [];
  }
}

export function readReports(): SuspiciousReport[] {
  if (typeof localStorage === "undefined") return [];
  try {
    return safeParse(localStorage.getItem(KEY));
  } catch {
    return [];
  }
}

function write(items: SuspiciousReport[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
    window.dispatchEvent(new CustomEvent("futuros:queue", { detail: { key: KEY } }));
  } catch {}
}

export function pushReport(report: SuspiciousReport): void {
  const items = readReports();
  items.unshift(report);
  write(items);
}

export function clearReports(): void {
  write([]);
}

export function newReportId(): string {
  return `rc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Download the queue as a JSON file, the /admin/buzon hand-off pattern. */
export function downloadReportsJson(filename: string, payload: unknown): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
