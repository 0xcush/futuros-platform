/**
 * Gobierno digital — UN DESA E-Government Survey (EGDI, EPI y sus componentes).
 *
 * The EGDI is the oldest and most-cited comparative measure of how far a state
 * has moved its own administration online, and Futuros did not carry it. The
 * corpus already has the World Bank's GovTech Maturity Index (`gtmi_*`), but
 * that is a different instrument by a different publisher with exactly two
 * editions (2020, 2022) and a 0-1 score built from an expert questionnaire.
 * The EGDI is a *survey of the state's own web estate* run every two years
 * since 2003 — twelve editions, 25/25 of our geographies, no gaps — so the two
 * are complements, not duplicates: GTMI says how mature the institutional
 * apparatus is, the EGDI says what a citizen can actually do on a government
 * website, and the E-Participation Index says how much of that is consultation
 * and decision-making rather than one-way publishing.
 *
 * Transport, and why it is HTML (verified live 2026-08-18):
 *   The E-Government Knowledgebase (eGovKB) publishes no API, no CSV export and
 *   no bulk file. The per-edition tables on the Data-Center page are rendered
 *   client-side from a Highcharts payload; the *country* pages are not — they
 *   are plain server-rendered DNN pages whose five `<table class="rankings">`
 *   blocks contain the full 2003-2024 series as literal text. So the adapter
 *   fetches the 25 country pages (≈123 KB each, ~3 MB total, ~10 s at
 *   concurrency 4) and reads the tables with a regex. There is nothing lighter
 *   to fetch, and this is also the page a reader must land on to check a number,
 *   which makes it the right citation target as well as the right transport.
 *
 * Shape gotchas, all measured on the real pages:
 *   - The country id in the URL (`/id/110-Mexico`) is an eGovKB-internal serial,
 *     NOT M49 and not alphabetical (Argentina is 7, Mexico 110, Venezuela 188).
 *     There is no lookup endpoint; the ids below were read off the Data-Center
 *     page's own links and each fetch is guarded by matching the country name
 *     the page prints in its own table rows, so a silent id re-assignment
 *     upstream drops that country instead of mislabelling another one's data.
 *   - Every page carries FIVE `rankings` tables, in this order: EGDI,
 *     E-Participation, Online Service, Telecommunication Infrastructure, Human
 *     Capital. The adapter keys on the header text, not the order. Two of the
 *     header titles carry a trailing space ("Online Service Index ") — trim.
 *   - Only the EGDI and EPI tables have a `(Rank)` row; the three sub-indices
 *     have only `(Value)`. Rows are labelled with the country's own name
 *     ("Costa Rica (Value)"), which is what the name guard keys on.
 *   - The year columns are the twelve SURVEY EDITIONS, not a regular grid:
 *     2003, 2004, 2005, 2008, 2010, 2012, 2014, 2016, 2018, 2020, 2022, 2024 —
 *     annual at the start, biennial from 2008. They are printed newest-first.
 *   - `0.00000` is overloaded. For the EGDI and the Online Service Index it is a
 *     NOT-ASSESSED marker, not a score: an EGDI of exactly 0 is arithmetically
 *     impossible when the Human Capital component is ≥ 0.28 in every row of the
 *     file, and every occurrence (HTI 2003-2005, SUR 2003) sits at the bottom
 *     rank of that edition. Those 4+4 cells are dropped. For the E-Participation
 *     Index a 0 IS a real score — the index counts the presence of consultation
 *     features and a state can have none (15 cells, e.g. GUY/JAM/SUR/HTI 2012,
 *     each with a genuine mid-table tie rank) — so EPI zeros are kept.
 *   - No cell was ever blank, "-" or "N/A" across the 25×5×12 = 1,500 values
 *     checked; every one parsed as a number.
 *
 * Deliberate omission — the ranks. The pages publish `EGDI Rank` and `EPART
 * Rank` and they were tempting (they are the figure the press quotes), but the
 * denominator moves between editions: 2024 ranks 193 member states, 2003 ranked
 * 173. A single series mixing "72 of 173" with "128 of 193" is a comparison
 * Futuros would be inventing, and no other indicator in the corpus is a rank.
 * The five 0-1 index values are shipped instead; the rank is one click away on
 * the cited page.
 *
 * Comparability caveat, stated here and in the source record: the EGDI is
 * normalised WITHIN each edition (each component is min-max scaled against that
 * edition's own range) and the questionnaire behind the Online Service Index has
 * been revised several times. Levels are therefore comparable across countries
 * within an edition and only indicative across editions.
 *
 * Licence: no CC banner anywhere on eGovKB; the footer asserts "Copyright by
 * United Nations", i.e. the UN terms of use — reuse with attribution, and not
 * for commercial purposes without permission. Recorded as `non-commercial`, the
 * conservative reading, same posture as the other UN-family wave-E sources.
 */
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  mapLimit, sleep, toSeries,
} from "../../lib";
import tls from "node:tls";

