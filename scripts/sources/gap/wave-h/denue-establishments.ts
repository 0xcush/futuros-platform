/**
 * denue-establishments.ts · INEGI DENUE (Directorio Estadístico Nacional de
 * Unidades Económicas), Mexico, 32 entidades federativas.
 *
 * Why this is NOT a country_series adapter: DENUE covers Mexico only (1 of the
 * 25 Futuros countries), far under the 8-country floor. Its natural home is the
 * ADM1 layer (32 states), so this module exports fetch + pure aggregation
 * helpers that scripts/bake-adm1-denue.ts consumes. It deliberately exports no
 * `Adapter` for ALL_ADAPTERS.
 *
 * Endpoint (keyless, verified live 2026-09-30):
 *   current edition   https://www.inegi.org.mx/contenidos/masiva/denue/denue_{NN}_csv.zip
 *   past editions     https://www.inegi.org.mx/contenidos/masiva/denue/{YYYY}_{MM}/denue_{NN}_{MMYY}_csv.zip
 * A state too large for one zip (15 · México) is split into parts
 *   denue_15_1_csv.zip, denue_15_2_csv.zip (and ..._1_{MMYY}_csv.zip in the past).
 * A missing path answers HTTP 200 with a 2,263-byte HTML stub, so a response is
 * only accepted when it starts with the zip magic "PK\x03\x04".
 *
 * PRIVACY: each CSV row is a business with name, address, phone and e-mail.
 * This module reduces rows to counts by cve_ent x SCIAN 2-digit sector x
 * personal-ocupado band in memory; no row-level field ever leaves `aggregateDenueCsv`.
 *
 * Caveat (documented in every note): DENUE counts reflect directory coverage,
 * refreshed mainly in the large-establishment segment between economic-census
 * waves. `fecha_alta` clusters on update waves (2010-07, 2014-12, 2019-11,
 * 2024-11), so a change between editions is NOT a business-birth rate and must
 * never be presented as one.
 *
 * License: INEGI Términos de Libre Uso de la Información (reuse, redistribution
 * and commercial use allowed; credit "Fuente: INEGI, DENUE <edición>"; mark
 * derived calculations as Futuros' own).
 */
import { inflateRawSync } from "node:zlib";

export const DENUE_BASE = "https://www.inegi.org.mx/contenidos/masiva/denue";
export const DENUE_LANDING = "https://www.inegi.org.mx/app/descarga/?ti=6";
export const DENUE_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0 Safari/537.36";

/** One DENUE edition. `folder` is null for the current edition (root path). */
export interface DenueEdition {
  /** INEGI's own edition label, e.g. "05_2026". */
  label: string;
  /** Series year the edition stands for (one edition per calendar year). */
  year: number;
  /** "YYYY_MM" folder of an archived edition; null = current edition at the root. */
  folder: string | null;
}

/**
 * Pinned editions, one per calendar year (the latest reachable edition in that
 * year). Verified by HEAD on 2026-09-30: 2019_04 .. 2025_05 exist as dated
 * folders; 2023_05 and 2025_11 are NOT published under the pattern (stub), so
 * 2023 uses 11_2023 and 2025 uses 05_2025. The current edition (root path) is
 * asserted against its own metadata title by `assertCurrentEdition`.
 */
export const DENUE_EDITIONS: DenueEdition[] = [
  { label: "11_2019", year: 2019, folder: "2019_11" },
  { label: "11_2020", year: 2020, folder: "2020_11" },
  { label: "11_2021", year: 2021, folder: "2021_11" },
  { label: "11_2022", year: 2022, folder: "2022_11" },
  { label: "11_2023", year: 2023, folder: "2023_11" },
  { label: "11_2024", year: 2024, folder: "2024_11" },
  { label: "05_2025", year: 2025, folder: "2025_05" },
  { label: "05_2026", year: 2026, folder: null },
];
export const DENUE_CURRENT = DENUE_EDITIONS[DENUE_EDITIONS.length - 1]!;

/** INEGI clave de entidad → ISO 3166-2:MX suffix used by ADM1_BY_ISO3.MEX[].code. */
export const CVE_ENT_TO_ISO: Record<string, string> = {
  "01": "AGU", "02": "BCN", "03": "BCS", "04": "CAM", "05": "COA", "06": "COL",
  "07": "CHP", "08": "CHH", "09": "CMX", "10": "DUR", "11": "GUA", "12": "GRO",
  "13": "HID", "14": "JAL", "15": "MEX", "16": "MIC", "17": "MOR", "18": "NAY",
  "19": "NLE", "20": "OAX", "21": "PUE", "22": "QUE", "23": "ROO", "24": "SLP",
  "25": "SIN", "26": "SON", "27": "TAB", "28": "TAM", "29": "TLA", "30": "VER",
  "31": "YUC", "32": "ZAC",
};
export const CVE_ENTS = Object.keys(CVE_ENT_TO_ISO);

