/**
 * Polymarket LATAM prediction-market snapshot for /horizonte-2035.
 *
 * Prediction markets are a forward-looking, crowd-sourced probability signal —
 * NOT part of our cited country-year corpus and NOT facts. This bake pulls the
 * keyless Polymarket Gamma API, keeps the highest-volume LATAM-relevant
 * *political/geopolitical/economic* markets (sports excluded), and writes a
 * clearly-labeled, transient snapshot the foresight page renders as an external
 * signal (with an "as of" date + direct links). Refreshed on the daemon cadence.
 *
 * Output: public/data/polymarket/latam-markets.json
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  hoursFromNow,
  loadRefreshMeta,
  mergeSources,
  saveRefreshMeta,
} from "./lib/refresh-meta";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(ROOT, "public", "data", "polymarket");

const UA = "Mozilla/5.0 (compatible; FuturosBot/1.0)";
const GAMMA = "https://gamma-api.polymarket.com/markets";

// LATAM relevance: country / leader / regional keyword → ISO3 tag.
const LATAM_TAGS: Array<[RegExp, string]> = [
  [/venezuela|maduro|caracas/i, "VEN"], [/argentin|milei|kicillof/i, "ARG"],
  [/brazil|brasil|lula|bolsonaro/i, "BRA"], [/mexic|méxic|sheinbaum|amlo/i, "MEX"],
  [/colombia|petro|bogot/i, "COL"], [/chile|boric/i, "CHL"], [/peru|perú|boluarte/i, "PER"],
  [/bolivia|morales|arce/i, "BOL"], [/ecuador|noboa/i, "ECU"], [/\bcuba\b|havana/i, "CUB"],
  [/panama|panamá/i, "PAN"], [/el salvador|bukele/i, "SLV"], [/nicaragua|ortega/i, "NIC"],
  [/guatemala|arévalo|arevalo/i, "GTM"], [/honduras/i, "HND"], [/paraguay/i, "PRY"],
  [/uruguay/i, "URY"], [/haiti|haití/i, "HTI"], [/dominican/i, "DOM"],
  [/latin america|latam/i, "LATAM"],
];
// Exclude sports / entertainment noise + confusing derivative sub-markets even
// when a country name matches. \bcuba\b avoids "Mark Cuban".
const EXCLUDE = new RegExp([
  "fifa", "world cup", "\\bvs\\.?\\b", "score first", "exact score", "halftime",
  "half result", "more markets", "handicap", "\\(-?\\d(\\.\\d)?\\)", "\\d\\s*-\\s*\\d\\b",
  "glove", "nba", "nfl", "mlb", "\\bcopa\\b", "\\bliga\\b", "\\bmatch\\b", "playoff",
  "champions", "super bowl", "olympic", "grammy", "oscar", "eurovision", "tennis",
  "golf", "win on 20\\d\\d-", "nomination", "margin of victory", "2nd place",
  "second place", "most seats", "first round", "clean sheet", "second half",
  "\\bthe half\\b", "penalt",
].join("|"), "i");
// Confusing derivative buckets (margin-of-victory %, "by N%") — drop entirely.
const BUCKET = /\d\s*[–-]\s*\d.*%|by \d+(\.\d+)?%|win by/i;
const DATE_LABEL = /^\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|^\s*\d/i;

function latamTag(q: string): string | null {
  if (EXCLUDE.test(q)) return null;
  for (const [re, iso] of LATAM_TAGS) if (re.test(q)) return iso;
  return null;
}
function parseArr(s: unknown): string[] {
  if (Array.isArray(s)) return s as string[];
  try { const v = JSON.parse(String(s)); return Array.isArray(v) ? v : []; } catch { return []; }
}

interface PMarket {
  question: string; tag: string; label: string; prob_pct: number; outcome: string;
  volume_usd: number; end_date: string; url: string; one_month_change_pct: number | null;
}

async function fetchPage(offset: number): Promise<any[]> {
  const url = `${GAMMA}?closed=false&active=true&limit=100&offset=${offset}&order=volumeNum&ascending=false`;
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) return [];
  const j = await res.json();
  return Array.isArray(j) ? j : (j?.data ?? []);
}

const todayISO = new Date().toISOString().slice(0, 10);

async function main() {
  const seen = new Set<string>();
  // Per market, tagged strictly by its OWN question. For multi-candidate events
  // (same event slug), keep only the front-runner (highest Yes-probability), so
  // an election collapses to one clean row without cross-national mislabeling.
  const byEvent = new Map<string, PMarket & { evVol: number }>();
  const solo: PMarket[] = [];
  for (let offset = 0; offset < 1500; offset += 100) {
    const page = await fetchPage(offset);
    if (!page.length) break;
    for (const m of page) {
      const q = String(m?.question ?? "");
      const tag = latamTag(q); // question-only tag (no event-title fallback)
      if (!tag || seen.has(q)) continue;
      const outcomes = parseArr(m?.outcomes);
      const prices = parseArr(m?.outcomePrices).map(Number);
      if (outcomes.length !== prices.length || !prices.length) continue;
      const vol = Number(m?.volumeNum ?? m?.volume ?? 0);
      if (!Number.isFinite(vol) || vol < 5000) continue; // drop illiquid noise
      // Prefer the parent event's endDate: Gamma often stamps market.endDate at an
      // early sub-deadline (e.g. first-round) while the event stays open/active.
      // Dropping on market.endDate < today was wiping the Brazil 2026 winner markets
      // (closed=false, active=true, $20M+) and leaving only margin buckets.
      const ev0 = Array.isArray(m?.events) && m.events[0] ? m.events[0] : null;
      const eventEnd = String(ev0?.endDate ?? "").slice(0, 10);
      const marketEnd = String(m?.endDate ?? "").slice(0, 10);
      const endDate = eventEnd || marketEnd;
      const stillOpen = m?.closed === false || m?.closed === "false" || m?.active === true || m?.active === "true";
      if (endDate && endDate < todayISO && !stillOpen) continue; // drop truly resolved
      if (!stillOpen && m?.closed === true) continue;
      const yesIdx = outcomes.findIndex((o) => /^yes$/i.test(o));
      let outcome = outcomes[0], p = prices[0];
      if (yesIdx >= 0) { outcome = "Yes"; p = prices[yesIdx]; }
      else { const mi = prices.indexOf(Math.max(...prices)); outcome = outcomes[mi]; p = prices[mi]; }
      if (!Number.isFinite(p)) continue;
      const evSlug = Array.isArray(m?.events) && m.events[0]?.slug ? String(m.events[0].slug) : "";
      const rawItem = String(m?.groupItemTitle || "").trim();
      if (BUCKET.test(q) || BUCKET.test(rawItem)) continue; // margin/percent buckets
      seen.add(q);
      // A date/number bucket label ("December 31") adds no meaning → drop it.
      const groupItem = DATE_LABEL.test(rawItem) ? "" : rawItem;
      const rec: PMarket & { evVol: number } = {
        question: q, tag, label: groupItem, prob_pct: Math.round(p * 1000) / 10, outcome,
        volume_usd: Math.round(vol), end_date: endDate,
        url: evSlug ? `https://polymarket.com/event/${evSlug}` : "https://polymarket.com",
        one_month_change_pct: m?.oneMonthPriceChange == null ? null : Math.round(Number(m.oneMonthPriceChange) * 1000) / 10,
        evVol: Math.round(vol),
      };
      if (evSlug && groupItem) {
        const cur = byEvent.get(evSlug);
        const evVol = (cur?.evVol ?? 0) + Math.round(vol);
        if (!cur || rec.prob_pct > cur.prob_pct) byEvent.set(evSlug, { ...rec, evVol });
        else cur.evVol = evVol;
      } else {
        solo.push(rec);
      }
    }
  }
  const markets: PMarket[] = [
    ...[...byEvent.values()].map(({ evVol, ...rest }) => ({ ...rest, volume_usd: evVol })),
    ...solo,
  ]
    .sort((a, b) => b.volume_usd - a.volume_usd)
    .slice(0, 16);

  await fs.mkdir(OUT_DIR, { recursive: true });
  const doc = {
    generated_at: new Date().toISOString(),
    source: "Polymarket",
    source_url: "https://polymarket.com",
    count: markets.length,
    disclaimer_es:
      "Probabilidades implícitas de mercados de predicción (Polymarket) — señal prospectiva basada en apuestas del público, NO son hechos ni parte del corpus citado de Futuros. Volátiles y transitorias; instantánea a la fecha indicada.",
    disclaimer_en:
      "Implied probabilities from prediction markets (Polymarket) — a forward-looking crowd signal, NOT facts and not part of Futuros' cited corpus. Volatile and transient; snapshot as of the date shown.",
    markets,
  };
  await fs.writeFile(path.join(OUT_DIR, "latam-markets.json"), JSON.stringify(doc, null, 2));
  // Ledger: stamp the market row only. Do NOT bump lanes.docs / generated_at —
  // a polymarket-only run is not a news/documents refresh.
  const meta = await loadRefreshMeta();
  mergeSources(meta, {
    "market:polymarket": {
      kind: "market",
      last_refreshed: doc.generated_at,
      next_refresh_due: hoursFromNow(24),
      markets: markets.length,
      source: "Polymarket Gamma API",
    },
  });
  await saveRefreshMeta(meta);
  console.log(`[polymarket] wrote ${markets.length} LATAM markets → ${path.relative(ROOT, OUT_DIR)}`);
  console.log(`  top: ${markets.slice(0, 5).map((m) => `${m.tag} ${m.prob_pct}% ($${(m.volume_usd / 1000).toFixed(0)}k)`).join(", ")}`);
}

export async function bakePolymarket() {
  try { await main(); }
  catch (e) { console.warn(`[polymarket] skipped: ${(e as Error).message}`); }
}

if (import.meta.main) await main();
