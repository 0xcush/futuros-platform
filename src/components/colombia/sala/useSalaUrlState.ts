import { useCallback, useEffect, useRef, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { COLOMBIA_AFFECTED_DEPT_NAMES, type ColombiaAffectedDeptCode } from "@/types/colombia";

const PARAM_DEPT = "dept";
const PARAM_REPORT = "report";

const isDeptCode = (v: string | null): v is ColombiaAffectedDeptCode =>
  v != null && Object.prototype.hasOwnProperty.call(COLOMBIA_AFFECTED_DEPT_NAMES, v);

/**
 * `?dept=&report=` round-tripped through the URL, the same way /atlas keeps its
 * country and parameter selection.
 *
 * Same two guards as `useAtlasUrlSync`, for the same two reasons:
 *
 *  - History is never written while a route navigation is in flight. This page
 *    stays mounted through the pending phase of navigating away, and a
 *    replaceState landing in that window desyncs the router.
 *  - `replaceState`, not `push`: dragging the timeline across three snapshots
 *    should not bury the back button under three history entries.
 *
 * `reportId` stays null until the reader picks a snapshot, which is what lets
 * the page default to "newest" without writing a report id into every shared
 * link — a link to the newest balance must keep meaning "newest".
 */
export function useSalaUrlState() {
  const isNavigating = useRouterState({ select: (s) => s.isLoading });
  const [dept, setDept] = useState<ColombiaAffectedDeptCode | null>(null);
  const [reportId, setReportId] = useState<string | null>(null);
  const initialized = useRef(false);
  const lastWritten = useRef<string>("");

  useEffect(() => {
    const apply = () => {
      try {
        const u = new URL(window.location.href);
        const d = u.searchParams.get(PARAM_DEPT);
        setDept(isDeptCode(d) ? d : null);
        setReportId(u.searchParams.get(PARAM_REPORT));
      } catch {
        /* no window (SSR/tests) — defaults stand */
      }
    };
    apply();
    initialized.current = true;
    window.addEventListener("popstate", apply);
    return () => window.removeEventListener("popstate", apply);
  }, []);

  useEffect(() => {
    if (!initialized.current || isNavigating) return;
    try {
      const u = new URL(window.location.href);
      if (dept) u.searchParams.set(PARAM_DEPT, dept);
      else u.searchParams.delete(PARAM_DEPT);
      if (reportId) u.searchParams.set(PARAM_REPORT, reportId);
      else u.searchParams.delete(PARAM_REPORT);
      const next = `${u.pathname}${u.search}${u.hash}`;
      if (next === lastWritten.current || next === `${window.location.pathname}${window.location.search}${window.location.hash}`) {
        lastWritten.current = next;
        return;
      }
      lastWritten.current = next;
      window.history.replaceState(window.history.state, "", next);
    } catch {
      /* ignore — URL state is an enhancement, never a requirement */
    }
  }, [dept, reportId, isNavigating]);

  const selectDept = useCallback((code: ColombiaAffectedDeptCode | null) => setDept(code), []);
  const selectReport = useCallback((id: string | null) => setReportId(id), []);

  return { dept, reportId, selectDept, selectReport };
}
