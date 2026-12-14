/**
 * Regulation external-ingestion adapters.
 *
 * Wires REAL, machine-readable, redistributable (CC-BY) legal databases into
 * the Regulatory Observatory. Records land in public/data/regulation-raw/ and
 * are folded into the matrix by scripts/bake-regulation.ts.
 *
 * Honesty contract (CLAUDE.md): every record carries a real source `url`; we
 * never fabricate law names/numbers. If an API is down, the adapter returns []
 * (failure-isolated) and the bake simply has nothing extra to fold in — it does
 * NOT block the ship.
 *
 * Currently wired:
 *   - CONSTITUTE — Constitute Project (constituteproject.org). The world's
 *     in-force constitutions, CC-BY, via a public JSON service. Maps each
 *     country's in-force constitution onto the gobernanza-democratica +
 *     justicia-estado-derecho pillars.
 *   - CLIMATE_LAWS — Climate Change Laws of the World (Climate Policy Radar).
 *     Real domestic climate/energy laws, decrees & policies per country, CC-BY,
 *     via the public search API (the SPA's public app-token is read fresh from
 *     the page, so no credential is stored). Maps onto medio-ambiente-clima.
 */

/** Constitute id-token (country prefix of the constitution id) → ISO3. */
const CONSTITUTE_ISO3: Record<string, string> = {
  Argentina: "ARG", Belize: "BLZ", Bolivia: "BOL", Brazil: "BRA", Chile: "CHL",
  Colombia: "COL", Costa_Rica: "CRI", Cuba: "CUB", Dominican_Republic: "DOM",
  Ecuador: "ECU", El_Salvador: "SLV", Guatemala: "GTM", Guyana: "GUY",
  Haiti: "HTI", Honduras: "HND", Jamaica: "JAM", Mexico: "MEX",
  Nicaragua: "NIC", Panama: "PAN", Paraguay: "PRY", Peru: "PER",
  // Upstream spells it with one 'e' (`Surinam_1992`), which is why SUR was
  // dropped entirely. Keep both spellings; isoFromConstituteId matches
  // longest-token-first and both map to SUR, so the extra key cannot misfire.
  Suriname: "SUR", Surinam: "SUR", Trinidad_and_Tobago: "TTO", Uruguay: "URY", Venezuela: "VEN",
};

const COUNTRY_ES: Record<string, string> = {
  ARG: "Argentina", BLZ: "Belice", BOL: "Bolivia", BRA: "Brasil", CHL: "Chile",
  COL: "Colombia", CRI: "Costa Rica", CUB: "Cuba", DOM: "República Dominicana",
  ECU: "Ecuador", GTM: "Guatemala", GUY: "Guyana", HND: "Honduras", HTI: "Haití",
  JAM: "Jamaica", MEX: "México", NIC: "Nicaragua", PAN: "Panamá", PER: "Perú",
  PRY: "Paraguay", SLV: "El Salvador", SUR: "Surinam", TTO: "Trinidad y Tobago",
  URY: "Uruguay", VEN: "Venezuela",
};

/** English country names — used to build Climate-Laws geography slugs. */
const COUNTRY_EN: Record<string, string> = {
  ARG: "Argentina", BLZ: "Belize", BOL: "Bolivia", BRA: "Brazil", CHL: "Chile",
  COL: "Colombia", CRI: "Costa Rica", CUB: "Cuba", DOM: "Dominican Republic",
  ECU: "Ecuador", GTM: "Guatemala", GUY: "Guyana", HND: "Honduras", HTI: "Haiti",
  JAM: "Jamaica", MEX: "Mexico", NIC: "Nicaragua", PAN: "Panama", PER: "Peru",
  PRY: "Paraguay", SLV: "El Salvador", SUR: "Suriname", TTO: "Trinidad and Tobago",
  URY: "Uruguay", VEN: "Venezuela",
};

// `en` is the authoritative, widest catalogue, but it silently drops countries:
// on 2026-07-30 Colombia was absent from it entirely (not draft, not historic,
// simply gone) while `es` still carried Colombia_2015 in force. `es` is a
// Spanish-only subset (20 of our 25), so it must be UNIONED with `en`, never
// substituted for it. `en` wins on conflict; `es` only fills gaps.
const CONSTITUTE_URLS = [
  "https://www.constituteproject.org/service/constitutions?lang=en",
  "https://www.constituteproject.org/service/constitutions?lang=es",
];

/** A raw regulation record (RegulationInstrument + iso3/pillar for the bake). */
export interface RawRegRecord {
  iso3: string;
  pillar: string;
  id: string;
  title: string;
  type: string;
  status: string;
  level: string;
  reference?: string;
  enacted?: string | null;
  summary?: string;
  source_key: string;
  source_name: string;
  url: string;
  tags?: string[];
  synthetic?: boolean;
}

