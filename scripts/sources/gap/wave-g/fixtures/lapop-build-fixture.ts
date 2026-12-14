/**
 * lapop-build-fixture.ts · writes a SYNTHETIC LAPOP-shaped RDS for tests.
 *
 * No LAPOP microdata is committed (the usage agreement forbids redistributing
 * it). This emits a tiny data.frame with the same column names, haven
 * `labels` attributes and XDR v3 encoding as `gm26_shiny_data_en.rds`, filled
 * with made-up respondents whose weighted shares are easy to verify by hand.
 *
 *   bun run scripts/sources/gap/wave-g/fixtures/lapop-build-fixture.ts
 *
 * regenerates `lapop-synthetic.rds` next to this file.
 */
import { gzipSync } from "node:zlib";

export interface FixtureRow {
  pais_lab: string | null;
  wave: number;
  year: number;
  weight1500: number;
  [item: string]: number | string | null;
}

export type Codebook = Record<string, Record<number, string>>;

export const WAVE_LABELS: Record<number, string> = {
  1: "2004", 2: "2006", 3: "2008", 4: "2010", 5: "2012", 6: "2014",
  7: "2016/17", 8: "2018/19", 9: "2021", 10: "2023", 11: "2026",
};

export const ITEM_CODEBOOK: Codebook = {
  ing4: { 1: "Strongly disagree", 7: "Strongly agree" },
  pn4: { 1: "Very dissatisfied", 2: "Dissatisfied", 3: "Satisfied", 4: "Very satisfied" },
  b47a: { 1: "Not at all", 7: "A lot" },
  b18: { 1: "Not at all", 7: "A lot" },
  vic1ext: { 1: "No", 2: "Yes" },
  aoj11: { 1: "Very unsafe", 2: "Somewhat unsafe", 3: "Somewhat safe", 4: "Very safe" },
  exc6: { 0: "No", 1: "Yes" },
  it1: { 1: "Untrustworthy", 2: "Not very trustworthy", 3: "Somewhat trustworthy", 4: "Very trustworthy" },
  fs2: { 0: "No", 1: "Yes" },
};

