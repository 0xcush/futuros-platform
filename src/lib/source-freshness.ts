/**
 * source-freshness.ts — per-source last_refreshed lookup for citation surfaces.
 *
 * Resolves a citation id to its freshness-ledger row — `sources["series:<KEY>"]`
 * in /data/refresh-meta.json, written by scripts/bake-source-ledger.ts — so the
 * citation UI can say when Futuros last harvested that source. The stamp is a
 * pull date (the newest citations.json retrieved_at aggregated per source),
 * never the publisher's release date, so copy must read "consultado", not
 * "publicado". Citations with no series row (external web-…, doc:/social:
 * lanes, generic buckets) get no stamp: absence is honest, fabrication isn't.
 */
import { useEffect, useState } from "react";
import { inferSourceKey, isExternalCitationId, isGenericSourceKey } from "./source-registry";

export interface SourceFreshnessRow {
  last_refreshed?: string;
  next_refresh_due?: string;
  cadence_months?: number | null;
  cadence_basis?: string;
}

type SourcesBlock = Record<string, SourceFreshnessRow | undefined>;

// One fetch per page load, shared by every citation surface. A failed fetch
// caches an empty block rather than retrying per hover.
let cache: SourcesBlock | null = null;
let inflight: Promise<SourcesBlock> | null = null;

function loadSources(): Promise<SourcesBlock> {
  if (cache) return Promise.resolve(cache);
  inflight ??= fetch("/data/refresh-meta.json")
    .then((r) => (r.ok ? r.json() : {}))
    .then((d: { sources?: SourcesBlock }) => (cache = d?.sources ?? {}))
    .catch(() => (cache = {}));
  return inflight;
}

export function sourceFreshnessFor(
  sources: SourcesBlock | null,
  citationId: string | undefined,
): SourceFreshnessRow | undefined {
  if (!sources || !citationId || isExternalCitationId(citationId)) return undefined;
  let key: string;
  try {
    key = inferSourceKey(citationId);
  } catch {
    return undefined;
  }
  // A generic bucket aggregates unrelated feeds — its ledger stamp would claim
  // a precision the id cannot support.
  if (key === "UNKNOWN" || isGenericSourceKey(key as Parameters<typeof isGenericSourceKey>[0])) return undefined;
  return sources[`series:${key}`];
}

/**
 * Ledger row for a citation's source, or undefined while loading / when the id
 * resolves to no series row. Server-side and portal-less test renders stay
 * empty (the effect never runs), so the stamp is strictly additive.
 */
export function useSourceFreshness(citationId: string | undefined): SourceFreshnessRow | undefined {
  const [row, setRow] = useState<SourceFreshnessRow | undefined>(() => sourceFreshnessFor(cache, citationId));
  useEffect(() => {
    if (!citationId) return;
    let live = true;
    loadSources().then((s) => {
      if (live) setRow(sourceFreshnessFor(s, citationId));
    });
    return () => {
      live = false;
    };
  }, [citationId]);
  return row;
}

/**
 * Harvest recency, judged against the source's OWN cadence.
 *
 * A flat clock is the wrong ruler for this stamp. CEPALSTAT and Banxico publish
 * annually, so a pull from 100 days ago is exactly on schedule; calling it
 * "stale" invents an alarm. IBGE, INEGI, DANE, INDEC and BCB publish monthly, so
 * that same 100-day-old pull has missed three cycles and a flat rule would show
 * nothing at all. The ledger already carries the ruler (`next_refresh_due`, or
 * `cadence_months` to derive it), so the verdict uses it.
 *
 * `unknown` when the row declares no cadence (`cadence_basis: "unavailable"`):
 * the date and its age still show, without a verdict we cannot support.
 *
 * This is about when WE last harvested, never about the vintage of the
 * observation itself. Observation age is a separate rule with a separate gate
 * (`STALE_AFTER_YEARS`, `check-vintage` and `check-freshness`).
 */
export type HarvestState = "current" | "due" | "overdue" | "unknown";

export interface HarvestStatus {
  /** YYYY-MM-DD of the last harvest */
  stamp: string;
  /** whole days since that harvest, never negative */
  ageDays: number;
  state: HarvestState;
}

const DAY_MS = 86_400_000;
const MONTH_MS = 30.44 * DAY_MS;

export function harvestStatus(
  row: SourceFreshnessRow | undefined,
  nowMs: number = Date.now(),
): HarvestStatus | undefined {
  const ts = Date.parse(row?.last_refreshed ?? "");
  if (!Number.isFinite(ts)) return undefined;
  const stamp = new Date(ts).toISOString().slice(0, 10);
  const ageDays = Math.max(0, Math.floor((nowMs - ts) / DAY_MS));

  const months = typeof row?.cadence_months === "number" && row.cadence_months > 0 ? row.cadence_months : null;
  const declaredDue = Date.parse(row?.next_refresh_due ?? "");
  const due = Number.isFinite(declaredDue) ? declaredDue : months != null ? ts + months * MONTH_MS : null;
  if (due == null) return { stamp, ageDays, state: "unknown" };

  if (nowMs <= due) return { stamp, ageDays, state: "current" };
  // One further cadence period of grace before a missed pull counts as a
  // missed cycle. With no stated cadence, the harvest window itself is the
  // period, so a due date derived from the ledger still gets one cycle.
  const period = months != null ? months * MONTH_MS : Math.max(due - ts, DAY_MS);
  return { stamp, ageDays, state: nowMs - due <= period ? "due" : "overdue" };
}