/** Canonical personal-ocupado bands (DENUE `per_ocu` labels). */
export const PER_OCU_BANDS = ["0-5", "6-10", "11-30", "31-50", "51-100", "101-250", "251+"] as const;
export type PerOcuBand = (typeof PER_OCU_BANDS)[number] | "unknown";

export function normalizePerOcu(label: string): PerOcuBand {
  const s = label.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const m = s.match(/^(\d+)\s*a\s*(\d+)/);
  if (m) {
    const key = `${m[1]}-${m[2]}`;
    return (PER_OCU_BANDS as readonly string[]).includes(key) ? (key as PerOcuBand) : "unknown";
  }
  // Older editions (11_2019) ship UTF-8 bytes; decoded as latin1 "más" reads
  // "mÃ¡s", so match only the stable "251 y m" prefix.
  if (/^251\s*y\s*m/.test(s)) return "251+";
  return "unknown";
}

/**
 * Zip URL for one state (optionally one part of a split state) in one edition.
 * `part` 0 = unsplit file.
 */
export function denueZipUrl(ed: DenueEdition, cveEnt: string, part = 0): string {
  const stem = part > 0 ? `${cveEnt}_${part}` : cveEnt;
  if (ed.folder == null) return `${DENUE_BASE}/denue_${stem}_csv.zip`;
  const [yyyy, mm] = ed.folder.split("_");
  return `${DENUE_BASE}/${ed.folder}/denue_${stem}_${mm}${yyyy!.slice(2)}_csv.zip`;
}

// ─── zip reading (all members, not just the first CSV) ────────────────────────

export function isZip(buf: Uint8Array): boolean {
  return buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
}

/** True when the buffer carries an end-of-central-directory record (not truncated). */
export function isCompleteZip(buf: Buffer): boolean {
  if (!isZip(buf) || buf.length < 22) return false;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) return true;
  }
  return false;
}

