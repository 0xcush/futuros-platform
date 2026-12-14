/**
 * Public procurement — Open Contracting Data Standard (OCDS), folded to
 * cross-country-comparable aggregates.
 *
 * Futuros can say how much a state spends (BOOST, GHED, IMF) but nothing about
 * *how* it spends it: how many contracts it awards, how much of GDP flows
 * through the procurement platform, and how concentrated the supplier side is.
 * Procurement is where fiscal policy meets rent-seeking, and OCDS is the only
 * standard under which a dozen LATAM states publish it in the same shape.
 *
 * ---------------------------------------------------------------------------
 * WHY THIS IS AN AGGREGATE ENGINE AND NOT A DOWNLOAD
 *
 * There is no OCDS aggregate API. The OCP Data Registry
 * (data.open-contracting.org) has NO JSON API — `/api/publications/` 404s; the
 * machine-readable surface is a per-publication bulk file per year:
 *
 *   https://data.open-contracting.org/en/publication/{id}/download?name={year}.csv.tar.gz
 *   -> 302 -> https://fastly.data.open-contracting.org/downloads/{spider}/{collection}/{year}.csv.tar.gz
 *
 * (the `{collection}` segment rotates on every monthly re-collection, so we
 * always go through the redirect and never hard-code the Fastly URL).
 *
 * Those files are enormous — Guatemala 2025 is 373 MB gzipped, Brazil 2025 is
 * 426 MB, and the full LATAM set is several GB. The trick that makes this
 * tractable: they are flatten-tool tarballs whose members are ordered, and the
 * three members we need (`awards.csv`, `awards_suppliers.csv`, `contracts.csv`)
 * sit ahead of the giant `*_items.csv` / `main.csv` / `parties.csv` members.
 * So we STREAM the gzip, walk the tar, read only those members, and abort the
 * HTTP connection the moment we have them. Measured on this repo's runner:
 * Honduras 23 MB of a 56 MB file, Peru 52 MB of 171 MB, Uruguay 3 MB of 29 MB.
 *
 * Nothing is ever held on disk and no member is ever buffered whole: the tar is
 * a state machine fed by chunks and each CSV row is discarded after being
 * folded into counters.
 *
 * COST GUARDS (hard, in code — see BUDGET):
 *   - a per-file byte cap: a publisher whose members turn out to be ordered
 *     badly is abandoned with a console.warn, never allowed to drag the ingest;
 *   - a global byte cap across the whole adapter;
 *   - a wall-clock deadline after which no new file is opened.
 * Every publisher is isolated: one 503 or one malformed tarball costs that
 * country-year and nothing else.
 *
 * ---------------------------------------------------------------------------
 * WHAT IS COMPARABLE AND WHAT IS NOT (the honest part)
 *
 * There is NO in-source currency conversion anywhere in OCDS-LATAM (checked:
 * Peru ships an exchange-rate member but normalises to PEN, Chile ships a
 * CLP-USD parity file, nobody ships USD). Ten currencies appear across the nine
 * value-bearing publishers, plus foreign-currency rows *inside* single countries
 * (Peru 2024 carries PEN/USD/EUR/GBP/CAD/JPY). So:
 *
 *   - raw local-currency totals are NOT shipped as an indicator at all. An ARS
 *     series that runs 152 bn -> 1,657 bn in four years is measuring Argentine
 *     inflation, not procurement. It would be a chart that lies.
 *   - the only defensible value indicator is value / nominal GDP in the SAME
 *     local currency (World Bank NY.GDP.MKTP.CN, "GDP current LCU"). No FX, no
 *     rate to defend. Foreign-currency rows are excluded from the numerator and
 *     that exclusion is reported in the methodology.
 *   - supplier concentration (HHI, top-10 share) is a pure ratio computed
 *     *within* one currency's totals, so FX never enters. It is the strongest
 *     cross-country indicator here.
 *   - counts are unitless and FX-free, comparable as a trend.
 *
 * Each publisher covers a different slice of its state (Argentina = federal
 * goods and services through COMPR.AR, not provinces and not public works;
 * Honduras = SEFIN/SIAFI central government; Colombia = SECOP II only). Every
 * indicator therefore measures "what flows through THIS platform", which is
 * spelled out in the source record's methodology and must stay in any copy.
 *
 * SUPPLIER-COVERAGE GATE: a publisher can carry award values with almost no
 * supplier identifiers, which would produce a spectacular and meaningless HHI.
 * We compute known/(known+unknown) award value per country-year and suppress the
 * concentration numbers below MIN_SUPPLIER_COVERAGE. This is what disqualifies
 * Honduras/ONCAE (publication 122, ~7% identifier coverage) and Panama
 * (publication 120, supplier `id` blank — names only, and dormant since
 * 2024-04); both are deliberately absent below.
 *
 * ---------------------------------------------------------------------------
 * SOURCES USED, ALL KEYLESS, ALL VERIFIED LIVE 2026-08-18
 *
 *   registry fold  BRA(157) DOM(22) ECU(110) GTM(142) HND(123) PER(135)
 *                  PRY(63) URY(43, counts only — ARCE publishes no value field)
 *   Socrata SoQL   COL — datos.gov.co `jbjy-vk9h` (SECOP II, contratos
 *                  electronicos): 3 aggregate queries per year, a few MB
 *   CKAN CSV       ARG — datos.gob.ar "Adjudicaciones 2016-2026", one 88 MB file
 *                  for the whole history (needs a browser UA; urllib gets 403)
 *   World Bank     NY.GDP.MKTP.CN, one multi-country call, denominator only
 *
 * Deliberately NOT used, each probed live and rejected:
 *   CHL  api.mercadopublico.cl `listaOCDSAgnoMes` gives a free monthly total,
 *        but it counts OCDS processes PUBLISHED, not processes AWARDED (the
 *        listing includes records with no `urlAward`/`urlContract`), so it is
 *        not the same quantity as every other country's award count. Chile's
 *        registry publication (144) is 842 MB for a single year. Dropped.
 *   COL(61) registry bulk -> HTTP 503 "Response object too large", stale at
 *        2022-04 -> Socrata instead.
 *   BRA  PNCP `/api/consulta/v1/contratos` -> 504 on every window;
 *        dadosabertos.compras.gov.br OCDS module requires a per-buyer CNPJ.
 *   PER  contratacionesabiertas.oece.gob.pe -> 403 (WAF).
 *   ECU  datosabiertos.compraspublicas.gob.ec -> 302 redirect loop.
 *   PRY  DNCP `/search/processes` caps `total_items` at 10000 for every window.
 *   MEX  api.datos.gob.mx dead; datos.gob.mx CKAN -> Akamai 403.
 *   CRI  only the Poder Judicial publishes OCDS (~1,300 awards/yr, ~1% of the
 *        state) — too unrepresentative to label "Costa Rica".
 *   BLZ BOL CUB GUY HTI JAM NIC SLV SUR TTO VEN — no keyless national surface.
 *
 * Licences are permissive but mixed: CC BY 4.0 (BRA, GTM, HND, PER, PRY, ARG),
 * CC BY 3.0 EC (ECU), ODbL (DOM), gub.uy open-data licence (URY) and CC BY-SA
 * 4.0 (COL, the only copyleft one). Recorded as `share-alike`, the strictest.
 */
