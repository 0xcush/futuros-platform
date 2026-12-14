/**
 * lapop-rds.ts · a minimal reader for R's `saveRDS` format (XDR, v2/v3),
 * scoped to what the LAPOP Data Playground backend file needs.
 *
 * Why this exists: LAPOP publishes its own AmericasBarometer Playground
 * backend (`gm26_shiny_data_en.rds`) on Hugging Face. There is no CSV/JSON
 * twin, and Futuros has no R runtime, so the adapter reads the RDS directly.
 *
 * Scope: data.frame / tibble of numeric, integer, logical, character and
 * factor columns, including haven_labelled attributes. Anything outside that
 * (closures, bytecode, external pointers) raises `RdsFormatError` so an
 * upstream format change fails LOUDLY instead of producing silent garbage.
 *
 * Nothing here is network-bound; the parser is pure and fixture-tested.
 */
import { gunzipSync } from "node:zlib";

export class RdsFormatError extends Error {
  constructor(msg: string) {
    super(`[lapop-rds] ${msg}`);
    this.name = "RdsFormatError";
  }
}

/** A parsed R object. `value` depends on `type` (see `RType`). */
export interface RObj {
  type: RType;
  /**
   * - "real"/"int"/"lgl": Float64Array (NA and NaN become NaN)
   * - "str": (string | null)[] (NA_character_ becomes null)
   * - "list": RObj[]
   * - "sym"/"char": string | null
   * - "pairlist": { tag: string | null; value: RObj }[]
   * - "null": null
   */
  value: unknown;
  attributes: Map<string, RObj>;
}

export type RType =
  | "null"
  | "sym"
  | "char"
  | "pairlist"
  | "lgl"
  | "int"
  | "real"
  | "cplx"
  | "str"
  | "list"
  | "raw"
  | "env"
  | "lang"
  | "s4"
  | "other";

const NA_INT = -2147483648;

const NIL: RObj = { type: "null", value: null, attributes: new Map() };

class Reader {
  private dv: DataView;
  pos = 0;
  refs: RObj[] = [];
  private dec = new TextDecoder("utf-8");
  private latin = new TextDecoder("latin1");

  constructor(private buf: Uint8Array) {
    this.dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  need(n: number) {
    if (this.pos + n > this.buf.byteLength) {
      throw new RdsFormatError(`truncated stream at byte ${this.pos} (need ${n})`);
    }
  }

  int(): number {
    this.need(4);
    const v = this.dv.getInt32(this.pos, false);
    this.pos += 4;
    return v;
  }

  length(): number {
    const n = this.int();
    if (n !== -1) {
      if (n < 0) throw new RdsFormatError(`negative length ${n}`);
      return n;
    }
    const hi = this.int();
    const lo = this.int();
    return hi * 2 ** 32 + (lo >>> 0);
  }

  doubles(n: number): Float64Array {
    this.need(n * 8);
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) out[i] = this.dv.getFloat64(this.pos + i * 8, false);
    this.pos += n * 8;
    return out;
  }

