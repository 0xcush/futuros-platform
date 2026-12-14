/**
 * check-source-links.ts — build barrier: every citation must deep-link to a
 * SPECIFIC source record, never its provider's generic landing page.
 *
 * FAIL-CLOSED BY DESIGN. The check enforces EVERY source by default and exempts
 * only an explicit, justified allowlist (LANDING_OK) plus regional aggregates.
 * So when a new source is added — by the daemon's continuous ingestion, a new
 * adapter, or any of the ~250 sources in the data-expansion plan — and it lacks
 * a `url_template` in src/lib/source-registry.ts, its citations fall back to the
 * bare url_root and THIS BARRIER FAILS THE BUILD. That forces a real deep-link
 * (or a conscious, documented exemption) instead of silently shipping a generic
 * landing — the exact regression this guards against.
 *
 * SECOND BARRIER — DEAD-LINK PATTERNS (added by the link audit 2026-09-04).
 * A deep-link can be specific AND dead. The six Worldwide Governance Indicators
 * (CC.EST, GE.EST, PV.EST, RL.EST, RQ.EST, VA.EST) were archived off the World
 * Bank's legacy indicator paths, yet data.worldbank.org still answers HTTP 200
 * on them — so no status-code crawl would ever have caught it, and ~2.4k cited
 * URLs quietly pointed at an archived record. DEAD_URL_PATTERNS below is the
 * offline gate: a known-retired URL shape may not appear in ANY shipped data
 * file. Add a pattern here whenever `--live` (or a human) finds a dead source.
 *
 * LIVE MODE (opt-in, networked, NOT part of the build):
 *   bun run scripts/check-source-links.ts --live
 * Validates every distinct World Bank indicator code against the AUTHORITATIVE
 * data endpoint (api.worldbank.org/v2/country/…/indicator/… — the HTML page and
 * the /v2/indicator/<code> metadata endpoint BOTH still 200 for archived codes;
 * only the data endpoint tells the truth) and status-samples the other
 * high-volume hosts. Kept out of `prebuild` on purpose: unbudgeted network in a
 * build gate is what killed 7 of 23 social-pulse-ingest runs (see AGENTS.md).
 *
 * Runs in `prebuild` beside check-traced / check-signals.
 * Exit non-zero on any violation. Run: bun run scripts/check-source-links.ts
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inferSourceKey, sourceFor } from "../src/lib/source-registry";
import {
  DEAD_URL_PATTERNS,
  findDeadUrls,
  type DeadPattern,
} from "./lib/dead-links";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CITATIONS = path.join(ROOT, "public", "data", "citations.json");
const LIVE = process.argv.includes("--live");

/**
 * Wayback web/* calendar URLs are the overview page, not a pinned snapshot.
 * Link-repair workers wrote ~220 of these (#1229, #1224, #1225); cleared by
 * #1248/#1249/#1226. Registered into DEAD_URL_PATTERNS so the existing scanner
 * (not a second one) refuses them under public/data/**.
 */
export const WAYBACK_WILDCARD: DeadPattern = {
  id: "wayback-wildcard",
  // http(s), and both `/web/*/url` and bare `/web/*` (trailing star).
  pattern: /https?:\/\/web\.archive\.org\/web\/\*/g,
  why:
    "web.archive.org/web/*/… is Wayback's calendar page, not a specific snapshot record",
  fix:
    "wildcard Wayback URL (calendar page, not a record): pin a snapshot via " +
    "https://archive.org/wayback/available?url=<url>&timestamp=<date>, or keep " +
    "the original and mark it unrepairable",
};

/** Idempotent: safe to call from the CLI and from unit tests. */
export function ensureRetiredUrlPatterns(): void {
  if (!DEAD_URL_PATTERNS.some((p) => p.id === WAYBACK_WILDCARD.id)) {
    DEAD_URL_PATTERNS.push(WAYBACK_WILDCARD);
  }
}