/** Return every member whose name passes `pick`, inflated. Stored/deflate only. */
export function unzipMembers(buf: Buffer, pick: (name: string) => boolean): Array<{ name: string; data: Buffer }> {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return [];
  const cdCount = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out: Array<{ name: string; data: Buffer }> = [];
  for (let n = 0; n < cdCount; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = buf.toString("latin1", p + 46, p + 46 + nameLen);
    if (pick(name) && buf.readUInt32LE(localOff) === 0x04034b50) {
      const lhNameLen = buf.readUInt16LE(localOff + 26);
      const lhExtraLen = buf.readUInt16LE(localOff + 28);
      const start = localOff + 30 + lhNameLen + lhExtraLen;
      const comp = buf.subarray(start, start + compSize);
      const data = method === 0 ? Buffer.from(comp) : method === 8 ? inflateRawSync(comp) : null;
      if (data) out.push({ name, data });
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

export const isDenueDataCsv = (name: string) =>
  /(^|\/)conjunto_de_datos\/[^/]+\.csv$/i.test(name);
export const isDenueMetadata = (name: string) => /(^|\/)metadatos\/[^/]+\.txt$/i.test(name);

/** Pull the edition label ("05_2026") out of metadatos_denue.txt's Title line. */
export function editionFromMetadata(text: string): string | null {
  const m = text.match(/Title:[^\n]*DENUE\)?\s*(\d{2}_\d{4})/);
  return m ? m[1]! : null;
}

// ─── aggregation ──────────────────────────────────────────────────────────────

/** Counts for one state in one edition. Aggregates only. */
export interface DenueStateAgg {
  cve_ent: string;
  total: number;
  /** SCIAN 2-digit sector → establishments. */
  by_scian2: Record<string, number>;
  /** personal-ocupado band → establishments. */
  by_per_ocu: Record<string, number>;
}

export function emptyAgg(cveEnt: string): DenueStateAgg {
  return { cve_ent: cveEnt, total: 0, by_scian2: {}, by_per_ocu: {} };
}

export function mergeAgg(into: DenueStateAgg, from: DenueStateAgg): DenueStateAgg {
  into.total += from.total;
  for (const [k, v] of Object.entries(from.by_scian2)) into.by_scian2[k] = (into.by_scian2[k] ?? 0) + v;
  for (const [k, v] of Object.entries(from.by_per_ocu)) into.by_per_ocu[k] = (into.by_per_ocu[k] ?? 0) + v;
  return into;
}

/**
 * Stream a DENUE CSV (already decoded to a JS string) into per-state counts.
 * RFC-4180 quoting (embedded commas, quotes and newlines are handled). Only three
 * columns are read: cve_ent, codigo_act, per_ocu (header match is case-insensitive).
 * Some state ZIPs omit `cve_ent` and encode the entity only in the filename; pass
 * `defaultEnt` for those. Rows whose cve_ent is not a valid 01..32 code or whose
 * codigo_act is not 6 digits are counted in `rejected` and never enter a total.
 */
export function aggregateDenueCsv(
  text: string,
  defaultEnt?: string,
): { byEnt: Map<string, DenueStateAgg>; rejected: number } {
  const byEnt = new Map<string, DenueStateAgg>();
  let rejected = 0;
  let header: string[] | null = null;
  let iEnt = -1, iAct = -1, iOcu = -1;
  const len = text.length;
  let pos = 0;

  /** Read one field starting at `pos`; returns value and the delimiter char code after it. */
  const readField = (): { v: string; delim: number } => {
    if (text.charCodeAt(pos) === 34) {
      let i = pos + 1;
      let hasEsc = false;
      for (;;) {
        const q = text.indexOf('"', i);
        if (q < 0) { const v = text.slice(pos + 1); pos = len; return { v, delim: -1 }; }
        if (text.charCodeAt(q + 1) === 34) { hasEsc = true; i = q + 2; continue; }
        let v = text.slice(pos + 1, q);
        if (hasEsc) v = v.replace(/""/g, '"');
        pos = q + 1;
        // skip anything between closing quote and delimiter (malformed input)
        while (pos < len) {
          const c = text.charCodeAt(pos);
          if (c === 44 || c === 10) break;
          pos++;
        }
        const delim = pos < len ? text.charCodeAt(pos) : -1;
        pos++;
        return { v, delim };
      }
    }
    let i = pos;
    while (i < len) {
      const c = text.charCodeAt(i);
      if (c === 44 || c === 10) break;
      i++;
    }
    let v = text.slice(pos, i);
    if (v.endsWith("\r")) v = v.slice(0, -1);
    const delim = i < len ? text.charCodeAt(i) : -1;
    pos = i + 1;
    return { v, delim };
  };

  while (pos < len) {
    const row: string[] = [];
    for (;;) {
      const { v, delim } = readField();
      row.push(v);
      if (delim !== 44) break;
    }
    if (!header) {
      header = row.map((h) => h.replace(/^\uFEFF/, "").replace(/\r$/, "").trim());
      const lower = header.map((h) => h.toLowerCase());
      iEnt = lower.indexOf("cve_ent");
      iAct = lower.indexOf("codigo_act");
      iOcu = lower.indexOf("per_ocu");
      if (iAct < 0 || iOcu < 0 || (iEnt < 0 && !defaultEnt)) {
        throw new Error(`DENUE CSV missing required column (cve_ent/codigo_act/per_ocu): ${header.slice(0, 8).join(",")}`);
      }
      continue;
    }
    if (row.length === 1 && row[0]!.trim() === "") continue;
    const ent = (iEnt >= 0 ? (row[iEnt] ?? "").trim() : defaultEnt ?? "").padStart(2, "0");
    const act = (row[iAct] ?? "").trim();
    if (!CVE_ENT_TO_ISO[ent] || !/^\d{6}$/.test(act)) { rejected++; continue; }
    let a = byEnt.get(ent);
    if (!a) { a = emptyAgg(ent); byEnt.set(ent, a); }
    a.total++;
    const s2 = act.slice(0, 2);
    a.by_scian2[s2] = (a.by_scian2[s2] ?? 0) + 1;
    const band = normalizePerOcu(row[iOcu] ?? "");
    a.by_per_ocu[band] = (a.by_per_ocu[band] ?? 0) + 1;
  }
  return { byEnt, rejected };
}

// ─── derived indicators (pure; Futuros' own calculations on INEGI counts) ─────

export interface DenueIndicatorDef {
  id: string;
  label_es: string;
  label_en: string;
  unit: string;
  good_direction: "up" | "down" | "neutral";
  /** Parameter slug the indicator belongs to (see public/data/parameters.json). */
  parameter: string;
  /** Citation-id stem, `denue-<stem>-...`. */
  stem: string;
  compute: (a: DenueStateAgg) => number | null;
}

const share = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 10000) / 100 : null);
const sumSectors = (a: DenueStateAgg, codes: string[]) => codes.reduce((s, c) => s + (a.by_scian2[c] ?? 0), 0);

