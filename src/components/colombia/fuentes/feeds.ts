/**
 * feeds.ts — shapes and pure helpers for the situational-feed layer.
 *
 * One module, no React, imported from three places: the ingest script
 * (`scripts/colombia/ingest-feeds.ts`) that bakes the files, the panel
 * (`FuentesEnVivo.tsx`) that renders them, and the tests that hold both to the
 * same contract. The contract itself is small: every feed entry names its
 * source system, its publishing organisation, a date, and a URL a reader can
 * follow out — and no URL appears twice.
 */

import type { RealFile } from "@/lib/colombia-real-data";

/* ─── Unified feed ───────────────────────────────────────────────────────── */

/** The upstream system a feed entry came out of. */
export type FeedSource = "reliefweb" | "ifrc" | "gdacs";

export const FEED_SOURCES: readonly FeedSource[] = ["reliefweb", "ifrc", "gdacs"] as const;

/**
 * One record in the unified situational feed.
 *
 * Heterogeneous upstreams (an IFRC appeal, a GDACS alert, a ReliefWeb report)
 * flattened onto the four fields a feed list actually renders — source, org,
 * date, linked title — with the source-specific figures kept as optional
 * columns rather than forced into fake commonality.
 */
export interface FeedEntry {
  /** Stable id, prefixed by source system. */
  id: string;
  source: FeedSource;
  /** Record class within the source: "event", "appeal", "sitrep", "report", "alert". */
  kind: string;
  title: string;
  /** Publishing organisation, as the source names it. */
  org: string;
  /** ISO date the record was published or starts. */
  date: string;
  /** Outbound link. Unique across the feed — the dedupe key. */
  url: string;
  /** Document format as ReliefWeb classifies it: "Situation Report", "Map", "News and Press Release". */
  format?: string;
  /** Operation/appeal code, e.g. `MDRCO036`, or a GLIDE number. */
  code?: string;
  summary?: string;
}

export type FeedsFile = RealFile<"entries", FeedEntry>;

/* ─── IFRC appeal ────────────────────────────────────────────────────────── */

/** One IFRC emergency appeal linked to the earthquake operation. */
export interface IfrcAppealRow {
  /** Appeal code, e.g. `MDRCO036`. */
  code: string;
  name: string;
  /** "Emergency Appeal" | "DREF" | "International Appeal". */
  appeal_type?: string;
  status?: string;
  start_date: string;
  end_date?: string | null;
  /** Requested and funded amounts in {@link currency} — CHF, never COP/USD. */
  amount_requested: number | null;
  amount_funded: number | null;
  currency: string;
  /** People the operation intends to reach. */
  people_targeted: number | null;
  /** IFRC GO emergency the appeal is filed against. */
  event_id: number;
  url: string;
}

export type IfrcAppealFile = RealFile<"appeals", IfrcAppealRow>;

/* ─── GDACS ──────────────────────────────────────────────────────────────── */

/** One GDACS alert for the earthquake. */
export interface GdacsEventRow {
  event_id: number;
  episode_id: number;
  event_type: string;
  glide?: string;
  name: string;
  /** GDACS alert colour: "Green" | "Orange" | "Red". */
  alert_level: string;
  /** Event-level alert score (Red starts at 3). */
  alert_score: number | null;
  episode_alert_score: number | null;
  magnitude: number | null;
  depth_km: number | null;
  from_date: string;
  /**
   * People inside the MMI ≥ VII shaking area per the ShakeMap-based estimate
   * (`shakepop`), with the coarser rapid estimate (`rapidpop`) kept alongside.
   * Model outputs, not counts of affected people.
   */
  exposed_population_shakemap: number | null;
  exposed_population_rapid: number | null;
  /** GDACS's own phrasing of the exposure, e.g. "2 million (in MMI>=VII)". */
  exposure_note?: string;
  lat: number | null;
  lng: number | null;
  url: string;
}

export type GdacsFile = RealFile<"events", GdacsEventRow>;

/* ─── Citizen trackers ───────────────────────────────────────────────────── */

/**
 * A public counter snapshot from an external citizen platform.
 *
 * These are volunteer-run sites, not official registries — `official` is a
 * literal `false` in the type so no surface can render one as state data
 * without lying to the compiler first. Counters are transcribed exactly as the
 * site displays them, including when they do not sum.
 */
export interface ExternalTrackerRow {
  id: string;
  name: string;
  url: string;
  /** Always "plataforma ciudadana, no oficial" — the label the UI must show. */
  label_es: string;
  official: false;
  /** People registered on the platform. */
  registered: number | null;
  /** Cases the platform still lists as missing ("por localizar"). */
  missing: number | null;
  /** Cases the platform marks located ("localizadas"). */
  located: number | null;
  /** The site's own "last updated" text, verbatim. */
  site_updated_text?: string;
  /** "html_scrape" — read live from the page; "research_snapshot" — from the cited research record. */
  method: "html_scrape" | "research_snapshot";
}

export type ExternalTrackersFile = RealFile<"trackers", ExternalTrackerRow>;

/* ─── Public paths ───────────────────────────────────────────────────────── */

export const FEEDS_PATHS = {
  feeds: "/data/colombia/real/feeds.json",
  ifrcAppeal: "/data/colombia/real/ifrc-appeal.json",
  gdacs: "/data/colombia/real/gdacs.json",
  externalTrackers: "/data/colombia/real/external-trackers.json",
  citations: "/data/colombia/citations-real.json",
} as const;

/* ─── Pure helpers ───────────────────────────────────────────────────────── */

/**
 * Field-level validity of a feed entry. Returns the names of the fields that
 * fail, empty when the entry is sound — tests and the ingest both use it, so
 * "valid" means the same thing at bake time and at render time.
 */
export function feedEntryProblems(entry: Partial<FeedEntry>): string[] {
  const problems: string[] = [];
  const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
  if (!nonEmpty(entry.id)) problems.push("id");
  if (!entry.source || !FEED_SOURCES.includes(entry.source)) problems.push("source");
  if (!nonEmpty(entry.kind)) problems.push("kind");
  if (!nonEmpty(entry.title)) problems.push("title");
  if (!nonEmpty(entry.org)) problems.push("org");
  if (!nonEmpty(entry.date) || Number.isNaN(Date.parse(entry.date))) problems.push("date");
  if (!nonEmpty(entry.url) || !/^https?:\/\//.test(entry.url)) problems.push("url");
  return problems;
}

/**
 * Drop entries whose URL already appeared, keeping the first occurrence.
 *
 * The feed merges systems that republish each other (IFRC GO republishes UNGRD
 * bulletins; ReliefWeb republishes both), so the same document can arrive
 * twice. URL is the only identity they share.
 */
export function dedupeByUrl(entries: FeedEntry[]): FeedEntry[] {
  const seen = new Set<string>();
  const out: FeedEntry[] = [];
  for (const entry of entries) {
    if (seen.has(entry.url)) continue;
    seen.add(entry.url);
    out.push(entry);
  }
  return out;
}

/** Newest first, ties broken by id so the order is total and stable. */
export function sortFeed(entries: FeedEntry[]): FeedEntry[] {
  return [...entries].sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
}

/** Group a feed for rendering, in fixed source order, newest first inside each. */
export function groupBySource(entries: FeedEntry[]): Array<{ source: FeedSource; entries: FeedEntry[] }> {
  return FEED_SOURCES.map((source) => ({
    source,
    entries: sortFeed(entries.filter((e) => e.source === source)),
  })).filter((g) => g.entries.length > 0);
}