// Sources for which a landing page (url_root) is the legitimate target. Adding
// a key here is a CONSCIOUS decision to opt out of deep-linking — keep the list
// short and justified; everything not listed must deep-link.
const LANDING_OK = new Set<string>([
  "CURATED",  // gov-* / event-* / corr-* → /metodologia by design (curated registry)
  "INTERNAL", // calc-* / agg-* / idx-* derived values → /metodologia
  // NB: UNKNOWN is deliberately NOT exempt — an unmapped prefix resolving to a
  // landing is a regression (add it to inferSourceKey + a registry entry).
  // Document / signal layers: each item carries its own per-document URL inside
  // documents/ + signals/; their citation rows (when present) resolve to the
  // methodology landing, not a dataset record.
  "EXA", "GDELT", "RSS", "GAZETTE", "SIGNAL",
  // TODO(deeplink): OECD benchmark refs (oecd-bench-*) are OECD-aggregate
  // reference points; OECD's data-explorer deep-links are opaque/unstable.
  // 10 rows. Build a url_template or replace with a stabler source, then remove.
  "OECD",
  // International IDEA GSoD: a multi-source democracy dashboard + bulk CSV with no
  // stable per-record URL — the landing is the only honest target (same posture
  // as OECD). WID/WJP/BTI/Ember, by contrast, now deep-link via url_template.
  "IDEA",
  // UNODC dataUNODC portal: the CTS workbooks are bulk downloads and the portal's
  // per-record deep-links are opaque/session-bound. Bulk file is the provenance.
  // TODO(deeplink): build a stable record URL if dataUNODC exposes one.
  "UNODC",
  // V-Dem CY-Core: an academic dataset (zip/CSV) whose only per-country surface is
  // an interactive JS graph tool with no stable per-country URL — same posture as
  // IDEA. The dataset page is the honest target.
  "VDEM",
  // Fund for Peace FSI: the annual Excel workbooks on /data/ are the ingested
  // provenance; the site's country dashboard is JS-only with no stable URL.
  "FSI",
  // INFORM (JRC/IASC): ingested from the HDX dataset page hosting the exact
  // trends CSV; the JRC portal blocks automated clients and country views are
  // session-bound. The dataset page is the provenance, one level below root.
  "INFORM",
  // IMF PortWatch: an ArcGIS dashboard; per-port/country views are client-side
  // state with no stable URL. The Port Monitor page is the published surface.
  "PORTWATCH",
  // FAOSTAT: a hash-routed SPA; #data/FS is the specific domain (Food Security)
  // ingested, and no stable per-country URL exists for the data view.
  "FAO",
]);

// Known dataset-generic pages that differ from url_root only by a path or
// fragment. A non-exempt citation sitting on one of these is a violation just
// like a bare landing — this closes the "url !== url_root on a technicality"
// loophole (deep-link audit 2026-07-23). Extend when a new generic page ships.
const GENERIC_URLS = new Set<string>([
  "https://fragilestatesindex.org/data/",
  "https://data.humdata.org/dataset/inform-risk-index",
  "https://portwatch.imf.org/pages/port-monitor",
  "https://earthquake.usgs.gov/earthquakes/search/", // empty search form
  "https://www.fao.org/faostat/en/#data/FS",
  "https://www.gdacs.org/",
  "https://globalenergymonitor.org/projects/global-integrated-power-tracker/",
]);

// Regional / supranational aggregates have no single country+indicator record,
// so an indicator-level or landing link is honest.
const isAggregate = (id: string) =>
  /-(latam|world|subregion|oecd)(-|$)/.test(id) || id.includes("latam-mean");

interface CitationRec { id: string; url?: string; source?: string }

async function main(): Promise<void> {
ensureRetiredUrlPatterns();

const citations: CitationRec[] = JSON.parse(fs.readFileSync(CITATIONS, "utf8"));

const violations: Array<{ id: string; key: string; url: string }> = [];
let checked = 0;
let failed = false;

for (const c of citations) {
  const key = inferSourceKey(c.id);
  if (LANDING_OK.has(key)) continue;
  if (isAggregate(c.id)) continue;
  checked++;
  const url = c.url ?? "";
  const root = sourceFor(c.id).url_root;
  if (!url || url === root || url === root + "/" || GENERIC_URLS.has(url)) {
    violations.push({ id: c.id, key, url: url || "(empty)" });
  }
}

if (violations.length) {
  // Group by source key so a newly-added source reads as one clear cluster.
  const byKey = new Map<string, typeof violations>();
  for (const v of violations) (byKey.get(v.key) ?? byKey.set(v.key, []).get(v.key)!).push(v);
  console.error(
    `✗ check-source-links: ${violations.length} citation(s) across ` +
    `${byKey.size} source(s) sit on a generic landing instead of a specific record:`,
  );
  for (const [key, vs] of byKey) {
    console.error(`  [${key}] ${vs.length} row(s) — e.g. ${vs[0].id}\n    → ${vs[0].url}`);
  }
  console.error(
    `\nFix one of:\n` +
    `  • add/extend the source's url_template in src/lib/source-registry.ts so its\n` +
    `    citations deep-link, then run \`bun run scripts/fix-source-deeplinks.ts\`;\n` +
    `  • or, if a landing is genuinely the only option, add the source key to\n` +
    `    LANDING_OK in scripts/check-source-links.ts with a one-line justification.`,
  );
  failed = true;
} else {
  console.log(
    `✓ check-source-links: ${checked} citation(s) deep-link to a specific record ` +
    `(fail-closed; ${LANDING_OK.size} source key(s) exempt).`,
  );
}

// ─── Barrier 2: dead-link patterns ──────────────────────────────────────────
// A URL shape that the provider has RETIRED. Unlike the landing check above,
// this one scans every shipped data file, not just citations.json: the same
// dead URL is copied into parameter-cache cells, per-country citation shards,
// derived index payloads and refresh metadata, and a fix that misses any of
// them still ships a broken "ver fuente" link.

/** Every shipped data file the platform serves citation URLs from. */
function dataFiles(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) dataFiles(full, out);
    else if (e.name.endsWith(".json") || e.name.endsWith(".csv")) out.push(full);
  }
  return out;
}