export const DENUE_INDICATORS: DenueIndicatorDef[] = [
  {
    id: "denue_establishments_total",
    label_es: "Unidades económicas activas (DENUE)",
    label_en: "Active business establishments (DENUE)",
    unit: "establecimientos",
    good_direction: "neutral",
    parameter: "trabajo-economia",
    stem: "total",
    compute: (a) => (a.total > 0 ? a.total : null),
  },
  {
    id: "denue_micro_share",
    label_es: "Participación de micronegocios (0 a 5 personas ocupadas) en el total de establecimientos",
    label_en: "Share of micro-establishments (0 to 5 persons employed) in all establishments",
    unit: "%",
    good_direction: "neutral",
    parameter: "trabajo-economia",
    stem: "micro",
    compute: (a) => share(a.by_per_ocu["0-5"] ?? 0, a.total),
  },
  {
    id: "denue_manufacturing_share",
    label_es: "Participación de la manufactura (SCIAN 31-33) en los establecimientos",
    label_en: "Manufacturing (NAICS-MX 31-33) share of establishments",
    unit: "%",
    good_direction: "neutral",
    parameter: "trabajo-economia",
    stem: "manuf",
    compute: (a) => share(sumSectors(a, ["31", "32", "33"]), a.total),
  },
  {
    id: "denue_info_prof_services_share",
    label_es: "Participación de servicios de información y profesionales (SCIAN 51 y 54) en los establecimientos",
    label_en: "Information and professional services (NAICS-MX 51 and 54) share of establishments",
    unit: "%",
    good_direction: "up",
    parameter: "innovacion-soberania-tecnologica",
    stem: "infoprof",
    compute: (a) => share(sumSectors(a, ["51", "54"]), a.total),
  },
  {
    id: "denue_health_establishments",
    label_es: "Establecimientos de servicios de salud y asistencia social (SCIAN 62)",
    label_en: "Health care and social assistance establishments (NAICS-MX 62)",
    unit: "establecimientos",
    good_direction: "neutral",
    parameter: "salud",
    stem: "salud",
    compute: (a) => ((a.by_scian2["62"] ?? 0) > 0 ? a.by_scian2["62"]! : null),
  },
];

/** The indicator baked into ADM1 cells (the only eje whose MEX slot is still synthetic). */
export const DENUE_BAKED_INDICATOR = DENUE_INDICATORS.find((d) => d.id === "denue_info_prof_services_share")!;

/**
 * National anchor = the SAME computation on the sum of all 32 states. Returns
 * null unless every one of the 32 states is present (a partial sum would be a
 * silently wrong national figure).
 */
export function nationalAgg(states: DenueStateAgg[]): DenueStateAgg | null {
  const seen = new Set(states.map((s) => s.cve_ent));
  if (CVE_ENTS.some((c) => !seen.has(c))) return null;
  const nat = emptyAgg("00");
  for (const s of states) mergeAgg(nat, s);
  return nat;
}

// ─── snapshot (the committed aggregate the bake reads offline) ────────────────

export interface DenueSnapshotEdition {
  label: string;
  year: number;
  /** Edition label read back from the current zip's metadata (null for archived). */
  metadata_label: string | null;
  states: Array<DenueStateAgg & { urls: string[] }>;
  rejected_rows: number;
}

export interface DenueSnapshot {
  source: string;
  license: string;
  retrieved_at: string;
  landing: string;
  caveat_es: string;
  editions: DenueSnapshotEdition[];
}

// ─── network ─────────────────────────────────────────────────────────────────