import {
  BROWSER_UA, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchJson, fetchText, toSeries,
} from "../../lib";

// --- Cost guards ------------------------------------------------------------

const BUDGET = {
  /** Give up on one country-year after this many compressed bytes. */
  // Guatecompras 2025 is ~368 MB compressed. 320 MB abandoned the year.
  maxBytesPerFile: 400 * 1024 * 1024,
  /** Give up on the whole registry track after this many compressed bytes. */
  maxBytesTotal: 1400 * 1024 * 1024,
  /** Open no new bulk file after this many ms of wall clock. */
  deadlineMs: 9 * 60 * 1000,
  /** Per-file network timeout. */
  timeoutMs: 180_000,
};

/** Below this share of award value carrying a supplier id, no concentration. */
const MIN_SUPPLIER_COVERAGE = 0.7;

const startedAt = Date.now();
let bytesUsed = 0;

// --- Registry plan ----------------------------------------------------------

/**
 * Which tar members a publisher needs, in tar order. Stopping earlier is
 * dramatically cheaper: Paraguay's `awards.csv` ends 17 MB into a 249 MB file,
 * but `awards_suppliers.csv` sits behind 725 MB of uncompressed `awards_items*`
 * members and costs 145 MB. Brazil is worse still — a 640 MB `awards_items.csv`
 * sits between the two — so Brazil is `awards` only and contributes counts and
 * value, never concentration.
 */
type Need = "awards" | "suppliers" | "contracts";

interface RegistryPub {
  /** OCP Data Registry publication id. */
  pub: number;
  iso3: string;
  /** The publisher's own currency; foreign-currency rows are excluded. */
  currency: string | null;
  /** The years to fold. Each year is one bulk file. */
  years: number[];
  need: Need;
  /** Publisher name, verbatim from the publication's schema.org JSON-LD. */
  publisher: string;
}

/**
 * Year windows are chosen for cost, not taste: the recent files are the big
 * ones and the whole adapter has to stay inside BUDGET. Cheap publishers get a
 * long series (Uruguay 2019-2025, Honduras 2022-2025), expensive ones get the
 * two most recent complete years. 2026 is never folded — it is partial.
 */
