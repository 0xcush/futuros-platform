// Flag evaluation — the policy half of the detector. Pure: given the window
// counts before/after one request plus that request's classification, decide
// which flags just FIRED. Firing is edge-triggered (a threshold crossing, or a
// compound condition turning true), so a sustained scrape emits each flag once
// per window, not once per request — PostHog volume stays bounded without any
// sampling.
//
// Threshold defaults are derived from the real shape of this site, not pulled
// from the air (counts as of 2026-08; see server/scrape/README.md for the
// rationale table and re-derivation instructions):
//   • ~90 app routes exist and ALL serve the same /spa.html shell, so a human
//     hits the server for a handful of page paths per session (first load +
//     hard refreshes). 30 distinct page paths in 10 min ≈ someone walking the
//     route tree — the SPA never does that. A shared NAT aggregating several
//     first visits CAN cross this; the README says how to recognize that case.
//   • /api/v1 holds 800 static files (520 observation files — a 260-cell grid
//     baked as json+csv — plus 260 signals and indexes). The SPA requests only
//     index.json and sdg-crosswalk.json from it, never the grid; 40 distinct
//     files in 10 min ≈ enumeration.
//   • /data holds ~11.7k corpus files and the SPA itself fans out over them —
//     the trends bundle alone is ~242 distinct GETs from ONE atlas/comparar
//     view. Browser-claiming requests carrying Sec-Fetch-* are therefore not
//     counted at all (middleware.ts); the 800 bar is for what remains: mirrors
//     and browser-suited HTTP stacks, which enumerate far past it anyway.
//   • MCP is rate-limited at 60 messages/min by api/mcp.ts; an assistant
//     session doing real research makes tens of calls per window. 120 in one
//     window ≈ systematic corpus extraction (mcp_harvest), and a smaller count
//     combined with a page sweep is the ai_copy signature.
// All of them are env-tunable (SCRAPE_*) without a deploy-code change.

import type { UaClass } from "./known-agents.js";
import type { PathClass } from "./classify.js";
import type { WindowCounts } from "./store.js";

export interface Thresholds {
  pageHarvest: number;
  apiHarvest: number;
  dataHarvest: number;
  mcpHarvest: number;
  aiVolume: number;
  copyPages: number;
  copyMcp: number;
  copyApi: number;
  copyData: number;
  copyBulk: number;
}

const DEFAULTS: Thresholds = {
  pageHarvest: 30,
  apiHarvest: 40,
  dataHarvest: 800,
  mcpHarvest: 120,
  aiVolume: 60,
  copyPages: 20,
  copyMcp: 10,
  copyApi: 50,
  copyData: 200,
  copyBulk: 2,
};

