/**
 * ingest-ogp.ts — Open Government Partnership (OGP) National Commitments layer
 *
 * Source: OGP National Commitments Database (CC BY 4.0), bulk Google Sheet export.
 * Per OGP member country (16/25 LAC economies), computes:
 *   - total national commitments
 *   - commitment counts by top-level OGP theme (Anti-Corruption, Civic Space, ...)
 *   - number of action plans + most-recent plan year / end year
 *   - IRM end-of-term completion breakdown (Complete/Substantial/Limited/Not Started)
 *
 * Non-member LAC economies are emitted with { is_member: false }.
 *
 * Output:
 *   public/data/democracy/ogp.json
 *   public/data/democracy/ogp.citations.json
 */
import { writeFileSync } from "fs";

const CSV_URL =
  "https://docs.google.com/spreadsheets/d/15B3FBIjsfBAAe0oaeRi9MEfFzKa9TfjU7lNVRUOc3-M/export?format=csv&gid=1654752912";

// 25 LAC scope
const SCOPE = ["ARG","BLZ","BOL","BRA","CHL","COL","CRI","CUB","DOM","ECU","GTM","GUY","HND","HTI","JAM","MEX","NIC","PAN","PER","PRY","SLV","SUR","TTO","URY","VEN"];

// OGP country-name (as in the sheet) -> ISO3
const NAME_TO_ISO: Record<string, string> = {
  "Argentina": "ARG",
  "Brazil": "BRA",
  "Chile": "CHL",
  "Colombia": "COL",
  "Costa Rica": "CRI",
  "Dominican Republic": "DOM",
  "Ecuador": "ECU",
  "El Salvador": "SLV",
  "Guatemala": "GTM",
  "Honduras": "HND",
  "Jamaica": "JAM",
  "Mexico": "MEX",
  "Panama": "PAN",
  "Paraguay": "PRY",
  "Peru": "PER",
  "Uruguay": "URY",
};

// ISO3 -> OGP member-page slug (opengovpartnership.org/members/{slug}/)
const OGP_SLUG: Record<string, string> = {
  ARG: "argentina", BRA: "brazil", CHL: "chile", COL: "colombia",
  CRI: "costa-rica", DOM: "dominican-republic", ECU: "ecuador", SLV: "el-salvador",
  GTM: "guatemala", HND: "honduras", JAM: "jamaica", MEX: "mexico",
  PAN: "panama", PRY: "paraguay", PER: "peru", URY: "uruguay",
};

// Top-level OGP theme flag columns (binary 0/1) -> Spanish label
const THEME_COLS: { col: string; label: string }[] = [
  { col: "Anti-Corruption and Integrity", label: "Anticorrupción e integridad" },
  { col: "Civic Space and Enabling Environment", label: "Espacio cívico" },
  { col: "Digital Governance", label: "Gobernanza digital" },
  { col: "Fiscal Openness", label: "Apertura fiscal" },
  { col: "Justice", label: "Justicia" },
  { col: "Inclusion", label: "Inclusión" },
  { col: "Environment & Climate", label: "Medio ambiente y clima" },
  { col: "Open Parliaments", label: "Parlamento abierto" },
  { col: "Public Service Delivery", label: "Servicios públicos" },
  { col: "Capacity Building", label: "Fortalecimiento de capacidades" },
];

function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let cur: string[] = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else {
      if (c === '"') q = true;
      else if (c === ",") { cur.push(field); field = ""; }
      else if (c === "\n") { cur.push(field); rows.push(cur); cur = []; field = ""; }
      else if (c === "\r") { /* skip */ }
      else field += c;
    }
  }
  if (field.length || cur.length) { cur.push(field); rows.push(cur); }
  return rows;
}

const flagged = (v: string | undefined) => {
  if (!v) return false;
  const t = v.trim();
  return t === "1" || t === "100.00%" || t === "Yes" || t === "TRUE";
};
const toYear = (v: string | undefined) => {
  const n = parseInt((v || "").trim(), 10);
  return Number.isFinite(n) && n > 1990 && n < 2100 ? n : null;
};