const REGISTRY: RegistryPub[] = [
  { pub: 123, iso3: "HND", currency: "HNL", years: [2022, 2023, 2024, 2025], need: "contracts",
    publisher: "Secretaria de Finanzas de Honduras (SEFIN)" },
  { pub: 43, iso3: "URY", currency: null, years: [2019, 2020, 2021, 2022, 2023, 2024, 2025], need: "awards",
    publisher: "Agencia Reguladora de Compras Estatales (ARCE)" },
  { pub: 22, iso3: "DOM", currency: "DOP", years: [2023, 2024, 2025], need: "contracts",
    publisher: "Direccion General de Contrataciones Publicas (DGCP)" },
  { pub: 135, iso3: "PER", currency: "PEN", years: [2023, 2024, 2025], need: "contracts",
    publisher: "Organismo Especializado para las Contrataciones Publicas Eficientes (OECE)" },
  { pub: 110, iso3: "ECU", currency: "USD", years: [2023, 2024, 2025], need: "suppliers",
    publisher: "Servicio Nacional de Contratacion Publica (SERCOP)" },
  { pub: 142, iso3: "GTM", currency: "GTQ", years: [2023, 2024, 2025], need: "suppliers",
    publisher: "Ministerio de Finanzas Publicas (Guatecompras)" },
  { pub: 63, iso3: "PRY", currency: "PYG", years: [2023, 2024, 2025], need: "suppliers",
    publisher: "Direccion Nacional de Contrataciones Publicas (DNCP)" },
  { pub: 157, iso3: "BRA", currency: "BRL", years: [2022, 2023, 2024], need: "awards",
    publisher: "Secretaria de Gestao e Inovacao — Compras Publicas do Governo Federal" },
];

/** Members we read, and members whose appearance proves nothing is left to read. */
const MEMBERS_FOR: Record<Need, string[]> = {
  awards: ["awards.csv"],
  suppliers: ["awards.csv", "awards_suppliers.csv"],
  contracts: ["awards.csv", "awards_suppliers.csv", "contracts.csv"],
};
const PAST_THE_POINT = new Set([
  "main.csv", "parties.csv", "records.csv", "releases.csv", "sources.csv",
  "tender_documents.csv", "tender_items.csv", "tender_tenderers.csv",
]);

// --- Streaming CSV ----------------------------------------------------------

/**
 * Split one CSV record into fields. Fast path for the (common) quote-free line;
 * the slow path handles quoted commas and doubled-quote escapes. Nothing here is
 * generic — it exists because the flatten-tool CSVs carry free-text
 * `description` columns full of commas and newlines.
 */
function splitRecord(line: string): string[] {
  if (line.charCodeAt(line.length - 1) === 13) line = line.slice(0, -1);
  if (line.indexOf('"') < 0) return line.split(",");
  const out: string[] = [];
  let field = "";
  let inQ = false;
  let justClosed = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQ) {
      if (c === '"') { inQ = false; justClosed = true; } else field += c;
      continue;
    }
    if (c === '"') { if (justClosed) field += '"'; inQ = true; justClosed = false; }
    else if (c === ",") { out.push(field); field = ""; justClosed = false; }
    else if (c === "\r") { justClosed = false; }
    else { field += c; justClosed = false; }
  }
  out.push(field);
  return out;
}

/**
 * Incremental record reader: finds record boundaries while tracking whether we
 * are inside a quoted field, so an embedded newline never splits a row. Toggling
 * on every `"` is correct for `""` escapes too (two toggles cancel).
 */
class CsvRecords {
  private buf = "";
  private inQ = false;

  feed(text: string, onRecord: (fields: string[]) => void): void {
    this.buf += text;
    let start = 0;
    for (let i = 0; i < this.buf.length; i++) {
      const c = this.buf.charCodeAt(i);
      if (c === 34) this.inQ = !this.inQ;
      else if (c === 10 && !this.inQ) {
        onRecord(splitRecord(this.buf.slice(start, i)));
        start = i + 1;
      }
    }
    if (start) this.buf = this.buf.slice(start);
  }

  end(onRecord: (fields: string[]) => void): void {
    if (this.buf.trim().length) onRecord(splitRecord(this.buf));
    this.buf = "";
  }
}

// --- Streaming tar-over-gzip prefix reader ----------------------------------

type MemberHandler = (member: string, header: string[], row: string[]) => void;

/**
 * Read the wanted members out of a `.tar.gz` at `url`, then abort the transfer.
 * Returns the set of members read to completion (a member cut short by the byte
 * cap is NOT reported, so callers never fold a half-read file), or null if the
 * file could not be opened at all. Never throws.
 */
