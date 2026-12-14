/**
 * Latinobarómetro · public opinion on democracy, from the provider's own open
 * bulk microdata (keyless mirror of the gated LATINOBAROMETRO_ACCESS path).
 *
 * The old registration form is gone: every wave page
 * (https://www.latinobarometro.org/latinobarometro-<YEAR>) now links plain
 * zip downloads under /documents/LAT-<YEAR>/. Live check 2026-09-30: HTTP 200,
 * no cookie, no session, no terms click-through.
 *
 * What Futuros computes (country-year aggregates only, never microdata):
 *   - lb_apoyo_democracia     share who say "la democracia es preferible a
 *                             cualquier otra forma de gobierno" (concept
 *                             A_001_001 in the provider's crosswalk).
 *   - lb_satisfaccion_democracia  share "muy" + "más bien" satisfied with how
 *                             democracy works in their country (A_003_031).
 * Both are weighted by the provider's weight `wt`. The base keeps "no sabe"
 * and "no responde" (codes -1/-2 in every wave 2016-2024), as
 * Latinobarómetro's own published reports do, so the numbers reconcile with
 * the report (2023: URY 69.4, ARG 61.6, BRA 45.6, GTM 29.0 vs report 69/62/
 * 46/29) rather than running a few points higher. Codes -3/-4/-5 (not
 * applicable / not asked / missing) leave the respondent out of the base.
 *
 * Question codes move between waves (support: P8STGBS in 2016 → P11STGBS in
 * 2024), so each wave carries its own code, taken from the provider's
 * crosswalk https://www.latinobarometro.org/documents/latinobarometro-serie-de-tiempo-1995-2024.xlsx
 * (rows A_001_001 and A_003_031).
 *
 * Formats: 2024 ships CSV (semicolon, UTF-8 BOM, floats "1.0"); 2016-2023
 * ship only Stata .dta release 114/115, read by the dependency-free reader
 * below. Parser guard: for every Stata wave the variable's own value label
 * for code 1 must match the expected answer text, and every wave's answer
 * domain is checked. A mismatch throws inside the wave and the whole adapter
 * returns [] loudly: a moved question code must never ship as the wrong
 * question.
 *
 * Coverage: 17 of Futuros' 25 geos (IDENPA = ISO 3166 numeric / M49).
 * Not surveyed by Latinobarómetro: BLZ CUB GUY HTI JAM SUR TTO. NIC is
 * surveyed 2016-2020 but absent from 2023-2024 fieldwork, so it is dropped
 * rather than shipped with a stale 2020 vintage. Spain (724) is out of scope.
 *
 * License: no formal open license; free download with attribution in the
 * provider's format ("Estudio Latinobarómetro <YEAR>. Corporación
 * Latinobarómetro ... Madrid: JD Systems Institute."). Futuros publishes only
 * country-year aggregates with a deep link to the wave page; the source meta
 * is marked cite-only.
 *
 * Waves before 2016 exist (1995-2015, Stata/SPSS) but are not wired: the
 * series window here is 2016-2024 (6 waves). Adding one is a row in LB_WAVES
 * plus its two crosswalk codes and a guard label check.
 */
import { inflateRawSync } from "node:zlib";
import {
  ISO3_COUNTRIES, M49_TO_ISO3,
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  BROWSER_UA, sleep, toSeries,
} from "../../lib";

const MIN_COUNTRIES = 8;
const LB_BASE = "https://www.latinobarometro.org";

// ─── Wave table ─────────────────────────────────────────────────────────────

export type LbConcept = "support" | "satisfaction";

export interface LbWave {
  year: number;
  /** Path under LB_BASE of the open bulk zip. */
  zipPath: string;
  format: "csv" | "dta";
  /** Pick the Spanish member inside the zip. */
  member: RegExp;
  /** Crosswalk question code per concept (as named in this wave's file). */
  vars: Record<LbConcept, string>;
}