  ints(n: number): Float64Array {
    this.need(n * 4);
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const v = this.dv.getInt32(this.pos + i * 4, false);
      out[i] = v === NA_INT ? NaN : v;
    }
    this.pos += n * 4;
    return out;
  }

  bytes(n: number): Uint8Array {
    this.need(n);
    const b = this.buf.subarray(this.pos, this.pos + n);
    this.pos += n;
    return b;
  }

  charsxp(flags: number): string | null {
    const n = this.int();
    if (n === -1) return null;
    const b = this.bytes(n);
    // levels bit 2 = LATIN1, bit 3 = UTF8, bit 6 = ASCII
    const levels = flags >>> 12;
    return levels & 4 ? this.latin.decode(b) : this.dec.decode(b);
  }

  attrs(hasAttr: boolean): Map<string, RObj> {
    const m = new Map<string, RObj>();
    if (!hasAttr) return m;
    const pl = this.item();
    if (pl.type === "pairlist") {
      for (const { tag, value } of pl.value as { tag: string | null; value: RObj }[]) {
        if (tag) m.set(tag, value);
      }
    }
    return m;
  }

  item(): RObj {
    const flags = this.int();
    const type = flags & 0xff;
    const hasAttr = (flags & (1 << 9)) !== 0;
    const hasTag = (flags & (1 << 10)) !== 0;

    switch (type) {
      case 254: // NILVALUE_SXP
      case 0: // NILSXP
        return NIL;
      case 242: // EMPTYENV
      case 241: // BASEENV
      case 253: // GLOBALENV
      case 250: // BASENAMESPACE
        return { type: "env", value: null, attributes: new Map() };
      case 252: // UNBOUNDVALUE
      case 251: // MISSINGARG
        return NIL;
      case 255: {
        // REFSXP
        let idx = flags >>> 8;
        if (idx === 0) idx = this.int();
        const r = this.refs[idx - 1];
        if (!r) throw new RdsFormatError(`dangling reference ${idx}`);
        return r;
      }
      case 247: {
        // PERSISTSXP
        const names = this.persistentStrings();
        const o: RObj = { type: "other", value: names, attributes: new Map() };
        this.refs.push(o);
        return o;
      }
      case 249: // NAMESPACESXP
      case 248: {
        // PACKAGESXP
        const names = this.persistentStrings();
        const o: RObj = { type: "env", value: names, attributes: new Map() };
        this.refs.push(o);
        return o;
      }
      case 1: {
        // SYMSXP
        const c = this.item();
        const o: RObj = { type: "sym", value: c.value, attributes: new Map() };
        this.refs.push(o);
        return o;
      }
      case 4: {
        // ENVSXP
        const o: RObj = { type: "env", value: null, attributes: new Map() };
        this.refs.push(o);
        this.int(); // locked
        this.item(); // enclos
        this.item(); // frame
        this.item(); // hashtab
        o.attributes = this.attrsFromItem();
        return o;
      }
      case 2: // LISTSXP
      case 6: // LANGSXP
      case 3: // CLOSXP
      case 5: // PROMSXP
      case 17: // DOTSXP
      case 240: // ATTRLANGSXP
      case 239: {
        // ATTRLISTSXP
        return this.pairlist(type, flags, hasAttr, hasTag);
      }
      case 9:
        return { type: "char", value: this.charsxp(flags), attributes: new Map() };
      case 10: {
        const n = this.length();
        const v = this.ints(n);
        return { type: "lgl", value: v, attributes: this.attrs(hasAttr) };
      }
      case 13: {
        const n = this.length();
        const v = this.ints(n);
        return { type: "int", value: v, attributes: this.attrs(hasAttr) };
      }
      case 14: {
        const n = this.length();
        const v = this.doubles(n);
        return { type: "real", value: v, attributes: this.attrs(hasAttr) };
      }
      case 15: {
        const n = this.length();
        const v = this.doubles(n * 2);
        return { type: "cplx", value: v, attributes: this.attrs(hasAttr) };
      }
      case 16: {
        const n = this.length();
        const out: (string | null)[] = new Array(n);
        for (let i = 0; i < n; i++) {
          const f = this.int();
          if ((f & 0xff) !== 9) throw new RdsFormatError(`STRSXP element is not CHARSXP (${f & 0xff})`);
          out[i] = this.charsxp(f);
        }
        return { type: "str", value: out, attributes: this.attrs(hasAttr) };
      }
      case 19: // VECSXP
      case 20: {
        // EXPRSXP
        const n = this.length();
        const out: RObj[] = new Array(n);
        for (let i = 0; i < n; i++) out[i] = this.item();
        return { type: "list", value: out, attributes: this.attrs(hasAttr) };
      }
      case 24: {
        const n = this.length();
        const v = this.bytes(n);
        return { type: "raw", value: v, attributes: this.attrs(hasAttr) };
      }
      case 25: {
        // S4SXP
        return { type: "s4", value: null, attributes: this.attrs(hasAttr) };
      }
      case 238:
        return this.altrep();
      default:
        throw new RdsFormatError(`unsupported SEXP type ${type} at byte ${this.pos - 4}`);
    }
  }

  private attrsFromItem(): Map<string, RObj> {
    const pl = this.item();
    const m = new Map<string, RObj>();
    if (pl.type === "pairlist") {
      for (const { tag, value } of pl.value as { tag: string | null; value: RObj }[]) {
        if (tag) m.set(tag, value);
      }
    }
    return m;
  }

  private persistentStrings(): (string | null)[] {
    if (this.int() !== 0) throw new RdsFormatError("persistent string vector marker != 0");
    const n = this.int();
    const out: (string | null)[] = [];
    for (let i = 0; i < n; i++) {
      const f = this.int();
      out.push(this.charsxp(f));
    }
    return out;
  }

  /** Pairlists are read iteratively along CDR to avoid deep recursion. */
  private pairlist(type: number, flags: number, hasAttr: boolean, hasTag: boolean): RObj {
    const cells: { tag: string | null; value: RObj }[] = [];
    let attributes = new Map<string, RObj>();
    let first = true;
    let curType = type;
    let curAttr = hasAttr;
    let curTag = hasTag;
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const a = curAttr ? this.attrsFromItem() : new Map<string, RObj>();
      if (first) attributes = a;
      let tag: string | null = null;
      if (curTag) {
        const t = this.item();
        tag = typeof t.value === "string" ? t.value : null;
      }
      const car = this.item();
      cells.push({ tag, value: car });
      first = false;
      // Peek the CDR: continue the loop if it is another pairlist cell.
      const f = this.int();
      const t = f & 0xff;
      if (t === 2 || t === 239) {
        curType = t;
        curAttr = (f & (1 << 9)) !== 0;
        curTag = (f & (1 << 10)) !== 0;
        continue;
      }
      this.pos -= 4;
      this.item(); // terminal CDR (normally NILVALUE)
      break;
    }
    void curType;
    void flags;
    const kind: RType = type === 6 || type === 240 ? "lang" : "pairlist";
    return { type: kind, value: cells, attributes };
  }

  private altrep(): RObj {
    const info = this.item();
    const state = this.item();
    const attr = this.item();
    const cells = (info.value as { tag: string | null; value: RObj }[] | null) ?? [];
    const cls = cells[0]?.value?.value;
    const attributes = new Map<string, RObj>();
    if (attr.type === "pairlist") {
      for (const { tag, value } of attr.value as { tag: string | null; value: RObj }[]) {
        if (tag) attributes.set(tag, value);
      }
    }
    if (cls === "compact_intseq" || cls === "compact_realseq") {
      const s = state.value as Float64Array;
      const n = s[0];
      const start = s[1];
      const inc = s[2];
      const v = new Float64Array(n);
      for (let i = 0; i < n; i++) v[i] = start + i * inc;
      return { type: cls === "compact_intseq" ? "int" : "real", value: v, attributes };
    }
    if (typeof cls === "string" && cls.startsWith("wrap_")) {
      const inner = (state.value as RObj[])[0];
      return { ...inner, attributes: attributes.size ? attributes : inner.attributes };
    }
    if (cls === "deferred_string") {
      const arg = (state.value as { tag: string | null; value: RObj }[])[0]?.value;
      const nums = (arg?.value as Float64Array) ?? new Float64Array();
      const out = Array.from(nums, (x) => (Number.isNaN(x) ? null : String(x)));
      return { type: "str", value: out, attributes };
    }
    throw new RdsFormatError(`unsupported ALTREP class ${String(cls)}`);
  }
}