function readInt(env: Record<string, string | undefined>, name: string, fallback: number): number {
  const n = Number.parseInt(env[name] ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function readThresholds(env: Record<string, string | undefined> = process.env): Thresholds {
  return {
    pageHarvest: readInt(env, "SCRAPE_PAGE_HARVEST", DEFAULTS.pageHarvest),
    apiHarvest: readInt(env, "SCRAPE_API_HARVEST", DEFAULTS.apiHarvest),
    dataHarvest: readInt(env, "SCRAPE_DATA_HARVEST", DEFAULTS.dataHarvest),
    mcpHarvest: readInt(env, "SCRAPE_MCP_HARVEST", DEFAULTS.mcpHarvest),
    aiVolume: readInt(env, "SCRAPE_AI_VOLUME", DEFAULTS.aiVolume),
    copyPages: readInt(env, "SCRAPE_COPY_PAGES", DEFAULTS.copyPages),
    copyMcp: readInt(env, "SCRAPE_COPY_MCP", DEFAULTS.copyMcp),
    copyApi: readInt(env, "SCRAPE_COPY_API", DEFAULTS.copyApi),
    copyData: readInt(env, "SCRAPE_COPY_DATA", DEFAULTS.copyData),
    copyBulk: readInt(env, "SCRAPE_COPY_BULK", DEFAULTS.copyBulk),
  };
}

export type Severity = "info" | "alert";

export type FlagName =
  | "tripwire" // fetched the robots.txt-disallowed trap path
  | "agent_seen" // first request this window from an AI/headless UA
  | "ai_volume" // sustained crawl volume from an AI/headless UA
  | "page_harvest" // walking the route tree
  | "api_harvest" // enumerating /api/v1 (+/feeds) files
  | "data_harvest" // mirroring the /data corpus
  | "mcp_harvest" // systematic MCP corpus extraction
  | "bulk_dump" // non-browser GET of a monolithic dump file
  | "ai_copy"; // full-site page sweep + machine data extraction in one window

export interface ScrapeFlag {
  flag: FlagName;
  severity: Severity;
  reason: string;
}

export interface EvaluateInput {
  /** Window counts BEFORE this request's contribution. */
  prev: WindowCounts;
  /** Window counts AFTER this request's contribution. */
  now: WindowCounts;
  uaCls: UaClass;
  pathCls: PathClass;
  thresholds: Thresholds;
}

function crossed(prev: number, now: number, threshold: number): boolean {
  return prev < threshold && now >= threshold;
}

function copyCondition(c: WindowCounts, t: Thresholds): boolean {
  return (
    c.pages >= t.copyPages &&
    (c.mcp >= t.copyMcp || c.apiFiles >= t.copyApi || c.dataFiles >= t.copyData || c.bulk >= t.copyBulk)
  );
}

/** Crawling us is a search engine's job (robots.txt allows it), so volume flags
 *  from a UA that CLAIMS to be a search/SEO crawler are informational — the
 *  events still land in PostHog for the manual reverse-DNS check described in
 *  the README (a scraper can wear a Googlebot suit; we observe, not trust). */
function volumeSeverity(uaCls: UaClass): Severity {
  return uaCls === "search" || uaCls === "seo" ? "info" : "alert";
}

/** Which flags does this single request fire? Pure; never throws. */
export function evaluateFlags(input: EvaluateInput): ScrapeFlag[] {
  const { prev, now, uaCls, pathCls, thresholds: t } = input;
  const flags: ScrapeFlag[] = [];

  // Edge-triggered on the tripwire counter: the 404 answers every hit, but the
  // flag (and its PostHog event) fires once per IP per window, like the rest.
  if (pathCls === "tripwire" && crossed(prev.tripwire, now.tripwire, 1)) {
    flags.push({
      flag: "tripwire",
      severity: "alert",
      reason: "request for a path whose only mention anywhere is a robots.txt Disallow line",
    });
  }

  if (crossed(prev.notable, now.notable, 1)) {
    flags.push({
      flag: "agent_seen",
      severity: "info",
      reason: `first request this window from a notable UA class (${uaCls})`,
    });
  }
  if (crossed(prev.notable, now.notable, t.aiVolume)) {
    flags.push({
      flag: "ai_volume",
      // On-demand AI fetchers (ChatGPT-User, Perplexity-User…) share provider
      // egress IPs, so many humans' assistants aggregate under one IP — volume
      // alone from that class never pages ops (known-agents.ts states this).
      severity: uaCls === "ai_ondemand" ? "info" : volumeSeverity(uaCls),
      reason: `${now.notable} requests from AI/headless UAs in one window (threshold ${t.aiVolume})`,
    });
  }

  if (crossed(prev.pages, now.pages, t.pageHarvest)) {
    flags.push({
      flag: "page_harvest",
      severity: volumeSeverity(uaCls),
      reason: `${now.pages} distinct page paths in one window (threshold ${t.pageHarvest}; the SPA fetches ~1 per human session)`,
    });
  }
  if (crossed(prev.apiFiles, now.apiFiles, t.apiHarvest)) {
    flags.push({
      flag: "api_harvest",
      severity: volumeSeverity(uaCls),
      reason: `${now.apiFiles} distinct /api/v1 + /feeds files in one window (threshold ${t.apiHarvest}; the SPA requests only index.json + sdg-crosswalk.json)`,
    });
  }
  if (crossed(prev.dataFiles, now.dataFiles, t.dataHarvest)) {
    flags.push({
      flag: "data_harvest",
      severity: volumeSeverity(uaCls),
      reason: `${now.dataFiles} distinct /data files in one window (threshold ${t.dataHarvest}; SPA-shaped browser fetches are not counted)`,
    });
  }
  if (crossed(prev.mcp, now.mcp, t.mcpHarvest)) {
    flags.push({
      flag: "mcp_harvest",
      severity: volumeSeverity(uaCls),
      reason: `${now.mcp} /api/mcp calls in one window (threshold ${t.mcpHarvest}; a real assistant session makes tens)`,
    });
  }

  // A single bulk download is legitimate open-data use (it's what the file is
  // for) — info only, and only when the client isn't claiming to be a browser
  // clicking the datos-abiertos download link.
  if (pathCls === "bulk" && crossed(prev.bulk, now.bulk, 1) && uaCls !== "browser") {
    flags.push({
      flag: "bulk_dump",
      severity: "info",
      reason: "non-browser client fetched a monolithic dump file",
    });
  }

  // The AI-copy signature: one session both walks the human-facing site AND
  // extracts the machine-readable corpus. Neither half alone proves intent;
  // together they are exactly "clone the website with an agent".
  // A browser-claiming session's /data fan-out is the SPA's own traffic shape
  // (one atlas/comparar view fetches the ~242-file trends bundle), so the data
  // leg counts only for non-browser clients; a browser-suited copier must show
  // a genuinely machine leg (mcp / api enumeration / bulk dumps).
  const copyPrev = uaCls === "browser" ? { ...prev, dataFiles: 0 } : prev;
  const copyNow = uaCls === "browser" ? { ...now, dataFiles: 0 } : now;
  if (!copyCondition(copyPrev, t) && copyCondition(copyNow, t)) {
    flags.push({
      flag: "ai_copy",
      severity: uaCls === "search" || uaCls === "seo" ? "info" : "alert",
      reason:
        `page sweep (${now.pages} paths) combined with machine extraction ` +
        `(mcp=${now.mcp}, api=${now.apiFiles}, data=${now.dataFiles}, bulk=${now.bulk}) in one window`,
    });
  }

  return flags;
}