class W {
  parts: Uint8Array[] = [];
  int(v: number) {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setInt32(0, v, false);
    this.parts.push(b);
  }
  dbl(v: number) {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setFloat64(0, v, false);
    this.parts.push(b);
  }
  raw(b: Uint8Array) {
    this.parts.push(b);
  }
  flags(type: number, o: { obj?: boolean; attr?: boolean; tag?: boolean; levels?: number } = {}) {
    this.int(type | (o.obj ? 1 << 8 : 0) | (o.attr ? 1 << 9 : 0) | (o.tag ? 1 << 10 : 0) | ((o.levels ?? 0) << 12));
  }
  charsxp(s: string | null) {
    if (s === null) {
      this.flags(9);
      this.int(-1);
      return;
    }
    const b = new TextEncoder().encode(s);
    this.flags(9, { levels: 8 }); // UTF8
    this.int(b.length);
    this.raw(b);
  }
  sym(name: string) {
    this.flags(1);
    this.charsxp(name);
  }
  strsxp(v: (string | null)[], attrs?: () => void) {
    this.flags(16, { attr: !!attrs });
    this.int(v.length);
    for (const s of v) this.charsxp(s);
    attrs?.();
  }
  realsxp(v: number[], attrs?: () => void, obj = false) {
    this.flags(14, { attr: !!attrs, obj });
    this.int(v.length);
    for (const x of v) this.dbl(x);
    attrs?.();
  }
  /** Attribute pairlist from (tag, writer) pairs. */
  attrs(pairs: [string, () => void][]) {
    for (const [tag, write] of pairs) {
      this.flags(2, { tag: true });
      this.sym(tag);
      write();
    }
    this.int(254);
  }
  bytes(): Uint8Array {
    const n = this.parts.reduce((a, b) => a + b.length, 0);
    const out = new Uint8Array(n);
    let o = 0;
    for (const p of this.parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  }
}

function labelled(w: W, v: number[], codebook: Record<number, string>) {
  const codes = Object.keys(codebook).map(Number);
  w.realsxp(
    v,
    () =>
      w.attrs([
        ["labels", () => w.realsxp(codes, () => w.attrs([["names", () => w.strsxp(codes.map((c) => codebook[c]))]]))],
        ["class", () => w.strsxp(["haven_labelled", "vctrs_vctr", "double"])],
      ]),
    true,
  );
}

/** Serialize rows to a gzipped XDR v3 RDS data.frame. */
export function buildLapopRds(
  rows: FixtureRow[],
  opts: { codebook?: Codebook; waveLabels?: Record<number, string>; drop?: string[] } = {},
): Uint8Array {
  const codebook = opts.codebook ?? ITEM_CODEBOOK;
  const waveLabels = opts.waveLabels ?? WAVE_LABELS;
  const drop = new Set(opts.drop ?? []);
  const items = Object.keys(codebook).filter((k) => !drop.has(k));
  const num = (k: string) => rows.map((r) => (typeof r[k] === "number" ? (r[k] as number) : NaN));

  type Col = [string, (w: W) => void];
  const all: Col[] = [
    ...items.map((k): Col => [k, (w) => labelled(w, num(k), codebook[k])]),
    ["wave", (w) => labelled(w, num("wave"), waveLabels)],
    ["year", (w) => w.realsxp(num("year"))],
    ["weight1500", (w) => w.realsxp(num("weight1500"))],
    ["pais_lab", (w) => w.strsxp(rows.map((r) => r.pais_lab))],
  ];
  const cols = all.filter(([k]) => !drop.has(k));

  const w = new W();
  w.raw(new TextEncoder().encode("X\n"));
  w.int(3);
  w.int(0x040401);
  w.int(0x030500);
  w.int(5);
  w.raw(new TextEncoder().encode("UTF-8"));
  w.flags(19, { obj: true, attr: true });
  w.int(cols.length);
  for (const [, write] of cols) write(w);
  w.attrs([
    ["names", () => w.strsxp(cols.map(([k]) => k))],
    ["class", () => w.strsxp(["tbl_df", "tbl", "data.frame"])],
    [
      "row.names",
      () => {
        w.flags(13);
        w.int(2);
        w.int(-2147483648);
        w.int(-rows.length);
      },
    ],
  ]);
  return new Uint8Array(gzipSync(w.bytes()));
}

/**
 * Canonical synthetic panel: 8 LAC countries x 2 waves (2021, 2023) with 4
 * respondents each, plus a US row (out of LAC), a VEN wave under the size
 * floor, a zero-weight row, an unknown ISO2 and NA answers.
 */
export function syntheticRows(): FixtureRow[] {
  const rows: FixtureRow[] = [];
  const countries = ["MX", "GT", "CO", "PE", "CL", "UY", "BR", "AR"];
  countries.forEach((c, ci) => {
    for (const [wave, year] of [[9, 2021], [10, 2023]] as const) {
      // Weighted ing4 share: respondents 1+2 agree (5,7), 3+4 disagree (1,2);
      // weights 2,1,1,1 -> 3/5 = 60% in every country-wave.
      const base = { pais_lab: c, wave, year };
      rows.push({ ...base, weight1500: 2, ing4: 5, pn4: 3, b47a: 7, b18: 6, vic1ext: 2, aoj11: 1, exc6: 1, it1: 4, fs2: 1 });
      rows.push({ ...base, weight1500: 1, ing4: 7, pn4: 1, b47a: 1, b18: 1, vic1ext: 1, aoj11: 3, exc6: 0, it1: 1, fs2: 0 });
      rows.push({ ...base, weight1500: 1, ing4: 1, pn4: 2, b47a: 2, b18: 2, vic1ext: 1, aoj11: 4, exc6: 0, it1: 2, fs2: 0 });
      // Last respondent: fieldwork spilled into the next year for one country.
      rows.push({
        ...base,
        year: ci === 0 && wave === 10 ? 2024 : year,
        weight1500: 1,
        ing4: 2, pn4: 4, b47a: null, b18: 7, vic1ext: 1, aoj11: 2, exc6: 0, it1: 3, fs2: 0,
      });
    }
  });
  // Out-of-scope rows that must never reach a series.
  rows.push({ pais_lab: "US", wave: 10, year: 2023, weight1500: 1, ing4: 7 });
  rows.push({ pais_lab: "ZZ", wave: 10, year: 2023, weight1500: 1, ing4: 7 });
  rows.push({ pais_lab: null, wave: 10, year: 2023, weight1500: 1, ing4: 7 });
  rows.push({ pais_lab: "VE", wave: 10, year: 2023, weight1500: 1, ing4: 7 }); // under size floor
  rows.push({ pais_lab: "MX", wave: 9, year: 2021, weight1500: 0, ing4: 7 }); // zero weight
  rows.push({ pais_lab: "MX", wave: 9, year: 2021, weight1500: 5, ing4: null }); // NA answer
  return rows;
}

if ((import.meta as { main?: boolean }).main) {
  const { writeFileSync } = await import("node:fs");
  const out = new URL("./lapop-synthetic.rds", import.meta.url);
  writeFileSync(out, buildLapopRds(syntheticRows()));
  console.log(`wrote ${out.pathname}`);
}