// public/data only. public/api/v1 is deliberately NOT scanned: it is bake
// output that bake-api.ts regenerates from public/data later in this same
// prebuild, so a stale copy there is a rebake away, not a source defect —
// gating on it would fail the very build that fixes it.
const scanRoots = [path.join(ROOT, "public", "data")];
const deadHits = new Map<string, { files: Set<string>; count: number; sample: string }>();
let scanned = 0;

for (const root of scanRoots) {
  if (!fs.existsSync(root)) continue;
  for (const file of dataFiles(root)) {
    const text = fs.readFileSync(file, "utf8");
    scanned++;
    for (const { pattern, matches } of findDeadUrls(text)) {
      const hit = deadHits.get(pattern.id) ?? { files: new Set<string>(), count: 0, sample: matches[0] };
      hit.files.add(path.relative(ROOT, file));
      hit.count += matches.length;
      deadHits.set(pattern.id, hit);
    }
  }
}

if (deadHits.size) {
  console.error(
    `\n✗ check-source-links: ${deadHits.size} RETIRED url pattern(s) still cited ` +
    `across ${scanned} data file(s):`,
  );
  for (const [id, hit] of deadHits) {
    const dp = DEAD_URL_PATTERNS.find((d) => d.id === id)!;
    const files = [...hit.files];
    console.error(
      `  [${id}] ${hit.count} occurrence(s) in ${files.length} file(s) — e.g. ${files[0]}\n` +
      `    → ${hit.sample}\n` +
      `    why: ${dp.why}\n` +
      `    fix: ${dp.fix}`,
    );
  }
  failed = true;
} else {
  console.log(
    `✓ check-source-links: 0 retired url pattern(s) across ${scanned} data file(s) ` +
    `(${DEAD_URL_PATTERNS.length} pattern(s) enforced).`,
  );
}

