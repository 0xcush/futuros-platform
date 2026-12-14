import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Citation } from "../types/parameter";
import { useCitationRegistry } from "./citations/registry";
import { useFocusTrap } from "./ui/useFocusTrap";
import {
  deepLinkFor,
  extractGeography,
  extractYear,
  inferSourceKey,
  isGenericSourceKey,
  sourceFor,
} from "../lib/source-registry";
import { linkGradeFor, type CitationLinkGrade } from "../lib/cite-link-grade";
import { resolveIndicator } from "../lib/indicator-registry";
import { harvestStatus, useSourceFreshness } from "../lib/source-freshness";
import { useLang, useT } from "../i18n/I18nProvider";
import { pickLocalized } from "@/lib/localize-geo";
import { track } from "../lib/analytics";

export interface TraceTarget {
  // The literal figure as it was rendered. Empty when the drawer was opened
  // from a source row rather than from a number — the hero slot is a number's
  // slot, so it is left out rather than filled with a title.
  value: string;
  // Unit (e.g., "%", "años", "/100k", "USD")
  unit?: string;
  // Geography label (México, LATAM, Chile)
  geography?: string;
  // Underlying citation_id — the anchor into citations.json
  citationId: string;
  // Optional vintage year override
  year?: number;
  // Optional human label of what this number is
  label?: string;
}

interface FalsificationEntry {
  id: string;
  citation_id: string;
  claim: string;
  prior_value: string;
  corrected_value: string;
  date: string;
  diff: string;
  reason: string;
  source_url?: string;
}

interface FalsificationFile {
  version: string;
  description: string;
  entries: FalsificationEntry[];
}

interface Ctx {
  open: (t: TraceTarget) => void;
  close: () => void;
  /** Sends the report to the server intake (plus a local copy + analytics event).
   *  Resolves { delivered } so the UI can tell the truth about where it went. */
  reportInconsistency: (
    t: TraceTarget,
    note: string,
  ) => Promise<{ delivered: boolean }>;
}

const TraceCtx = createContext<Ctx | null>(null);

export function useSourceTrace() {
  const ctx = useContext(TraceCtx);
  if (!ctx) throw new Error("SourceTraceProvider missing");
  return ctx;
}

/** Non-throwing variant — see useCitationsOptional. Returns null off-tree. */
export function useSourceTraceOptional() {
  return useContext(TraceCtx);
}

const REPORT_QUEUE_KEY = "futuros.inconsistency.queue.v1";

/** What the drawer's Source section can honestly present for this citation.
 *  Pure, exported for tests.
 *
 *  `reconstructed`: no registry record backs this id. Everything shown is
 *  derived from the id string alone and the drawer must say so.
 *  `grade`: see linkGradeFor. A "portal" URL is a landing page and is labeled
 *  generic, never offered as the record link.
 *  `publisher` prefers the record's own source over a generic registry bucket
 *  or CURATED_LAW (those names describe the pipeline, not the institution). */
export function resolveTraceSource(
  citationId: string,
  cite: Citation | undefined,
): { url: string; grade: CitationLinkGrade; reconstructed: boolean; publisher: string } {
  const meta = sourceFor(citationId);
  // `||`, not `??`: a record whose url is "" must fall through to the
  // registry reconstruction, not render an <a href=""> to the current page.
  const url = cite?.url || deepLinkFor(citationId);
  const grade = linkGradeFor(citationId, cite?.url);
  const recordSource = cite?.source?.trim() ?? "";
  const key = inferSourceKey(citationId);
  // CURATED_LAW joins the generic buckets here: its name describes the
  // pipeline, not the issuing institution. Scoped locally so the serialized
  // source-registry stays untouched.
  const genericBucket = isGenericSourceKey(key) || key === "CURATED_LAW";
  const publisher = recordSource && genericBucket ? recordSource : meta.full;
  return { url, grade, reconstructed: !cite, publisher };
}

// Source tier is an English enum in the registry ("primary" | "secondary" |
// "curated"); the drawer must show a localized label, never the raw token.
const TIER_KEY: Record<string, string> = {
  primary: "components-SourceTrace.tier.primary",
  secondary: "components-SourceTrace.tier.secondary",
  curated: "components-SourceTrace.tier.curated",
};