export const LB_WAVES: LbWave[] = [
  { year: 2016, zipPath: "/documents/LAT-2016/latinobarometro2016-dta.zip", format: "dta",
    member: /Esp.*\.dta$/i, vars: { support: "P8STGBS", satisfaction: "P9STGBSA" } },
  { year: 2017, zipPath: "/documents/LAT-2017/latinobarometro2017-dta.zip", format: "dta",
    member: /Esp.*\.dta$/i, vars: { support: "P8STGBS", satisfaction: "P9STGBSC_A" } },
  { year: 2018, zipPath: "/documents/LAT-2018/latinobarometro-2018-esp-dta-v20190303.zip", format: "dta",
    member: /Esp.*\.dta$/i, vars: { support: "P12STGBS", satisfaction: "P13STGBS.A" } },
  { year: 2020, zipPath: "/documents/LAT-2020/latinobarometro-2020-esp-stata-v1-0.zip", format: "dta",
    member: /Esp.*\.dta$/i, vars: { support: "p10stgbs", satisfaction: "p11stgbs_a" } },
  { year: 2023, zipPath: "/documents/LAT-2023/latinobarometro-2023-stata-v1-0.zip", format: "dta",
    member: /Esp.*\.dta$/i, vars: { support: "P10STGBS", satisfaction: "P11STGBS_A" } },
  { year: 2024, zipPath: "/documents/LAT-2024/latinobarometro-2024-csv-v20250817.zip", format: "csv",
    member: /esp.*\.csv$/i, vars: { support: "P11STGBS", satisfaction: "P12STGBS.A" } },
];

/** Answer codes that count as "yes", and the valid substantive domain. */
export const LB_RULES: Record<LbConcept, { yes: number[]; domain: number[]; label1: RegExp }> = {
  // 1 democracia preferible · 2 autoritario a veces preferible · 3 da lo mismo
  support: { yes: [1], domain: [1, 2, 3], label1: /democracia es preferible/i },
  // 1 muy satisfecho · 2 más bien satisfecho · 3 no muy · 4 nada satisfecho
  satisfaction: { yes: [1, 2], domain: [1, 2, 3, 4], label1: /muy satisfecho/i },
};
/** Kept in the base as "no sabe" / "no responde". */
export const LB_DK_CODES = [-1, -2];

export const LB_SPECS: Record<LbConcept, Omit<IndicatorSpec, "source_url">> = {
  support: {
    id: "lb_apoyo_democracia",
    label_es: "Apoyo a la democracia (% que la prefiere a cualquier otra forma de gobierno)",
    label_en: "Support for democracy (% preferring it to any other form of government)",
    unit: "% de encuestados",
    good_direction: "up",
    pillars: ["gobernanza-democratica"],
    source_key: "LATINOBAROMETRO",
    source_name: "Corporación Latinobarómetro · Encuesta Latinobarómetro",
    citation_prefix: "latinobarometro-apoyo",
  },
  satisfaction: {
    id: "lb_satisfaccion_democracia",
    label_es: "Satisfacción con el funcionamiento de la democracia (% muy o más bien satisfecho)",
    label_en: "Satisfaction with how democracy works (% very or fairly satisfied)",
    unit: "% de encuestados",
    good_direction: "up",
    pillars: ["gobernanza-democratica"],
    source_key: "LATINOBAROMETRO",
    source_name: "Corporación Latinobarómetro · Encuesta Latinobarómetro",
    citation_prefix: "latinobarometro-satisf",
  },
};

/** Deep link: the latest wave's page, which lists that wave's bulk files. */
export function lbWaveUrl(year: number): string {
  return `${LB_BASE}/latinobarometro-${year}`;
}
export function lbZipUrl(w: LbWave): string {
  return `${LB_BASE}${w.zipPath}`;
}

// ─── Stata .dta (release 113-115) reader ────────────────────────────────────

export interface DtaFile {
  release: number;
  nobs: number;
  varnames: string[];
  /** Numeric columns requested by the caller (missing → NaN). */
  columns: Record<string, Float64Array>;
  /** varname → value-label name, and label tables by name. */
  labelNameOf: Record<string, string>;
  valueLabels: Record<string, Map<number, string>>;
}

function cstr(buf: Buffer, start: number, len: number): string {
  let end = start;
  while (end < start + len && buf[end] !== 0) end++;
  return buf.toString("latin1", start, end);
}

/**
 * Read the named numeric variables (case-insensitive) from an old-format
 * Stata file. Throws on any other release or on a truncated file: the caller
 * treats that as a contract change for that wave.
 */