const HOST = "publicadministration.un.org";

/**
 * Why this module cannot use `fetchText` (or `node:https`, or anything else
 * built on Bun's HTTP client): the Citrix front end in front of eGovKB emits a
 * response header whose NAME contains non-ASCII bytes —
 *
 *   Strict\x96?Transport\x96?Security: max\x96?age= 31536000; includeSubDomains
 *
 * a CP1252 en-dash (0x96) where the hyphens belong, on top of a correctly
 * spelled `Strict-Transport-Security` further down. Those bytes are not legal
 * token characters, so Bun's strict parser aborts the whole response with
 * `Malformed_HTTP_Response` — all 25 pages, every header combination tried
 * (bare, custom UA, identity/gzip encodings, Connection: close), and
 * `node:https` too, since Bun backs it with the same client. curl and Python
 * accept it, which is why the earlier probe saw a healthy 200.
 *
 * So the transport here is a raw TLS socket and a deliberately lenient HTTP/1.1
 * read: send the request, take everything until the socket closes, split on the
 * first CRLFCRLF and ignore the header block apart from the status line. Nothing
 * about the page needs cookies, redirects or compression (the origin answers
 * 200 with an uncompressed Content-Length), so lenient is enough — and it will
 * keep working if the upstream header stays broken, which it has been for as
 * long as this has been probed.
 */
function rawGet(path: string, timeoutMs = 45_000): Promise<string | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let settled = false;
    const finish = (v: string | null) => {
      if (settled) return;
      settled = true;
      try { sock.destroy(); } catch { /* already closed */ }
      resolve(v);
    };
    const sock = tls.connect(
      { host: HOST, port: 443, servername: HOST, ALPNProtocols: ["http/1.1"] },
      () => {
        sock.write(
          `GET ${path} HTTP/1.1\r\nHost: ${HOST}\r\n` +
            "User-Agent: Mozilla/5.0 (compatible; FuturosIngest/1.0)\r\n" +
            "Accept: text/html\r\nAccept-Encoding: identity\r\nConnection: close\r\n\r\n",
        );
      },
    );
    sock.setTimeout(timeoutMs, () => finish(null));
    sock.on("error", () => finish(null));
    sock.on("data", (c: Buffer) => chunks.push(c));
    sock.on("end", () => {
      const buf = Buffer.concat(chunks);
      const split = buf.indexOf("\r\n\r\n");
      if (split < 0) return finish(null);
      const head = buf.subarray(0, split).toString("latin1");
      const status = Number(head.slice(9, 12));
      if (status !== 200) return finish(null);
      let body = buf.subarray(split + 4);
      // The origin answers with Content-Length today; handle chunked anyway so a
      // front-end change does not turn into silently truncated series.
      if (/\r\ntransfer-encoding:\s*chunked/i.test(head)) {
        const parts: Buffer[] = [];
        let p = 0;
        for (;;) {
          const nl = body.indexOf("\r\n", p);
          if (nl < 0) break;
          const n = parseInt(body.subarray(p, nl).toString("latin1"), 16);
          if (!Number.isFinite(n) || n <= 0) break;
          parts.push(body.subarray(nl + 2, nl + 2 + n));
          p = nl + 2 + n + 2;
        }
        body = Buffer.concat(parts);
      }
      finish(body.toString("utf8"));
    });
  });
}