async function main() {
  console.log("Fetching OGP CSV...");
  const res = await fetch(CSV_URL, { headers: { "User-Agent": "Mozilla/5.0" } });
  if (!res.ok) throw new Error(`fetch failed ${res.status}`);
  const raw = await res.text();
  const rows = parseCSV(raw);
  const H = rows[0];
  const ci = (n: string) => {
    const i = H.indexOf(n);
    if (i < 0) throw new Error(`missing column: ${n}`);
    return i;
  };
  const cCountry = ci("Country/Locality");
  const cNat = ci("National Or Local");
  const cYearSub = ci("Year Of Submission");
  const cEndYear = ci("Action Plan End Year");
  const cPlanNo = ci("Action Plan Number");
  const cComplEoT = ci("Completion (End Of Term)");
  const themeIdx = THEME_COLS.map((t) => ({ ...t, idx: ci(t.col) }));

  const data = rows.slice(1).filter((r) => r.length > 5 && r[cNat] === "National");

  type Agg = {
    total: number;
    themes: Record<string, number>;
    plans: Set<string>;
    latestSubmission: number | null;
    latestEndYear: number | null;
    irm: { Complete: number; Substantial: number; Limited: number; "Not Started": number; assessed: number };
  };
  const agg: Record<string, Agg> = {};

  for (const r of data) {
    const iso = NAME_TO_ISO[r[cCountry]];
    if (!iso) continue;
    if (!agg[iso]) {
      agg[iso] = {
        total: 0, themes: {}, plans: new Set(),
        latestSubmission: null, latestEndYear: null,
        irm: { Complete: 0, Substantial: 0, Limited: 0, "Not Started": 0, assessed: 0 },
      };
      for (const t of themeIdx) agg[iso].themes[t.label] = 0;
    }
    const a = agg[iso];
    a.total++;
    for (const t of themeIdx) if (flagged(r[t.idx])) a.themes[t.label]++;
    if (r[cPlanNo]?.trim()) a.plans.add(r[cPlanNo].trim());
    const ys = toYear(r[cYearSub]);
    if (ys && (a.latestSubmission === null || ys > a.latestSubmission)) a.latestSubmission = ys;
    const ey = toYear(r[cEndYear]);
    if (ey && (a.latestEndYear === null || ey > a.latestEndYear)) a.latestEndYear = ey;
    const comp = (r[cComplEoT] || "").trim();
    if (comp === "Complete" || comp === "Substantial" || comp === "Limited" || comp === "Not Started") {
      (a.irm as any)[comp]++;
      a.irm.assessed++;
    }
  }

  const countries = SCOPE.map((iso) => {
    const a = agg[iso];
    if (!a) {
      return { iso3: iso, is_member: false };
    }
    const themes = THEME_COLS
      .map((t) => ({ theme: t.label, count: a.themes[t.label] || 0 }))
      .sort((x, y) => y.count - x.count);
    const completionRate = a.irm.assessed
      ? +((a.irm.Complete + a.irm.Substantial) / a.irm.assessed).toFixed(3)
      : null;
    return {
      iso3: iso,
      is_member: true,
      slug: OGP_SLUG[iso],
      url: `https://www.opengovpartnership.org/members/${OGP_SLUG[iso]}/`,
      total_commitments: a.total,
      action_plans: a.plans.size,
      latest_plan_year: a.latestSubmission,
      latest_plan_end_year: a.latestEndYear,
      themes,
      irm_completion: a.irm.assessed
        ? {
            assessed: a.irm.assessed,
            complete: a.irm.Complete,
            substantial: a.irm.Substantial,
            limited: a.irm.Limited,
            not_started: a.irm["Not Started"],
            completion_rate: completionRate, // (Complete+Substantial)/assessed
          }
        : null,
    };
  });

  const members = countries.filter((c) => c.is_member);
  const out = {
    source: "Open Government Partnership — National Commitments Database",
    license: "CC BY 4.0",
    scope_note: "16 of 25 LAC economies are OGP members; non-members carry is_member=false.",
    retrieved_at: new Date().toISOString().slice(0, 10),
    member_count: members.length,
    countries,
  };
  writeFileSync("public/data/democracy/ogp.json", JSON.stringify(out, null, 2));

  const retrieved = out.retrieved_at;
  const citations = members.map((c: any) => ({
    id: `ogp-${c.iso3.toLowerCase()}`,
    source: "Open Government Partnership",
    title: `OGP National Commitments — ${c.slug.replace(/-/g, " ").replace(/\b\w/g, (m: string) => m.toUpperCase())}`,
    url: c.url,
    retrieved_at: retrieved,
    year: c.latest_plan_year ?? null,
  }));
  writeFileSync("public/data/democracy/ogp.citations.json", JSON.stringify(citations, null, 2));

  console.log(`Wrote ${members.length} members / ${countries.length} geos.`);
  for (const c of members as any[]) {
    console.log(
      `${c.iso3}: ${c.total_commitments} commitments, ${c.action_plans} plans, latest ${c.latest_plan_year}, IRM rate ${c.irm_completion?.completion_rate ?? "-"}`
    );
  }
}

main();