async function fetchZip(url: string, timeoutMs = 1_200_000, retries = 4): Promise<Buffer | null> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": DENUE_UA }, signal: AbortSignal.timeout(timeoutMs) });
      if (!r.ok) { if (attempt === retries) return null; continue; }
      const buf = Buffer.from(await r.arrayBuffer());
      if (!isZip(buf)) return null; // 2,263-byte HTML stub = "not published"
      // INEGI drops long transfers mid-body (curl exit 18 seen live 2026-09-30):
      // a truncated zip has the magic but no end-of-central-directory. Retry it.
      const declared = Number(r.headers.get("content-length") ?? NaN);
      if (!isCompleteZip(buf) || (Number.isFinite(declared) && declared !== buf.length)) {
        console.warn(`  [denue] truncated zip (${buf.length} of ${declared} bytes) ${url}, retrying`);
        if (attempt === retries) return null;
        continue;
      }
      return buf;
    } catch (e) {
      if (attempt === retries) {
        console.warn(`  [denue] fetch failed ${url}: ${(e as Error).message}`);
        return null;
      }
    }
  }
  return null;
}

/**
 * Fetch and aggregate one state in one edition. Tries the unsplit file first,
 * then parts _1, _2, ... until a part is missing. Returns null when nothing was
 * published (never an empty/zero aggregate).
 */
export async function fetchDenueState(
  ed: DenueEdition,
  cveEnt: string,
): Promise<{ agg: DenueStateAgg; urls: string[]; rejected: number; metadataLabel: string | null } | null> {
  const parts: Array<{ url: string; buf: Buffer }> = [];
  const whole = denueZipUrl(ed, cveEnt, 0);
  const wholeBuf = await fetchZip(whole);
  if (wholeBuf) parts.push({ url: whole, buf: wholeBuf });
  else {
    for (let part = 1; part <= 9; part++) {
      const u = denueZipUrl(ed, cveEnt, part);
      const b = await fetchZip(u);
      if (!b) break;
      parts.push({ url: u, buf: b });
    }
  }
  if (!parts.length) return null;

  const agg = emptyAgg(cveEnt);
  let rejected = 0;
  let metadataLabel: string | null = null;
  for (const { url, buf } of parts) {
    const meta = unzipMembers(buf, isDenueMetadata)[0];
    if (meta && !metadataLabel) metadataLabel = editionFromMetadata(meta.data.toString("utf8"));
    const members = unzipMembers(buf, isDenueDataCsv);
    if (!members.length) {
      console.warn(`  [denue] no conjunto_de_datos CSV in ${url}`);
      return null;
    }
    for (const m of members) {
      const { byEnt, rejected: rj } = aggregateDenueCsv(m.data.toString("latin1"), cveEnt);
      rejected += rj;
      for (const [ent, a] of byEnt) {
        if (ent !== cveEnt) {
          // A state file carrying another state's rows would double count.
          rejected += a.total;
          continue;
        }
        mergeAgg(agg, a);
      }
    }
  }
  if (agg.total === 0) return null;
  return { agg, urls: parts.map((p) => p.url), rejected, metadataLabel };
}

/** Throw if INEGI's current (root-path) edition is no longer the pinned one. */
export function assertCurrentEdition(metadataLabel: string | null): void {
  if (metadataLabel !== DENUE_CURRENT.label) {
    throw new Error(
      `DENUE current edition is "${metadataLabel ?? "unreadable"}" but this module pins ` +
        `"${DENUE_CURRENT.label}". Move the old current edition into DENUE_EDITIONS with its ` +
        `dated folder, pin the new label, and re-fetch.`,
    );
  }
}

export async function fetchDenueEdition(
  ed: DenueEdition,
  concurrency = 4,
): Promise<DenueSnapshotEdition | null> {
  const states: DenueSnapshotEdition["states"] = [];
  let rejected = 0;
  let metadataLabel: string | null = null;
  let cursor = 0;
  const worker = async () => {
    while (cursor < CVE_ENTS.length) {
      const ent = CVE_ENTS[cursor++]!;
      const r = await fetchDenueState(ed, ent);
      if (!r) { console.warn(`  [denue] ${ed.label} · ${ent}: not published / unreadable`); continue; }
      states.push({ ...r.agg, urls: r.urls });
      rejected += r.rejected;
      if (ed.folder == null && r.metadataLabel) metadataLabel = r.metadataLabel;
      console.log(`  [denue] ${ed.label} · ${ent} ${CVE_ENT_TO_ISO[ent]}: ${r.agg.total} establecimientos`);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  if (ed.folder == null) assertCurrentEdition(metadataLabel);
  if (states.length !== CVE_ENTS.length) {
    console.warn(`  [denue] ${ed.label}: only ${states.length}/32 states; edition dropped (no partial national).`);
    return null;
  }
  states.sort((a, b) => a.cve_ent.localeCompare(b.cve_ent));
  return { label: ed.label, year: ed.year, metadata_label: metadataLabel, states, rejected_rows: rejected };
}