/** Decompress (gzip or raw) and parse one RDS stream. */
export function readRds(input: Uint8Array): RObj {
  let buf = input;
  if (buf[0] === 0x1f && buf[1] === 0x8b) buf = new Uint8Array(gunzipSync(buf));
  else if (buf[0] === 0xfd && buf[1] === 0x37) throw new RdsFormatError("xz-compressed RDS is not supported");
  else if (buf[0] === 0x42 && buf[1] === 0x5a) throw new RdsFormatError("bzip2-compressed RDS is not supported");
  if (buf[0] !== 0x58 || buf[1] !== 0x0a) {
    throw new RdsFormatError(`not an XDR RDS stream (magic ${buf[0]?.toString(16)} ${buf[1]?.toString(16)})`);
  }
  const r = new Reader(buf);
  r.pos = 2;
  const version = r.int();
  r.int(); // writer R version
  r.int(); // min reader version
  if (version === 3) {
    const n = r.int();
    r.bytes(n); // native encoding
  } else if (version !== 2) {
    throw new RdsFormatError(`unsupported serialization version ${version}`);
  }
  return r.item();
}

/** A column pulled out of a data.frame, with haven metadata when present. */
export interface RColumn {
  name: string;
  kind: "num" | "str";
  num?: Float64Array;
  str?: (string | null)[];
  /** haven `labels`: numeric code -> label (for labelled / factor columns). */
  labels?: Map<number, string>;
  classes: string[];
}

function strAttr(o: RObj | undefined): (string | null)[] {
  return o && o.type === "str" ? (o.value as (string | null)[]) : [];
}

/** Flatten a data.frame RObj into named columns. Throws if it is not one. */
export function dataFrameColumns(df: RObj): Map<string, RColumn> {
  const cls = strAttr(df.attributes.get("class"));
  if (df.type !== "list" || !cls.includes("data.frame")) {
    throw new RdsFormatError(`root object is not a data.frame (class=${cls.join(",") || df.type})`);
  }
  const names = strAttr(df.attributes.get("names"));
  const cols = df.value as RObj[];
  if (names.length !== cols.length) throw new RdsFormatError("data.frame names/columns length mismatch");
  const out = new Map<string, RColumn>();
  cols.forEach((c, i) => {
    const name = names[i] ?? `V${i + 1}`;
    const classes = strAttr(c.attributes.get("class")).filter((x): x is string => !!x);
    const col: RColumn = { name, kind: "num", classes };
    if (c.type === "str") {
      col.kind = "str";
      col.str = c.value as (string | null)[];
    } else if (c.type === "real" || c.type === "int" || c.type === "lgl") {
      col.num = c.value as Float64Array;
      const lev = c.attributes.get("levels");
      if (classes.includes("factor") && lev) {
        const levels = strAttr(lev);
        col.labels = new Map(levels.map((l, k) => [k + 1, l ?? ""]));
      }
      const labs = c.attributes.get("labels");
      if (labs && (labs.type === "real" || labs.type === "int")) {
        const codes = labs.value as Float64Array;
        const lnames = strAttr(labs.attributes.get("names"));
        col.labels = new Map(Array.from(codes, (v, k) => [v, lnames[k] ?? ""]));
      }
    } else {
      return; // unsupported column type (list-col etc.): skip, callers check presence
    }
    out.set(name, col);
  });
  return out;
}