// ─── Barrier 3 (opt-in, networked): live source probe ───────────────────────
// `--live` only. Two passes, because the two source families fail differently:
//
//   1. World Bank indicators — probed against the AUTHORITATIVE data endpoint.
//      This is the pass that would have caught the WGI regression on day one:
//      the HTML page and /v2/indicator/<code> metadata BOTH answer 200 for an
//      archived code, and only /v2/country/<iso>/indicator/<code> reports
//      message id 175 ("deleted or archived"). A dead code FAILS.
//   2. Every other high-volume host — a status-code sample, REPORT-ONLY. It
//      never fails the run, and that is a finding, not laziness: across 210
//      heterogeneous hosts an HTTP status is a lead in BOTH directions. The
//      World Bank serves 200 for an archived indicator; Climate Watch serves
//      404 for a page that renders perfectly in a browser (it varies on
//      User-Agent); IMF DataMapper and OpenAlex 403 every automated client.
//      Gating a build on that signal would be flaky in both directions, so the
//      sampler prints leads for a human and the offline DEAD_URL_PATTERNS list
//      is what actually gates once a lead is confirmed.
if (LIVE) {
  // Browser-shaped headers, deliberately. Climate Watch answers 404 + an empty
  // SPA shell to a bot User-Agent and 200 + the real page to a browser one, for
  // the SAME url — the mirror image of the WGI trap. A crawl with an honest
  // "FuturosLinkAudit" UA reported 26 healthy Climate Watch deep-links as dead.
  const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    + "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
  const BROWSER_HEADERS = { "User-Agent": UA, Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" };
  const TIMEOUT_MS = 25_000;
  const HOSTS = 40;     // high-volume hosts to sample
  const PER_HOST = 3;   // distinct urls sampled per host
  const CONCURRENCY = 6;

  async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
    const out: R[] = new Array(items.length);
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(limit, items.length) }, async () => {
        for (let i = next++; i < items.length; i = next++) out[i] = await fn(items[i]);
      }),
    );
    return out;
  }

  const urls = citations.map((c) => c.url).filter((u): u is string => !!u && u.startsWith("http"));

  // 1 · World Bank indicator codes, against the endpoint that tells the truth.
  const wbCodes = [...new Set(
    urls.map((u) => /^https:\/\/data\.worldbank\.org\/indicator\/([^?#]+)/.exec(u)?.[1])
      .filter((c): c is string => !!c),
  )].sort();
  console.log(`\n· live: probing ${wbCodes.length} distinct World Bank indicator code(s) …`);
  const wbDead: string[] = [];
  const wbNoData: string[] = [];
  await mapLimit(wbCodes, CONCURRENCY, async (code) => {
    // Three large economies: if none of them has an observation the code is
    // suspect regardless of whether the endpoint accepted it.
    const api = `https://api.worldbank.org/v2/country/BRA;MEX;CHL/indicator/${encodeURIComponent(code)}`
      + `?format=json&per_page=1&mrnev=1`;
    try {
      const res = await fetch(api, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      const body: unknown = await res.json();
      const head = Array.isArray(body) ? (body[0] as Record<string, unknown> | undefined) : undefined;
      if (head && Array.isArray(head.message)) { wbDead.push(code); return; }
      if (head && head.total === 0) wbNoData.push(code);
    } catch {
      console.warn(`  ? ${code} — probe failed (transport); not treated as dead.`);
    }
  });
  if (wbDead.length) {
    console.error(
      `✗ check-source-links --live: ${wbDead.length} World Bank indicator code(s) are ` +
      `DELETED OR ARCHIVED but still cited:\n    ${wbDead.join(", ")}\n` +
      `    Find the live replacement (WGI codes moved to GOV_WGI_<CODE> under source=3),\n` +
      `    remap the urls, and add the retired shape to DEAD_URL_PATTERNS above.`,
    );
    failed = true;
  } else {
    console.log(`  ✓ all ${wbCodes.length} World Bank indicator code(s) resolve on the data API.`);
  }
  if (wbNoData.length) {
    console.warn(`  ! ${wbNoData.length} code(s) accepted but with no BRA/MEX/CHL observation: ${wbNoData.join(", ")}`);
  }

  // 2 · Sampled status check across the other high-volume hosts.
  const byHost = new Map<string, Set<string>>();
  for (const u of urls) {
    let host: string;
    try { host = new URL(u).host; } catch { continue; }
    if (host === "data.worldbank.org") continue; // covered authoritatively above
    (byHost.get(host) ?? byHost.set(host, new Set()).get(host)!).add(u);
  }
  const ranked = [...byHost.entries()].sort((a, b) => b[1].size - a[1].size).slice(0, HOSTS);
  const sample = ranked.flatMap(([host, set]) => [...set].sort().slice(0, PER_HOST).map((url) => ({ host, url })));
  console.log(`· live: sampling ${sample.length} url(s) across the top ${ranked.length} host(s) …`);

  const leads: Array<{ host: string; url: string; status: number | string }> = [];
  await mapLimit(sample, CONCURRENCY, async ({ host, url }) => {
    try {
      const res = await fetch(url, { redirect: "follow", headers: BROWSER_HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) leads.push({ host, url, status: res.status });
    } catch (e) {
      leads.push({ host, url, status: e instanceof Error ? e.name : "error" });
    }
  });

  if (leads.length) {
    console.warn(
      `  ! ${leads.length}/${sample.length} sampled url(s) answered non-2xx. These are LEADS, not\n` +
      `    verdicts — open each in a browser before concluding anything. If one is genuinely\n` +
      `    retired, remap the urls and add its shape to DEAD_URL_PATTERNS so the build gates on it:`,
    );
    for (const v of leads) console.warn(`      ${v.status}  ${v.url}`);
  } else {
    console.log(`  ✓ all ${sample.length} sampled url(s) answered 2xx.`);
  }
}

if (failed) process.exit(1);
}

if (import.meta.main) {
  await main();
}