export function SourceTraceProvider({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<TraceTarget | null>(null);
  const [falsifications, setFalsifications] = useState<FalsificationEntry[]>([]);
  const { resolve } = useCitationRegistry();

  useEffect(() => {
    let cancelled = false;
    fetch("/data/falsifications.json")
      .then((r) => (r.ok ? r.json() : { entries: [] }))
      .then((data: FalsificationFile) => {
        if (!cancelled) setFalsifications(data.entries ?? []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const open = useCallback((t: TraceTarget) => setActive(t), []);
  const close = useCallback(() => setActive(null), []);

  const reportInconsistency = useCallback(async (t: TraceTarget, note: string) => {
    // Local copy first (survives offline), then the two real transports: the
    // server intake endpoint and a PostHog event carrying the report text.
    try {
      const raw = localStorage.getItem(REPORT_QUEUE_KEY);
      const queue: Array<{
        target: TraceTarget;
        note: string;
        reported_at: string;
      }> = raw ? JSON.parse(raw) : [];
      queue.push({ target: t, note, reported_at: new Date().toISOString() });
      localStorage.setItem(REPORT_QUEUE_KEY, JSON.stringify(queue));
    } catch {
      /* ignore quota / disabled storage */
    }
    // Event props stay identifiers only. The visitor's note is delivered by
    // the server intake below — do not copy free text into PostHog.
    track("inconsistency_report", {
      citation_id: t.citationId,
      value: t.value,
      geography: t.geography,
    });
    try {
      const res = await fetch("/api/intake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "inconsistency",
          citation_id: t.citationId,
          value: t.value,
          unit: t.unit ?? "",
          geography: t.geography ?? "",
          label: t.label ?? "",
          note,
          page: typeof window !== "undefined" ? window.location.pathname : "",
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; persisted?: boolean; notified?: boolean };
      return { delivered: !!data.ok && (!!data.persisted || !!data.notified) };
    } catch {
      return { delivered: false };
    }
  }, []);

  const value = useMemo(() => ({ open, close, reportInconsistency }), [open, close, reportInconsistency]);

  const cite: Citation | undefined = active ? resolve(active.citationId) : undefined;
  const matchingFalsifications = useMemo(() => {
    if (!active) return [];
    return falsifications.filter((f) => f.citation_id === active.citationId);
  }, [active, falsifications]);

  return (
    <TraceCtx.Provider value={value}>
      {children}
      {active && (
        <Drawer
          target={active}
          cite={cite}
          falsifications={matchingFalsifications}
          onClose={close}
          onReport={reportInconsistency}
        />
      )}
    </TraceCtx.Provider>
  );
}

function Drawer({
  target,
  cite,
  falsifications,
  onClose,
  onReport,
}: {
  target: TraceTarget;
  cite: Citation | undefined;
  falsifications: FalsificationEntry[];
  onClose: () => void;
  onReport: (t: TraceTarget, note: string) => Promise<{ delivered: boolean }>;
}) {
  const t = useT();
  const { lang } = useLang();
  // idle → sending → sent (reached the server) | local (only this browser)
  const [reportState, setReportState] = useState<"idle" | "sending" | "sent" | "local">("idle");
  const [reportText, setReportText] = useState("");
  const panelRef = useRef<HTMLElement | null>(null);
  const labelId = useId();
  // Trap Tab inside the drawer + restore focus to the trigger on close.
  useFocusTrap(panelRef, true);
  const meta = sourceFor(target.citationId);
  const year = target.year ?? cite?.year ?? extractYear(target.citationId);
  const geography = target.geography ?? extractGeography(target.citationId);
  const { url, grade, reconstructed, publisher } = resolveTraceSource(target.citationId, cite);
  const retrievedAt = cite?.retrieved_at;

  const cacheStatus = retrievedAt
    ? freshness(retrievedAt, t)
    : { label: t("components-SourceTrace.fresh.no_stamp"), tone: "warn" as const };

  // Source-level pull stamp from the freshness ledger (refresh-meta.json):
  // when Futuros last harvested ANY series from this source. Complements the
  // per-citation retrieved_at above; absent when the id maps to no series row.
  // Judged against the source's own cadence, not the flat clock used for the
  // per-citation stamp: an annual source pulled 100 days ago is on schedule.
  const ledger = useSourceFreshness(target.citationId);
  const sourceStamp = harvestLabel(harvestStatus(ledger), t);

  return (
    <div
      className="fixed inset-0 z-[60] flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelId}
      onClick={onClose}
    >
      <div className="flex-1 bg-black/50" aria-hidden />
      <aside
        ref={panelRef}
        tabIndex={-1}
        className="w-full max-w-lg h-full bg-bg-elev border-l border-line p-6 overflow-y-auto scroll-thin outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-baseline justify-between mb-5">
          <div>
            <div id={labelId} className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-dim">
              {t("components-SourceTrace.drawer.kicker")}
            </div>
            <div className="font-mono text-xs text-cite mt-0.5">{target.citationId}</div>
          </div>
          <button
            type="button"
            className="text-xs text-ink-mute hover:text-ink"
            onClick={onClose}
            aria-label={t("components-SourceTrace.close")}
          >
            {t("components-SourceTrace.close")} ✕
          </button>
        </header>

        {/* Value block */}
        <section className="panel-soft p-4 mb-5">
          <div className="kicker text-ink-dim mb-1">
            {target.label ?? t("components-SourceTrace.value.label")}
          </div>
          {target.value && (
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-mono text-ink tabular-nums">{target.value}</span>
              {target.unit && (
                <span className="text-xs text-ink-mute font-mono">{target.unit}</span>
              )}
            </div>
          )}
          <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] font-mono text-ink-mute">
            {geography && (
              <>
                <span className="text-ink-dim">{t("components-SourceTrace.field.geography")}</span>
                <span>{geography}</span>
              </>
            )}
            {year && (
              <>
                <span className="text-ink-dim">{t("components-SourceTrace.field.year")}</span>
                <span>{year}</span>
              </>
            )}
            {target.unit && (
              <>
                <span className="text-ink-dim">{t("components-SourceTrace.field.unit")}</span>
                <span>{target.unit}</span>
              </>
            )}
          </div>
        </section>

        {/* Source */}
        <section className="mb-5">
          <h3 className="text-sm font-medium text-ink mb-2">{t("components-SourceTrace.section.source")}</h3>
          {reconstructed && (
            <p className="text-xs text-warn leading-relaxed mb-2">
              <span className="font-mono uppercase tracking-wide text-[10px] mr-2">
                {t("components-SourceTrace.source.reconstructed_tag")}
              </span>
              {t("components-SourceTrace.source.reconstructed")}
            </p>
          )}
          <div className="text-sm text-ink leading-relaxed">{publisher}</div>
          {cite?.title && cite.title !== publisher && (
            <div className="text-xs text-ink-mute mt-1">{cite.title}</div>
          )}
          <div className="text-xs text-ink-mute mt-1">
            {meta.agency} · {meta.jurisdiction}
          </div>
          <div className="mt-3">
            {grade === "portal" && (
              <div className="font-mono text-[10px] uppercase tracking-wide text-warn mb-1">
                {t("components-SourceTrace.link.portal")}
              </div>
            )}
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="font-mono text-xs text-cite hover:underline break-all"
            >
              {url} ↗
            </a>
          </div>
          <div className="mt-3 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1 text-[11px] font-mono">
            <span className="text-ink-dim">{t("components-SourceTrace.field.tier")}</span>
            <span className="text-ink-mute">
              {TIER_KEY[meta.tier] ? t(TIER_KEY[meta.tier]) : meta.tier}
            </span>
            <span className="text-ink-dim">{t("components-SourceTrace.field.cadence")}</span>
            <span className="text-ink-mute">{pickLocalized(meta, "cadence", lang)}</span>
            <span className="text-ink-dim">{t("components-SourceTrace.field.retrieved")}</span>
            <span className={cacheStatus.tone === "good" ? "text-good" : cacheStatus.tone === "warn" ? "text-warn" : "text-ink-mute"}>
              {cacheStatus.label}
            </span>
            {sourceStamp && (
              <>
                <span className="text-ink-dim">{t("components-SourceTrace.field.source_refreshed")}</span>
                <span className={sourceStamp.tone === "good" ? "text-good" : sourceStamp.tone === "warn" ? "text-warn" : "text-ink-mute"}>
                  {sourceStamp.label}
                </span>
              </>
            )}
          </div>
        </section>

        {/* Methodology */}
        <section className="mb-5">
          <h3 className="text-sm font-medium text-ink mb-2">{t("components-SourceTrace.section.methodology")}</h3>
          {(() => {
            const ind = resolveIndicator(target.citationId);
            if (ind) {
              return (
                <>
                  <div className="kicker text-ink-dim mb-1">{t("components-SourceTrace.indicator.label")} · {ind.wbCode ?? ind.id}</div>
                  <p className="text-xs text-ink-mute leading-relaxed">{pickLocalized(ind, "definition", lang)}</p>
                  {ind.caveats && (
                    <p className="text-xs text-warn leading-relaxed mt-2">
                      <span className="font-mono uppercase tracking-wide text-[10px] mr-2">{t("components-SourceTrace.indicator.caveat")}</span>
                      {pickLocalized(ind, "caveats", lang)}
                    </p>
                  )}
                  {ind.doc_url && (
                    <a
                      href={ind.doc_url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] text-cite hover:underline mt-2 inline-block font-mono break-all"
                    >
                      {t("components-SourceTrace.indicator.see_doc")}
                    </a>
                  )}
                  <details className="mt-3 text-[11px]">
                    <summary className="cursor-pointer text-ink-dim hover:text-ink-mute">
                      {t("components-SourceTrace.source.see_methodology", { acronym: meta.acronym })}
                    </summary>
                    <p className="text-ink-mute leading-relaxed mt-2">{pickLocalized(meta, "methodology", lang)}</p>
                  </details>
                </>
              );
            }
            return <p className="text-xs text-ink-mute leading-relaxed">{pickLocalized(meta, "methodology", lang)}</p>;
          })()}
          <a
            href="/metodologia"
            className="text-[11px] text-cite hover:underline mt-2 inline-block"
          >
            {t("components-SourceTrace.cta.full_protocol")}
          </a>
        </section>

        {/* Falsification log */}
        <section className="mb-5">
          <h3 className="text-sm font-medium text-ink mb-2">{t("components-SourceTrace.section.falsification")}</h3>
          {falsifications.length === 0 ? (
            <div className="text-[11px] text-ink-dim font-mono">
              {t("components-SourceTrace.falsification.empty")}
            </div>
          ) : (
            <ul className="space-y-3">
              {falsifications.map((f) => (
                <li key={f.id} className="panel-soft p-3 text-xs">
                  <div className="flex items-baseline justify-between mb-1">
                    <span className="font-mono text-ink-mute">{f.date}</span>
                    <span className="font-mono text-warn">{f.diff}</span>
                  </div>
                  <div className="text-ink mb-1">{f.claim}</div>
                  <div className="font-mono text-[10px] text-ink-dim mb-2">
                    <span className="text-bad line-through">{f.prior_value}</span>
                    {" → "}
                    <span className="text-good">{f.corrected_value}</span>
                  </div>
                  <div className="text-ink-mute leading-relaxed">{f.reason}</div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Report inconsistency */}
        <section>
          <h3 className="text-sm font-medium text-ink mb-2">{t("components-SourceTrace.report.title")}</h3>
          {reportState === "sent" ? (
            <div className="text-xs text-good font-mono">
              {t("components-SourceTrace.report.sent")}
            </div>
          ) : reportState === "local" ? (
            <div className="text-xs text-warn font-mono">
              {t("components-SourceTrace.report.local")}
            </div>
          ) : (
            <>
              <textarea
                value={reportText}
                onChange={(e) => setReportText(e.target.value)}
                placeholder={t("components-SourceTrace.report.placeholder")}
                className="w-full text-xs font-mono bg-bg border border-line p-2 rounded text-ink placeholder:text-ink-dim focus:border-accent focus:outline-none"
                rows={3}
              />
              <button
                type="button"
                disabled={reportText.trim().length < 4 || reportState === "sending"}
                onClick={() => {
                  setReportState("sending");
                  void onReport(target, reportText.trim()).then(({ delivered }) => {
                    setReportState(delivered ? "sent" : "local");
                  });
                }}
                className="mt-2 text-xs font-mono px-3 py-1.5 border border-line text-ink hover:border-accent disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {reportState === "sending"
                  ? t("components-SourceTrace.report.sending")
                  : t("components-SourceTrace.report.submit")}
              </button>
            </>
          )}
        </section>
      </aside>
    </div>
  );
}

const HARVEST_KEY: Record<string, string> = {
  current: "components-SourceTrace.harvest.current",
  due: "components-SourceTrace.harvest.due",
  overdue: "components-SourceTrace.harvest.overdue",
};

/**
 * Renders a cadence-judged harvest stamp. `unknown` prints the date and age
 * with no verdict, because the ledger row declares no cadence to judge against.
 */
function harvestLabel(
  status: ReturnType<typeof harvestStatus>,
  t: (k: string) => string,
): { label: string; tone: "good" | "warn" | "neutral" } | null {
  if (!status) return null;
  const base = `${status.stamp} · ${status.ageDays}d`;
  const key = HARVEST_KEY[status.state];
  if (!key) return { label: base, tone: "neutral" };
  const tone = status.state === "current" ? "good" : status.state === "overdue" ? "warn" : "neutral";
  return { label: `${base} (${t(key)})`, tone };
}

function freshness(
  retrievedAt: string,
  t: (k: string) => string,
): { label: string; tone: "good" | "warn" | "neutral" } {
  const ts = Date.parse(retrievedAt);
  if (!Number.isFinite(ts)) return { label: retrievedAt, tone: "neutral" };
  const ageMs = Date.now() - ts;
  const ageDays = Math.floor(ageMs / 86400000);
  const stamp = new Date(ts).toISOString().slice(0, 10);
  if (ageDays <= 7) return { label: `${stamp} · ${ageDays}d (${t("components-SourceTrace.fresh.fresh")})`, tone: "good" };
  if (ageDays <= 90) return { label: `${stamp} · ${ageDays}d`, tone: "neutral" };
  return { label: `${stamp} · ${ageDays}d (${t("components-SourceTrace.fresh.stale")})`, tone: "warn" };
}