export function readDta(buf: Buffer, want: string[]): DtaFile {
  const release = buf[0];
  if (release !== 113 && release !== 114 && release !== 115) {
    throw new Error(`[latinobarometro] unsupported Stata release ${release} · contract changed`);
  }
  const le = buf[1] === 2;
  if (buf[1] !== 1 && buf[1] !== 2) throw new Error("[latinobarometro] bad Stata byteorder");
  const u16 = (o: number) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  const u32 = (o: number) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  const i32 = (o: number) => (le ? buf.readInt32LE(o) : buf.readInt32BE(o));
  const nvar = u16(4);
  const nobs = u32(6);
  let p = 109;
  const types = Array.from(buf.subarray(p, p + nvar)); p += nvar;
  const varnames: string[] = [];
  for (let i = 0; i < nvar; i++) varnames.push(cstr(buf, p + i * 33, 33));
  p += nvar * 33;
  p += 2 * (nvar + 1); // srtlist
  p += nvar * (release === 113 ? 12 : 49); // fmtlist
  const lblnames: string[] = [];
  for (let i = 0; i < nvar; i++) lblnames.push(cstr(buf, p + i * 33, 33));
  p += nvar * 33;
  p += nvar * 81; // variable labels
  // expansion fields
  for (;;) {
    if (p + 5 > buf.length) throw new Error("[latinobarometro] truncated Stata header");
    const t = buf[p]; const len = u32(p + 1); p += 5;
    if (t === 0 && len === 0) break;
    p += len;
  }
  const width = (t: number): number => {
    if (t >= 1 && t <= 244) return t;
    switch (t) {
      case 251: return 1; case 252: return 2; case 253: return 4;
      case 254: return 4; case 255: return 8;
      default: throw new Error(`[latinobarometro] unknown Stata type ${t}`);
    }
  };
  const offsets: number[] = [];
  let rowWidth = 0;
  for (const t of types) { offsets.push(rowWidth); rowWidth += width(t); }
  const dataStart = p;
  const dataEnd = dataStart + rowWidth * nobs;
  if (dataEnd > buf.length) throw new Error("[latinobarometro] truncated Stata data");

  const idxByLower = new Map(varnames.map((v, i) => [v.toLowerCase(), i]));
  const columns: Record<string, Float64Array> = {};
  const labelNameOf: Record<string, string> = {};
  for (const name of want) {
    const vi = idxByLower.get(name.toLowerCase());
    if (vi === undefined) continue;
    const t = types[vi];
    if (t <= 244) throw new Error(`[latinobarometro] ${name} is a string column`);
    const col = new Float64Array(nobs);
    for (let r = 0; r < nobs; r++) {
      const o = dataStart + r * rowWidth + offsets[vi];
      let v: number;
      switch (t) {
        case 251: v = buf.readInt8(o); if (v > 100) v = NaN; break;
        case 252: v = le ? buf.readInt16LE(o) : buf.readInt16BE(o); if (v > 32740) v = NaN; break;
        case 253: v = i32(o); if (v > 2147483620) v = NaN; break;
        case 254: v = le ? buf.readFloatLE(o) : buf.readFloatBE(o); if (!(Math.abs(v) < 1.7e38)) v = NaN; break;
        default: v = le ? buf.readDoubleLE(o) : buf.readDoubleBE(o); if (!(Math.abs(v) < 8.98e307)) v = NaN;
      }
      col[r] = v;
    }
    columns[name] = col;
    labelNameOf[name] = lblnames[vi];
  }

  // value labels (release 113+ layout)
  const valueLabels: Record<string, Map<number, string>> = {};
  let q = dataEnd;
  while (q + 40 <= buf.length) {
    const len = u32(q);
    const labname = cstr(buf, q + 4, 33);
    const tbl = q + 40;
    if (tbl + len > buf.length || len < 8) break;
    const n = u32(tbl);
    const txtlen = u32(tbl + 4);
    const m = new Map<number, string>();
    for (let k = 0; k < n; k++) {
      const off = u32(tbl + 8 + 4 * k);
      const val = i32(tbl + 8 + 4 * n + 4 * k);
      const txt = tbl + 8 + 8 * n;
      if (off < txtlen) m.set(val, cstr(buf, txt + off, txtlen - off));
    }
    valueLabels[labname] = m;
    q = tbl + len;
  }
  return { release, nobs, varnames, columns, labelNameOf, valueLabels };
}

// ─── 2024 CSV reader ────────────────────────────────────────────────────────

/**
 * Pull numeric columns out of the semicolon CSV (UTF-8 BOM, quoted header,
 * unquoted float cells). Only the requested columns are materialised.
 */