/** One retry: these pages are served by a WAF that occasionally resets. */
async function getPage(path: string): Promise<string | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const html = await rawGet(path);
    if (html && html.includes('<table class="rankings">')) return html;
    await sleep(600 * (attempt + 1));
  }
  return null;
}

/**
 * ISO3 → eGovKB country-page slug (`<internal id>-<Name>`), read off the links
 * on https://publicadministration.un.org/egovkb/en-us/Data-Center and re-verified
 * page by page on 2026-08-18 (25/25 returned HTTP 200 with five parsed tables).
 */
const EGOVKB_SLUG: Record<string, string> = {
  ARG: "7-Argentina", BLZ: "18-Belize", BOL: "21-Bolivia", BRA: "24-Brazil",
  CHL: "35-Chile", COL: "37-Colombia", CRI: "40-Costa-Rica", CUB: "43-Cuba",
  DOM: "51-Dominican-Republic", ECU: "52-Ecuador", GTM: "69-Guatemala",
  GUY: "72-Guyana", HND: "74-Honduras", HTI: "73-Haiti", JAM: "84-Jamaica",
  MEX: "110-Mexico", NIC: "123-Nicaragua", PAN: "130-Panama", PER: "133-Peru",
  PRY: "132-Paraguay", SLV: "54-El-Salvador", SUR: "163-Suriname",
  TTO: "174-Trinidad-and-Tobago", URY: "185-Uruguay", VEN: "188-Venezuela",
};

/** Path of one country page on the eGovKB host. */
function countryPath(iso3: string): string {
  return `/egovkb/en-us/Data/Country-Information/id/${EGOVKB_SLUG[iso3] ?? EGOVKB_SLUG.BRA}`;
}

/** The citation target: the same page the numbers were read from. */
function countryUrl(iso3: string): string {
  return `https://${HOST}${countryPath(iso3)}`;
}

/** "18-Belize" → "Belize"; "174-Trinidad-and-Tobago" → "Trinidad and Tobago". */
function expectedName(slug: string): string {
  return slug.replace(/^\d+-/, "").replace(/-/g, " ");
}

interface Pick {
  id: string;
  /** Header text of the `rankings` table, verbatim from the page (trimmed). */
  table: string;
  label_es: string;
  /** The publisher's own name for the index, as printed in the table header. */
  label_en: string;
  pillars: string[];
  citation_prefix: string;
  /** A published 0 is a not-assessed marker for this index (see header). */
  zeroIsMissing: boolean;
}

const PICKS: Pick[] = [
  {
    id: "undesa_egdi",
    table: "E-Government Development Index",
    label_es: "Índice de Desarrollo del Gobierno Electrónico (EGDI)",
    label_en: "E-Government Development Index",
    pillars: ["gobernanza-democratica", "innovacion-soberania-tecnologica"],
    citation_prefix: "unegov-egdi",
    zeroIsMissing: true,
  },
  {
    id: "undesa_epart",
    table: "E-Participation Index",
    label_es: "Índice de Participación Electrónica (EPI)",
    label_en: "E-Participation Index",
    pillars: ["gobernanza-democratica", "cohesion-social-inclusion"],
    citation_prefix: "unegov-epart",
    zeroIsMissing: false,
  },
  {
    id: "undesa_egdi_osi",
    table: "Online Service Index",
    label_es: "Índice de Servicios en Línea (componente del EGDI)",
    label_en: "Online Service Index",
    pillars: ["gobernanza-democratica", "innovacion-soberania-tecnologica"],
    citation_prefix: "unegov-osi",
    zeroIsMissing: true,
  },
  {
    id: "undesa_egdi_tii",
    table: "Telecommunication Infrastructure Index",
    label_es: "Índice de Infraestructura de Telecomunicaciones (componente del EGDI)",
    label_en: "Telecommunication Infrastructure Index",
    pillars: ["infraestructura", "innovacion-soberania-tecnologica"],
    citation_prefix: "unegov-tii",
    zeroIsMissing: false,
  },
  {
    id: "undesa_egdi_hci",
    table: "Human Capital Index",
    label_es: "Índice de Capital Humano (componente del EGDI)",
    label_en: "Human Capital Index",
    pillars: ["educacion", "innovacion-soberania-tecnologica"],
    citation_prefix: "unegov-hci",
    zeroIsMissing: false,
  },
];