async function readTarPrefix(
  url: string,
  want: string[],
  onRow: MemberHandler,
  tag: string,
): Promise<{ complete: Set<string>; bytes: number } | null> {
  const wanted = new Set(want);
  const complete = new Set<string>();
  const ctrl = new AbortController();
  let bytes = 0;
  let res: Response;
  try {
    const timer = setTimeout(() => ctrl.abort(), BUDGET.timeoutMs);
    res = await fetch(url, { headers: { "User-Agent": BROWSER_UA }, signal: ctrl.signal });
    clearTimeout(timer);
  } catch (e) {
    console.warn(`  [ocds] ${tag}: fetch failed — ${(e as Error).message}`);
    return null;
  }
  if (!res.ok || !res.body) {
    console.warn(`  [ocds] ${tag}: HTTP ${res.status}`);
    return null;
  }

  const meter = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, c) { bytes += chunk.byteLength; c.enqueue(chunk); },
  });
  // The DOM lib types DecompressionStream over a different Uint8Array buffer
  // parameter than ReadableStream's, so the pair has to be re-stated; the
  // runtime contract (bytes in, bytes out) is exactly this.
  const gunzip = new DecompressionStream("gzip") as unknown as ReadableWritablePair<
    Uint8Array,
    Uint8Array
  >;
  const reader = res.body.pipeThrough(meter).pipeThrough(gunzip).getReader();

  // Two decoders on purpose: `hdrDec` decodes 512-byte tar headers one shot,
  // `memberDec` is recreated per member and carries streaming state across
  // chunks so a multi-byte character split by a chunk boundary survives. Both
  // are non-fatal: these files are NOT clean UTF-8 (Guatemala throws on 0xc9).
  const hdrDec = new TextDecoder("utf-8", { fatal: false });
  let memberDec = new TextDecoder("utf-8", { fatal: false });
  let buf = new Uint8Array(0);
  let mode: "hdr" | "read" | "skip" = "hdr";
  let remaining = 0;
  let padding = 0;
  let member = "";
  let csv = new CsvRecords();
  let header: string[] | null = null;
  let stop = false;

  const emit = (row: string[]) => {
    if (!header) { header = row; return; }
    onRow(member, header, row);
  };

  try {
    while (!stop) {
      const { value, done } = await reader.read();
      if (done) break;
      if (bytes > BUDGET.maxBytesPerFile) {
        console.warn(
          `  [ocds] ${tag}: over the ${(BUDGET.maxBytesPerFile / 1e6).toFixed(0)} MB per-file cap — abandoned`,
        );
        break;
      }
      const merged = new Uint8Array(buf.length + value!.length);
      merged.set(buf);
      merged.set(value!, buf.length);
      buf = merged;

      for (;;) {
        if (mode === "hdr") {
          if (buf.length < 512) break;
          const blk = buf.subarray(0, 512);
          let allZero = true;
          for (let i = 0; i < 512; i++) if (blk[i] !== 0) { allZero = false; break; }
          if (allZero) { buf = buf.subarray(512); continue; }
          const name = hdrDec.decode(blk.subarray(0, 100)).replace(/\0[\s\S]*$/, "");
          const size = parseInt(
            hdrDec.decode(blk.subarray(124, 136)).replace(/\0[\s\S]*$/, "").trim(), 8,
          ) || 0;
          buf = buf.subarray(512);
          member = name.split("/").pop() || name; // members are "{year}/awards.csv"
          remaining = size;
          padding = (512 - (size % 512)) % 512;
          if (wanted.has(member)) {
            mode = "read";
            csv = new CsvRecords();
            memberDec = new TextDecoder("utf-8", { fatal: false });
            header = null;
          }
          else {
            mode = "skip";
            if (PAST_THE_POINT.has(member) && complete.size) { stop = true; break; }
          }
        } else if (mode === "read") {
          const take = Math.min(remaining, buf.length);
          if (!take && remaining) break;
          csv.feed(memberDec.decode(buf.subarray(0, take), { stream: true }), emit);
          buf = buf.subarray(take);
          remaining -= take;
          if (!remaining) {
            csv.end(emit);
            complete.add(member);
            mode = "skip";
            remaining = padding;
            padding = 0;
            if (want.every((w) => complete.has(w))) { stop = true; break; }
          }
        } else {
          const take = Math.min(remaining + padding, buf.length);
          buf = buf.subarray(take);
          if (remaining >= take) remaining -= take;
          else { padding -= take - remaining; remaining = 0; }
          if (!remaining && !padding) mode = "hdr";
          else break;
        }
      }
    }
  } catch (e) {
    console.warn(`  [ocds] ${tag}: stream error after ${(bytes / 1e6).toFixed(0)} MB — ${(e as Error).message}`);
  }
  ctrl.abort();
  bytesUsed += bytes;
  return { complete, bytes };
}

// --- Country-year aggregate -------------------------------------------------

interface CountryYear {
  /** Award (or, for Colombia, contract) records signed in the year. */
  records: number;
  /** Award value in the publisher's own currency; foreign rows excluded. */
  valueDomestic: number;
  /** Domestic value attributable / not attributable to an identified supplier. */
  knownValue: number;
  unknownValue: number;
  /** supplier id -> domestic value (multi-supplier awards split evenly). */
  supplierValue: Map<string, number> | null;
  /**
   * Distinct suppliers with at least one award. Tracked separately from
   * `supplierValue.size` because the Colombian query returns only the head of
   * the distribution (see CO_SUPPLIER_PAGE) while `count(distinct ...)` gives
   * the true figure — 545k against a 100k page in 2024.
   */
  supplierCount: number | null;
}

const AGG = new Map<string, Map<number, CountryYear>>();

function put(iso3: string, year: number, cy: CountryYear): void {
  let byYear = AGG.get(iso3);
  if (!byYear) { byYear = new Map(); AGG.set(iso3, byYear); }
  byYear.set(year, cy);
}

const idx = (header: string[], name: string) => header.indexOf(name);

const num = (s: string | undefined): number => {
  if (!s) return 0;
  const v = Number(s);
  return Number.isFinite(v) ? v : 0;
};