export function readLbCsv(text: string, want: string[]): { nobs: number; columns: Record<string, Float64Array> } {
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = body.split(/\r?\n/).filter((l) => l.length > 0);
  if (lines.length < 2) throw new Error("[latinobarometro] 2024 CSV is empty");
  const header = lines[0].split(";").map((h) => h.replace(/^"|"$/g, "").trim().toLowerCase());
  if (!header.includes("idenpa")) throw new Error("[latinobarometro] 2024 CSV header lacks IDENPA · contract changed");
  const idx: Record<string, number> = {};
  for (const w of want) {
    const i = header.indexOf(w.toLowerCase());
    if (i >= 0) idx[w] = i;
  }
  const nobs = lines.length - 1;
  const columns: Record<string, Float64Array> = {};
  for (const w of Object.keys(idx)) columns[w] = new Float64Array(nobs);
  for (let r = 0; r < nobs; r++) {
    const cells = lines[r + 1].split(";");
    if (cells.length !== header.length) {
      throw new Error(`[latinobarometro] 2024 CSV row ${r + 2} has ${cells.length} cells, header ${header.length}`);
    }
    for (const [w, i] of Object.entries(idx)) {
      const s = cells[i].trim();
      columns[w][r] = s === "" ? NaN : Number(s);
    }
  }
  return { nobs, columns };
}

// ─── Aggregation ────────────────────────────────────────────────────────────

/**
 * Weighted share (0-100, one decimal) of respondents answering a "yes" code,
 * per country. Base = substantive domain + DK/NA codes; anything else (not
 * asked, filters) is out of the base. Throws when a code outside
 * domain ∪ DK ∪ (negative filter codes) appears: the question moved.
 * Drops non-Futuros geos (e.g. Spain 724) and countries with < 300 base
 * respondents (never a real national sample).
 */
export function weightedShares(
  country: Float64Array,
  weight: Float64Array,
  answer: Float64Array,
  rule: { yes: number[]; domain: number[] },
  label = "",
): Map<string, number> {
  const num = new Map<string, number>();
  const den = new Map<string, number>();
  const n = new Map<string, number>();
  for (let i = 0; i < answer.length; i++) {
    const a = answer[i];
    if (!Number.isFinite(a)) continue;
    const inDomain = rule.domain.includes(a);
    if (!inDomain && !LB_DK_CODES.includes(a)) {
      if (a < 0) continue; // not asked / filter
      throw new Error(`[latinobarometro] ${label}: answer code ${a} outside domain · contract changed`);
    }
    const iso3 = M49_TO_ISO3[String(Math.trunc(country[i]))];
    if (!iso3) continue;
    const w = weight[i];
    if (!Number.isFinite(w) || w <= 0) continue;
    den.set(iso3, (den.get(iso3) ?? 0) + w);
    n.set(iso3, (n.get(iso3) ?? 0) + 1);
    if (rule.yes.includes(a)) num.set(iso3, (num.get(iso3) ?? 0) + w);
  }
  const out = new Map<string, number>();
  for (const [iso3, d] of den) {
    if ((n.get(iso3) ?? 0) < 300 || d <= 0) continue;
    out.set(iso3, Math.round((1000 * (num.get(iso3) ?? 0)) / d) / 10);
  }
  return out;
}

export type WaveShares = Record<LbConcept, Map<string, number>>;

/** Turn one wave's columns into per-concept shares, with the label guard. */
export function sharesFromColumns(
  wave: LbWave,
  columns: Record<string, Float64Array>,
  labels?: { labelNameOf: Record<string, string>; valueLabels: Record<string, Map<number, string>> },
): WaveShares {
  const pick = (name: string) => {
    const k = Object.keys(columns).find((c) => c.toLowerCase() === name.toLowerCase());
    if (!k) throw new Error(`[latinobarometro] ${wave.year}: column ${name} missing · contract changed`);
    return columns[k];
  };
  const country = pick("idenpa");
  const weight = pick("wt");
  const out = {} as WaveShares;
  for (const concept of Object.keys(LB_RULES) as LbConcept[]) {
    const v = wave.vars[concept];
    if (labels) {
      const lname = labels.labelNameOf[v] ?? labels.labelNameOf[Object.keys(labels.labelNameOf).find((k) => k.toLowerCase() === v.toLowerCase()) ?? ""];
      const txt = lname ? labels.valueLabels[lname]?.get(1) : undefined;
      if (!txt || !LB_RULES[concept].label1.test(txt)) {
        throw new Error(
          `[latinobarometro] ${wave.year}: ${v} code 1 is "${txt ?? "(no label)"}", expected ${LB_RULES[concept].label1} · question moved`,
        );
      }
    }
    out[concept] = weightedShares(country, weight, pick(v), LB_RULES[concept], `${wave.year} ${v}`);
  }
  return out;
}