async function fetchJson(url: string, timeoutMs = 20000, retries = 3): Promise<any> {
  // Retries matter here beyond politeness: a single transient abort used to drop
  // an entire Constitute catalogue, and a dropped catalogue looks exactly like a
  // country that no longer exists. Fail loudly after exhausting attempts rather
  // than letting an empty result masquerade as an upstream answer.
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      lastErr = e;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

/** Match a Constitute id ("Costa_Rica_2020") to an ISO3 by longest token prefix. */
function isoFromConstituteId(id: string): string | null {
  for (const token of Object.keys(CONSTITUTE_ISO3).sort((a, b) => b.length - a.length)) {
    if (id === token || id.startsWith(token + "_")) return CONSTITUTE_ISO3[token];
  }
  return null;
}

/**
 * Fetch the in-force constitution for each of the 25 LATAM countries from the
 * Constitute Project. Returns one record per (country × pillar) for
 * gobernanza-democratica + justicia-estado-derecho. Failure-isolated: returns
 * [] on any error.
 */
export async function fetchConstituteRecords(): Promise<RawRegRecord[]> {
  // Fetch every catalogue and union them. The FIRST url that yields a given
  // ISO3 wins, so `en` (listed first) stays authoritative and `es` only
  // contributes countries `en` has dropped.
  // Losing a catalogue to a transient blip is not cosmetic: if `es` drops out,
  // Colombia disappears and only the country-drop guard in ingest-regulation.ts
  // stops the write. So retry hard, and say so loudly when one is missing.
  const lists: any[][] = [];
  for (const url of CONSTITUTE_URLS) {
    try {
      const l = await fetchJson(url, 60_000, 4);
      if (Array.isArray(l)) lists.push(l);
      else console.warn(`[ingest:constitute] unexpected payload shape from ${url} — skipping that catalogue`);
    } catch (e) {
      console.warn(`[ingest:constitute] fetch failed for ${url} (${(e as Error).message}) — skipping that catalogue`);
    }
  }
  if (lists.length < CONSTITUTE_URLS.length) {
    console.warn(
      `[ingest:constitute] only ${lists.length}/${CONSTITUTE_URLS.length} catalogues reachable — ` +
      `country coverage may be incomplete; the country-drop guard should refuse the write if so.`,
    );
  }
  if (!lists.length) {
    console.warn("[ingest:constitute] no catalogue reachable — skipping, ship not blocked");
    return [];
  }

  // Keep one in-force, non-draft, non-historic constitution per ISO3 (newest).
  const best: Record<string, any> = {};
  const seenFrom: Record<string, number> = {};
  for (const [rank, list] of lists.entries()) {
    for (const c of list) {
      if (!c || c.in_force !== true || c.is_draft === true || c.is_historic === true) continue;
      const iso = isoFromConstituteId(String(c.id || ""));
      if (!iso) continue;
      // A later (lower-priority) catalogue may only ADD countries, never
      // override one an earlier catalogue already supplied.
      if (best[iso] && seenFrom[iso] < rank) continue;
      const year = Number(c.year_enacted) || 0;
      if (!best[iso] || year > (Number(best[iso].year_enacted) || 0)) {
        best[iso] = c;
        seenFrom[iso] = rank;
      }
    }
  }
  const filled = Object.keys(best).filter((iso) => seenFrom[iso] > 0);
  if (filled.length) {
    console.log(`[ingest:constitute] ${filled.sort().join(", ")} recovered from a fallback catalogue (absent from lang=en)`);
  }

  const PILLARS = ["gobernanza-democratica", "justicia-estado-derecho"];
  const records: RawRegRecord[] = [];
  for (const iso of Object.keys(best)) {
    const c = best[iso];
    const year = c.year_enacted ? String(c.year_enacted) : null;
    const revised = c.year_revised && Number(c.year_revised) ? ` (rev. ${c.year_revised})` : "";
    const url = `https://www.constituteproject.org/constitution/${encodeURIComponent(c.id)}?lang=en`;
    const title = `Constitución de ${COUNTRY_ES[iso] ?? iso}${year ? ` (${year})` : ""}`;
    const summary =
      `Constitución nacional vigente${year ? `, promulgada ${year}` : ""}${revised}. ` +
      `Texto y comparativa temática vía Constitute Project (CC-BY).`;
    for (const pillar of PILLARS) {
      records.push({
        iso3: iso,
        pillar,
        id: `${iso}-${pillar}-constitucion`,
        title,
        type: "constitution",
        status: "in-effect",
        level: "national",
        reference: year ?? undefined,
        enacted: year,
        summary,
        source_key: "CONSTITUTE",
        source_name: "Constitute Project",
        url,
        tags: ["constitución"],
        synthetic: false,
      });
    }
  }
  console.log(`[ingest:constitute] ${Object.keys(best).length} constitutions → ${records.length} records`);
  return records;
}

// ─── Climate Change Laws of the World (Climate Policy Radar) ──────────────────
const CLIMATE_GEO_URL = "https://climate-laws.org/geographies/argentina";

function slugifyName(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** Decode the HTML entities the CCLW API leaves in family names/descriptions. */
function decodeEntities(s: string): string {
  return (s || "")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(parseInt(n, 10)))
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ");
}

/** Keep at most this many (most-recent) Climate-Laws instruments per country —
 * the full set is always one click away via the Climate-Laws deep-link.
 *
 * 60 silently truncated six countries that sit above it (measured live
 * 2026-07-30: BRA 217, MEX 103, CHL 81, COL 77, PER 77, ARG 64), so the corpus
 * under-reported the region's densest climate frameworks by ~260 instruments.
 * 250 clears today's maximum with headroom; it is a ceiling, not a promise of
 * completeness, and re-engages silently if Brazil grows past it. */
const CLIMATE_CAP = 250;

/** Climate-Laws family_category → our instrument type (UNFCCC/Litigation excluded). */
const CLIMATE_TYPE: Record<string, string> = {
  Legislative: "law",
  Executive: "decree",
  Policy: "strategy",
};

/**
 * Read the public app-token + API base from the Climate-Laws SPA page. The token
 * is the site's own public read token (embedded in every page's __NEXT_DATA__),
 * so reading it here is exactly how the public site authenticates — nothing
 * private is stored. Returns null on any failure.
 */
async function climateLawsConfig(): Promise<{ token: string; base: string } | null> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25000);
    const html = await (await fetch(CLIMATE_GEO_URL, { signal: ctrl.signal })).text();
    clearTimeout(timer);
    const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">(.*?)<\/script>/s);
    if (!m) return null;
    const env = JSON.parse(m[1])?.props?.pageProps?.envConfig;
    if (!env?.BACKEND_API_TOKEN || !env?.BACKEND_API_URL) return null;
    return { token: env.BACKEND_API_TOKEN, base: env.BACKEND_API_URL };
  } catch {
    return null;
  }
}