/** Fold one publisher-year out of the registry bulk file. */
async function foldRegistryYear(p: RegistryPub, year: number): Promise<void> {
  const tag = `${p.iso3} ${year} (pub ${p.pub})`;
  const url = `https://data.open-contracting.org/en/publication/${p.pub}/download?name=${year}.csv.tar.gz`;
  const want = MEMBERS_FOR[p.need];

  // Award key -> value. Only built when a supplier/contract join is needed, so
  // Brazil (need "awards") streams 561k rows without allocating a map.
  const awardVal = new Map<string, number>();
  const awardCcy = new Map<string, string>();
  const awardSup = new Map<string, string[]>();
  let records = 0;
  let directDomestic = 0; // used in "awards" mode, where there is no join

  const onRow: MemberHandler = (member, header, row) => {
    if (member === "awards.csv") {
      records++;
      const iAmt = idx(header, "value_amount");
      const iCcy = idx(header, "value_currency");
      const amt = iAmt < 0 ? 0 : num(row[iAmt]);
      const ccy = iCcy < 0 ? "" : (row[iCcy] || "").trim();
      if (p.need === "awards") {
        if (p.currency && ccy === p.currency) directDomestic += amt;
        return;
      }
      const iOcid = idx(header, "main_ocid");
      const iId = idx(header, "id");
      if (iOcid < 0 || iId < 0) return; // pre-2020 flatten-tool `_link` schema — unsupported
      const key = `${row[iOcid]}|${row[iId]}`;
      if (amt > 0) { awardVal.set(key, amt); awardCcy.set(key, ccy); }
      else if (!awardVal.has(key)) { awardVal.set(key, 0); awardCcy.set(key, ccy); }
    } else if (member === "awards_suppliers.csv") {
      const iOcid = idx(header, "main_ocid");
      const iAward = idx(header, "awards_id");
      const iSup = idx(header, "id");
      if (iOcid < 0 || iAward < 0 || iSup < 0) return;
      const sup = (row[iSup] || "").trim();
      if (!sup) return; // no identifier -> the award's value counts as unknown
      const key = `${row[iOcid]}|${row[iAward]}`;
      const list = awardSup.get(key);
      if (list) { if (!list.includes(sup)) list.push(sup); }
      else awardSup.set(key, [sup]);
    } else if (member === "contracts.csv") {
      // Value fallback only. Never added on top of an award value that exists —
      // that is the classic OCDS double-count.
      const iOcid = idx(header, "main_ocid");
      const iAward = idx(header, "awardID");
      const iAmt = idx(header, "value_amount");
      const iCcy = idx(header, "value_currency");
      if (iOcid < 0 || iAward < 0 || iAmt < 0) return;
      const key = `${row[iOcid]}|${row[iAward]}`;
      const existing = awardVal.get(key);
      if (existing === undefined || existing > 0) return;
      const amt = num(row[iAmt]);
      if (amt <= 0) return;
      awardVal.set(key, existing + amt);
      if (iCcy >= 0) awardCcy.set(key, (row[iCcy] || "").trim());
    }
  };

  const res = await readTarPrefix(url, want, onRow, tag);
  if (!res) return;
  if (!res.complete.has("awards.csv")) {
    console.warn(`  [ocds] ${tag}: awards.csv incomplete — year dropped`);
    return;
  }
  if (!records) {
    console.warn(`  [ocds] ${tag}: zero award rows — year dropped`);
    return;
  }

  if (p.need === "awards") {
    put(p.iso3, year, {
      records, valueDomestic: directDomestic, knownValue: 0, unknownValue: 0,
      supplierValue: null, supplierCount: null,
    });
    console.log(`  [ocds] ${tag}: ${records} awards, ${(res.bytes / 1e6).toFixed(0)} MB`);
    return;
  }

  const haveSuppliers = res.complete.has("awards_suppliers.csv");
  const supplierValue = haveSuppliers ? new Map<string, number>() : null;
  let valueDomestic = 0;
  let knownValue = 0;
  let unknownValue = 0;
  for (const [key, amt] of awardVal) {
    if (amt <= 0) continue;
    if (p.currency && awardCcy.get(key) !== p.currency) continue; // foreign-currency row
    valueDomestic += amt;
    if (!supplierValue) continue;
    const sups = awardSup.get(key);
    if (!sups || !sups.length) { unknownValue += amt; continue; }
    knownValue += amt;
    const share = amt / sups.length;
    for (const s of sups) supplierValue.set(s, (supplierValue.get(s) ?? 0) + share);
  }
  put(p.iso3, year, {
    records, valueDomestic, knownValue, unknownValue, supplierValue,
    supplierCount: supplierValue ? supplierValue.size : null,
  });
  console.log(
    `  [ocds] ${tag}: ${records} awards, ${valueDomestic.toExponential(3)} ${p.currency}` +
      (supplierValue
        ? `, ${supplierValue.size} suppliers, cov ${(knownValue / (knownValue + unknownValue || 1)).toFixed(3)}`
        : "") +
      `, ${(res.bytes / 1e6).toFixed(0)} MB`,
  );
}

// --- Colombia: datos.gov.co Socrata (SECOP II) ------------------------------

const CO_DATASET = "jbjy-vk9h";
/**
 * SECOP II was still being adopted before 2020 (142k contracts in 2019 against
 * 357k in 2020), so earlier years would make the count series an adoption curve
 * rather than a procurement series. 2026 is partial.
 */