/**
 * Collapse per-wave shares into per-concept series, enforcing minPoints.
 * With `requireYear`, a country whose newest point is older than that wave
 * is dropped (NIC: no fieldwork since 2020), never carried forward.
 */
export function lbByCountry(
  perWave: Array<[number, WaveShares]>,
  concept: LbConcept,
  minPoints = 2,
  requireYear?: number,
): Map<string, SeriesPoint[]> {
  const acc = new Map<string, Array<{ year: number; value: number | null }>>();
  for (const [year, shares] of perWave) {
    for (const [iso3, v] of shares[concept]) {
      if (!(ISO3_COUNTRIES as readonly string[]).includes(iso3)) continue;
      acc.set(iso3, [...(acc.get(iso3) ?? []), { year, value: v }]);
    }
  }
  const out = new Map<string, SeriesPoint[]>();
  for (const [iso3, pts] of acc) {
    const s = toSeries(pts);
    if (s.length < minPoints) continue;
    if (requireYear !== undefined && s[s.length - 1].year !== requireYear) continue;
    out.set(iso3, s);
  }
  return out;
}

// ─── Fetch + adapter ────────────────────────────────────────────────────────

/** Unzip one member by name predicate (central directory walk). */
export function unzipMember(buf: Buffer, pick: RegExp): Buffer | null {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  const cdCount = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let k = 0; k < cdCount; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) return null;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    if (pick.test(name)) {
      if (buf.readUInt32LE(localOff) !== 0x04034b50) return null;
      const start = localOff + 30 + buf.readUInt16LE(localOff + 26) + buf.readUInt16LE(localOff + 28);
      const comp = buf.subarray(start, start + compSize);
      return method === 0 ? Buffer.from(comp) : method === 8 ? inflateRawSync(comp) : null;
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

/** Browser UA, as in the 2026-09-30 mirror probe; 3 tries, 180 s each. */
async function fetchZip(url: string, timeoutMs = 180_000): Promise<Buffer | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": BROWSER_UA }, signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok) return Buffer.from(await res.arrayBuffer());
      console.warn(`  [latinobarometro] HTTP ${res.status} ${url}`);
    } catch (e) {
      console.warn(`  [latinobarometro] fetch failed ${url}: ${(e as Error).message}`);
    }
    await sleep(1000 * (attempt + 1));
  }
  return null;
}

/** Parse one wave's zip into shares. Throws on a contract change. */
export function sharesFromZip(wave: LbWave, zip: Buffer): WaveShares {
  const member = unzipMember(zip, wave.member);
  if (!member) throw new Error(`[latinobarometro] ${wave.year}: no member ${wave.member} in zip · contract changed`);
  const want = ["idenpa", "wt", wave.vars.support, wave.vars.satisfaction];
  if (wave.format === "csv") {
    const { columns } = readLbCsv(member.toString("utf8"), want);
    return sharesFromColumns(wave, columns);
  }
  const dta = readDta(member, want);
  return sharesFromColumns(wave, dta.columns, dta);
}

export const adapterLatinobarometro: Adapter = {
  name: "Latinobarometro democracy opinion (open bulk microdata)",
  run: async () => {
    const perWave: Array<[number, WaveShares]> = [];
    for (const wave of LB_WAVES) {
      const zip = await fetchZip(lbZipUrl(wave));
      if (!zip) {
        console.warn(`  [latinobarometro] ${wave.year}: download failed · wave skipped`);
        continue;
      }
      try {
        perWave.push([wave.year, sharesFromZip(wave, zip)]);
      } catch (e) {
        // A moved question or format is a contract change: ship nothing.
        console.error(`  ${(e as Error).message}`);
        return [];
      }
    }
    const latestYear = Math.max(...LB_WAVES.map((w) => w.year));
    if (!perWave.some(([y]) => y === latestYear)) {
      console.warn(`  [latinobarometro] latest wave ${latestYear} missing · skipped (no stale ship)`);
      return [];
    }
    const out: IndicatorData[] = [];
    for (const concept of Object.keys(LB_SPECS) as LbConcept[]) {
      const byCountry = lbByCountry(perWave, concept, 2, latestYear);
      if (byCountry.size < MIN_COUNTRIES) {
        console.warn(`  [latinobarometro] ${concept}: only ${byCountry.size} countries · skipped`);
        continue;
      }
      out.push({
        spec: { ...LB_SPECS[concept], source_url: () => lbWaveUrl(latestYear) },
        byCountry,
      });
    }
    return out;
  },
};