/** Strip tags and collapse whitespace/entities in one table cell. */
function cellText(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Parse one country page into `table header → { year → value }`, reading only
 * the `(Value)` rows and only when the row's country name matches the page we
 * asked for.
 */
function parsePage(html: string, name: string): Map<string, Map<number, number>> {
  const out = new Map<string, Map<number, number>>();
  const tables = html.matchAll(/<table class="rankings">([\s\S]*?)<\/table>/g);
  for (const t of tables) {
    const body = t[1];
    const heads = [...body.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => cellText(m[1]));
    if (heads.length < 3) continue;
    const title = heads[0];
    const years = heads.slice(1).map((h) => Number(h));
    if (years.some((y) => !Number.isInteger(y) || y < 2000 || y > 2100)) continue;

    for (const r of body.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
      const cells = [...r[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => cellText(m[1]));
      if (cells.length < 2) continue;
      // Guard: the row must be this country's `(Value)` row, not a rank row and
      // not some other country the page id silently resolved to.
      if (cells[0] !== `${name} (Value)`) continue;
      const byYear = new Map<number, number>();
      years.forEach((year, i) => {
        const v = Number(cells[i + 1]);
        if (Number.isFinite(v)) byYear.set(year, v);
      });
      out.set(title, byYear);
    }
  }
  return out;
}

export const unEgdiAdapter: Adapter = {
  name: "un-egdi",
  async run(): Promise<IndicatorData[]> {
    const isos = Object.keys(EGOVKB_SLUG);
    const pages = await mapLimit(isos, 4, async (iso3) => {
      const slug = EGOVKB_SLUG[iso3];
      const html = await getPage(countryPath(iso3));
      if (!html) {
        console.warn(`  [un-egdi] ${iso3}: country page did not load`);
        return [iso3, null] as const;
      }
      const parsed = parsePage(html, expectedName(slug));
      if (!parsed.size) {
        console.warn(`  [un-egdi] ${iso3}: no rankings table matched "${expectedName(slug)}"`);
        return [iso3, null] as const;
      }
      return [iso3, parsed] as const;
    });

    const out: IndicatorData[] = [];
    for (const pick of PICKS) {
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso3, parsed] of pages) {
        const byYear = parsed?.get(pick.table);
        if (!byYear) continue;
        const series = toSeries(
          [...byYear.entries()].map(([year, value]) => ({
            year,
            // A 0 in the EGDI / Online Service tables means "not assessed in
            // that edition", never a score. See the header comment.
            value: pick.zeroIsMissing && value === 0 ? null : value,
          })),
        );
        if (series.length >= 2) byCountry.set(iso3, series);
      }
      if (byCountry.size < 8) {
        console.warn(
          `  [un-egdi] ${pick.id}: only ${byCountry.size} geos — below the floor, dropped`,
        );
        continue;
      }
      const spec: IndicatorSpec = {
        id: pick.id,
        label_es: pick.label_es,
        label_en: pick.label_en,
        unit: "índice 0-1",
        good_direction: "up",
        pillars: pick.pillars,
        source_key: "UN_EGOVKB",
        source_name: "ONU DESA · Encuesta de Gobierno Electrónico",
        citation_prefix: pick.citation_prefix,
        source_url: countryUrl,
      };
      out.push({ spec, byCountry });
    }
    return out;
  },
};