const CO_YEARS = [2020, 2021, 2022, 2023, 2024, 2025];
/**
 * `valor_del_contrato` carries data-entry errors that dwarf the real universe
 * (2019 sums to 7.7e20 COP). This per-contract ceiling removes 4 rows in 2024
 * and brings the total to a plausible ~126 tn COP (~USD 31 bn).
 */
const CO_VALUE_CEILING = 1_000_000_000_000;
/** The publisher's own sentinel for "supplier not identified". */
const CO_UNKNOWN_SUPPLIER = "No Definido";
/**
 * HHI is a sum of squared shares, so it is carried by the head of the
 * distribution; Colombia has ~545k suppliers a year and the 100k largest hold
 * essentially all of it. One page instead of eleven.
 */
const CO_SUPPLIER_PAGE = 100_000;

function soql(params: Record<string, string>): string {
  const qs = Object.entries(params).map(
    ([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`,
  );
  return `https://www.datos.gov.co/resource/${CO_DATASET}.json?${qs.join("&")}`;
}

async function foldColombia(): Promise<void> {
  for (const year of CO_YEARS) {
    const where =
      `fecha_de_firma >= '${year}-01-01' AND fecha_de_firma < '${year + 1}-01-01' ` +
      `AND valor_del_contrato < ${CO_VALUE_CEILING}`;
    // One aggregate covers count, value and the true distinct-supplier count
    // (the paged query below only sees the head of the distribution).
    const totals = await fetchJson<Array<{ n: string; v: string; s: string }>>(
      soql({
        $select: "count(1) AS n, sum(valor_del_contrato) AS v, count(distinct documento_proveedor) AS s",
        $where: where,
      }),
      { timeoutMs: 90_000 },
    );
    if (!totals?.length) { console.warn(`  [ocds] COL ${year}: totals query failed`); continue; }
    // The publisher's sentinel bucket is the unidentified-supplier value; it is
    // what the coverage gate weighs, so it is measured, not assumed.
    const unknown = await fetchJson<Array<{ n: string; v: string }>>(
      soql({
        $select: "count(1) AS n, sum(valor_del_contrato) AS v",
        $where: `${where} AND documento_proveedor = '${CO_UNKNOWN_SUPPLIER}'`,
      }),
      { timeoutMs: 90_000 },
    );
    const top = await fetchJson<Array<{ documento_proveedor: string; v: string }>>(
      soql({
        $select: "documento_proveedor, sum(valor_del_contrato) AS v",
        $where: `${where} AND documento_proveedor != '${CO_UNKNOWN_SUPPLIER}'`,
        $group: "documento_proveedor",
        $order: "v DESC",
        $limit: String(CO_SUPPLIER_PAGE),
      }),
      { timeoutMs: 90_000 },
    );

    const records = Number(totals[0].n);
    const valueDomestic = Number(totals[0].v);
    if (!Number.isFinite(records) || !records || !Number.isFinite(valueDomestic)) continue;
    const unknownRows = unknown?.length ? Number(unknown[0].n) : 0;
    const unknownValue = unknown?.length && Number.isFinite(Number(unknown[0].v)) ? Number(unknown[0].v) : 0;
    const knownValue = Math.max(0, valueDomestic - unknownValue);
    const distinct = Number(totals[0].s) - (unknownRows > 0 ? 1 : 0);

    const supplierValue = top?.length ? new Map<string, number>() : null;
    if (supplierValue && top) {
      for (const r of top) {
        const v = Number(r.v);
        if (r.documento_proveedor && Number.isFinite(v) && v > 0) {
          supplierValue.set(r.documento_proveedor, v);
        }
      }
    }
    put("COL", year, {
      records, valueDomestic, knownValue, unknownValue, supplierValue,
      supplierCount: Number.isFinite(distinct) && distinct > 0 ? distinct : null,
    });
    console.log(
      `  [ocds] COL ${year}: ${records} contratos, ${valueDomestic.toExponential(3)} COP, ` +
        `${distinct} suppliers (${supplierValue?.size ?? 0} in the value head), ` +
        `cov ${(knownValue / (valueDomestic || 1)).toFixed(3)}`,
    );
  }
}

// --- Argentina: datos.gob.ar CKAN (COMPR.AR adjudicaciones) -----------------

const AR_CSV =
  "https://infra.datos.gob.ar/catalog/jgm/dataset/4/distribution/4.22/download/Adjudicaciones.csv";
/** Verified value set of the `Moneda` column; only the domestic one is summed. */
const AR_DOMESTIC_CURRENCY = "Peso Argentino";
/** 2016-2017 are platform ramp-up (143 and 3,898 rows); 2026 is partial. */
const AR_YEARS = new Set([2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025]);

async function foldArgentina(): Promise<void> {
  const text = await fetchText(AR_CSV, { timeoutMs: 180_000, ua: BROWSER_UA });
  if (!text) { console.warn("  [ocds] ARG: Adjudicaciones.csv download failed"); return; }
  bytesUsed += text.length;
  const csv = new CsvRecords();
  let header: string[] | null = null;
  const byYear = new Map<number, CountryYear>();
  const onRow = (row: string[]) => {
    if (!header) { header = row; return; }
    const h = header;
    const year = Number(row[idx(h, "Ejercicio")]);
    if (!AR_YEARS.has(year)) return;
    let cy = byYear.get(year);
    if (!cy) {
      cy = {
        records: 0, valueDomestic: 0, knownValue: 0, unknownValue: 0,
        supplierValue: new Map(), supplierCount: null,
      };
      byYear.set(year, cy);
    }
    cy.records++;
    if ((row[idx(h, "Moneda")] || "").trim() !== AR_DOMESTIC_CURRENCY) return;
    const amt = num(row[idx(h, "Monto")]);
    if (amt <= 0) return;
    cy.valueDomestic += amt;
    const cuit = (row[idx(h, "CUIT")] || "").trim();
    if (!cuit) { cy.unknownValue += amt; return; }
    cy.knownValue += amt;
    cy.supplierValue!.set(cuit, (cy.supplierValue!.get(cuit) ?? 0) + amt);
  };
  csv.feed(text, onRow);
  csv.end(onRow);
  for (const [year, cy] of byYear) {
    cy.supplierCount = cy.supplierValue!.size;
    put("ARG", year, cy);
    console.log(
      `  [ocds] ARG ${year}: ${cy.records} adjudicaciones, ${cy.valueDomestic.toExponential(3)} ARS, ` +
        `${cy.supplierValue!.size} CUIT`,
    );
  }
}

// --- GDP denominator (World Bank, current LCU) ------------------------------

const GDP_INDICATOR = "NY.GDP.MKTP.CN";

async function fetchGdpLcu(iso3s: string[]): Promise<Map<string, Map<number, number>>> {
  const out = new Map<string, Map<number, number>>();
  const url =
    `https://api.worldbank.org/v2/country/${iso3s.join(";")}/indicator/${GDP_INDICATOR}` +
    "?format=json&per_page=1000&date=2018:2025";
  const json = await fetchJson<
    [unknown, Array<{ countryiso3code: string; date: string; value: number | null }>]
  >(url);
  const rows = json?.[1];
  if (!rows?.length) {
    console.warn("  [ocds] World Bank GDP (current LCU) unavailable — no GDP-share indicator");
    return out;
  }
  for (const r of rows) {
    if (r.value == null || !Number.isFinite(r.value)) continue;
    const y = Number(r.date);
    if (!Number.isFinite(y)) continue;
    let m = out.get(r.countryiso3code);
    if (!m) { m = new Map(); out.set(r.countryiso3code, m); }
    m.set(y, r.value);
  }
  return out;
}

// --- Per-country deep links -------------------------------------------------

const REGISTRY_BY_ISO = new Map(REGISTRY.map((p) => [p.iso3, p]));

/**
 * The exact publisher record behind each country's row. `url_root` in the source
 * record is the OCP Data Registry landing page, so every one of these is
 * strictly more specific — and two of them leave the registry domain entirely
 * for the national portal that actually published the numbers.
 */
function deepLink(iso3: string): string {
  if (iso3 === "COL") {
    return `https://www.datos.gov.co/Gastos-Gubernamentales/SECOP-II-Contratos-Electr-nicos/${CO_DATASET}`;
  }
  if (iso3 === "ARG") return "https://datos.gob.ar/dataset/sistema-de-contrataciones-electronicas";
  const p = REGISTRY_BY_ISO.get(iso3);
  return p
    ? `https://data.open-contracting.org/en/publication/${p.pub}`
    : "https://data.open-contracting.org/en/search/";
}

// --- Indicator assembly -----------------------------------------------------

const SOURCE_KEY = "OCDS_PROCUREMENT";
const SOURCE_NAME = "Open Contracting Partnership · portales nacionales de compra pública (OCDS)";

interface Pick {
  id: string;
  label_es: string;
  label_en: string;
  unit: string;
  good_direction: "up" | "down" | "neutral";
  pillars: string[];
  citation_prefix: string;
  /** null -> this country-year does not contribute to this indicator. */
  value: (
    cy: CountryYear, iso3: string, year: number, gdp: Map<string, Map<number, number>>,
  ) => number | null;
}

/** Herfindahl-Hirschman index over identified suppliers' award value, 0-1. */
function hhi(cy: CountryYear): number | null {
  if (!cy.supplierValue || cy.knownValue <= 0) return null;
  let sum = 0;
  for (const v of cy.supplierValue.values()) {
    const s = v / cy.knownValue;
    sum += s * s;
  }
  return sum;
}

function coverageOk(cy: CountryYear): boolean {
  const denom = cy.knownValue + cy.unknownValue;
  return denom > 0 && cy.knownValue / denom >= MIN_SUPPLIER_COVERAGE;
}

const PICKS: Pick[] = [
  {
    id: "ocds_award_records",
    label_es: "Contratos adjudicados registrados en la plataforma nacional de compra pública",
    label_en: "Awarded contracts recorded on the national public-procurement platform",
    unit: "contratos",
    good_direction: "neutral",
    pillars: ["gobernanza-democratica", "trabajo-economia"],
    citation_prefix: "ocds-count",
    value: (cy) => (cy.records > 0 ? cy.records : null),
  },
  {
    id: "ocds_procurement_value_gdp",
    label_es: "Valor adjudicado en compra pública como porcentaje del PIB",
    label_en: "Awarded procurement value as a share of GDP",
    unit: "% del PIB",
    good_direction: "neutral",
    pillars: ["gobernanza-democratica", "trabajo-economia"],
    citation_prefix: "ocds-gdp",
    value: (cy, iso3, year, gdp) => {
      const g = gdp.get(iso3)?.get(year);
      if (!g || g <= 0 || cy.valueDomestic <= 0) return null;
      return (cy.valueDomestic / g) * 100;
    },
  },
  {
    id: "ocds_supplier_hhi",
    label_es: "Concentración de proveedores en la compra pública (índice Herfindahl-Hirschman)",
    label_en: "Supplier concentration in public procurement (Herfindahl-Hirschman index)",
    unit: "índice HHI (0-1)",
    good_direction: "down",
    pillars: ["gobernanza-democratica", "justicia-estado-derecho", "trabajo-economia"],
    citation_prefix: "ocds-hhi",
    value: (cy) => (coverageOk(cy) ? hhi(cy) : null),
  },
  {
    id: "ocds_top10_supplier_share",
    label_es: "Participación de los 10 mayores proveedores en el valor adjudicado",
    label_en: "Share of awarded value going to the ten largest suppliers",
    unit: "% del valor adjudicado",
    good_direction: "down",
    pillars: ["gobernanza-democratica", "justicia-estado-derecho", "trabajo-economia"],
    citation_prefix: "ocds-top10",
    value: (cy) => {
      if (!coverageOk(cy) || !cy.supplierValue || cy.knownValue <= 0) return null;
      const top = [...cy.supplierValue.values()].sort((a, b) => b - a).slice(0, 10);
      return (top.reduce((a, b) => a + b, 0) / cy.knownValue) * 100;
    },
  },
  {
    id: "ocds_supplier_count",
    label_es: "Proveedores distintos con al menos una adjudicación en el año",
    label_en: "Distinct suppliers winning at least one award in the year",
    unit: "proveedores",
    good_direction: "up",
    pillars: ["gobernanza-democratica", "trabajo-economia"],
    citation_prefix: "ocds-suppliers",
    value: (cy) => (coverageOk(cy) && cy.supplierCount ? cy.supplierCount : null),
  },
];

export const adapterOcdsProcurement: Adapter = {
  name: "OCDS public procurement (OCP Data Registry + national portals)",
  run: async () => {
    // Track A first: the cheap publisher-side aggregates, so a byte cap hit on
    // the bulk track can never cost us Colombia or Argentina.
    await foldColombia().catch((e) => console.warn(`  [ocds] COL failed: ${(e as Error).message}`));
    await foldArgentina().catch((e) => console.warn(`  [ocds] ARG failed: ${(e as Error).message}`));

    // Track B: the registry prefix stream, one country-year at a time so a
    // failure is isolated and the running byte total is always accurate.
    outer: for (const p of REGISTRY) {
      for (const year of p.years) {
        if (Date.now() - startedAt > BUDGET.deadlineMs) {
          console.warn(`  [ocds] wall-clock deadline reached — ${p.iso3} ${year} and the rest skipped`);
          break outer;
        }
        if (bytesUsed > BUDGET.maxBytesTotal) {
          console.warn(`  [ocds] global byte budget spent — ${p.iso3} ${year} and the rest skipped`);
          break outer;
        }
        await foldRegistryYear(p, year).catch(
          (e) => console.warn(`  [ocds] ${p.iso3} ${year} failed: ${(e as Error).message}`),
        );
      }
    }

    const valueCountries = [...AGG.keys()].filter((iso) =>
      [...AGG.get(iso)!.values()].some((cy) => cy.valueDomestic > 0),
    );
    const gdp = valueCountries.length
      ? await fetchGdpLcu(valueCountries)
      : new Map<string, Map<number, number>>();

    const out: IndicatorData[] = [];
    for (const pick of PICKS) {
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso3, byYear] of AGG) {
        const pts: Array<{ year: number; value: number | null }> = [];
        for (const [year, cy] of byYear) pts.push({ year, value: pick.value(cy, iso3, year, gdp) });
        const series = toSeries(pts);
        if (series.length >= 2) byCountry.set(iso3, series); // a lone point is not a series
      }
      if (byCountry.size < 8) {
        console.warn(`  [ocds] ${pick.id}: only ${byCountry.size} countries — below the floor, skipped`);
        continue;
      }
      const spec: IndicatorSpec = {
        id: pick.id,
        label_es: pick.label_es,
        label_en: pick.label_en,
        unit: pick.unit,
        good_direction: pick.good_direction,
        pillars: pick.pillars,
        source_key: SOURCE_KEY,
        source_name: SOURCE_NAME,
        citation_prefix: pick.citation_prefix,
        source_url: deepLink,
      };
      out.push({ spec, byCountry });
    }
    console.log(
      `  [ocds] ${(bytesUsed / 1e6).toFixed(0)} MB downloaded in ` +
        `${((Date.now() - startedAt) / 1000).toFixed(0)}s across ${AGG.size} countries`,
    );
    return out;
  },
};