async function climateSearch(
  base: string, token: string, slug: string, ctoken?: string,
): Promise<any> {
  const body: any = { query_string: "", keyword_filters: { countries: [slug] }, page_size: 100, limit: 100 };
  if (ctoken) body.continuation_tokens = [ctoken];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch(`${base}/searches`, {
      method: "POST", signal: ctrl.signal,
      headers: { "app-token": token, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch real domestic climate/energy laws, decrees & policies for each of the 25
 * countries from Climate Change Laws of the World (CC-BY). Maps onto the
 * medio-ambiente-clima pillar. Excludes UNFCCC submissions / litigation (not
 * domestic instruments). Failure-isolated: returns [] on any error.
 */
export async function fetchClimateLawsRecords(): Promise<RawRegRecord[]> {
  const cfg = await climateLawsConfig();
  if (!cfg) {
    console.warn("[ingest:climate-laws] could not read public token — skipping, ship not blocked");
    return [];
  }
  const records: RawRegRecord[] = [];
  let countriesWithData = 0;

  for (const iso of Object.keys(COUNTRY_EN)) {
    const slug = slugifyName(COUNTRY_EN[iso]);
    const bySlug = new Map<string, any>();
    let ctoken: string | undefined;
    try {
      for (let page = 0; page < 4; page++) {
        const d = await climateSearch(cfg.base, cfg.token, slug, ctoken);
        const fams: any[] = d?.families ?? [];
        if (!fams.length) break;
        for (const f of fams) if (f?.family_slug) bySlug.set(f.family_slug, f);
        ctoken = d?.continuation_token;
        if (!ctoken) break;
      }
    } catch (e) {
      console.warn(`[ingest:climate-laws] ${iso} (${slug}) failed: ${(e as Error).message}`);
      continue;
    }

    // Keep only domestic instruments that cover this country, newest first, capped.
    const fams = [...bySlug.values()]
      .filter((f) => CLIMATE_TYPE[f.family_category])
      .filter((f) => {
        const geos: string[] = Array.isArray(f.family_geographies) ? f.family_geographies : [];
        return !geos.length || geos.includes(iso);
      })
      .sort((a, b) => String(b.family_date || "").localeCompare(String(a.family_date || "")))
      .slice(0, CLIMATE_CAP);

    for (const f of fams) {
      const year = typeof f.family_date === "string" ? f.family_date.slice(0, 10) : null;
      const desc = typeof f.family_description === "string"
        ? decodeEntities(f.family_description.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 280)
        : undefined;
      records.push({
        iso3: iso,
        pillar: "medio-ambiente-clima",
        id: `${iso}-medio-ambiente-clima-${f.family_slug}`,
        title: decodeEntities(String(f.family_name || "")).slice(0, 220),
        type: CLIMATE_TYPE[f.family_category],
        status: "in-effect",
        level: "national",
        reference: year ? year.slice(0, 4) : undefined,
        enacted: year,
        summary: desc || undefined,
        source_key: "CLIMATE_LAWS",
        source_name: "Climate Change Laws of the World",
        url: `https://climate-laws.org/document/${f.family_slug}`,
        tags: ["clima", String(f.family_source || "CCLW").toLowerCase()],
        synthetic: false,
      });
    }
    if (fams.length > 0) countriesWithData++;
  }
  console.log(`[ingest:climate-laws] ${records.length} instruments across ${countriesWithData} countries`);
  return records;
}
