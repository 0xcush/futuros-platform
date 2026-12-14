/**
 * Minimal read-only HDF5 reader over HTTP range requests, scoped to the
 * Sentinel-5P TROPOMI Level-2 netCDF4 files on the keyless AWS mirror
 * (s3://meeo-s5p). Used by sentinel5p-tropomi.ts. Per-source helper, not a
 * general HDF5 library: it implements exactly the file-format features those
 * files use and throws `S5pHdf5Error` (a loud parser guard) on anything else.
 *
 * Supported (verified on S5P_OFFL_L2__CO_____..._46313_03_020901 and
 * S5P_OFFL_L2__NO2____..._46303_03_020901, 30 Sep 2026):
 *   - superblock v2/v3 (8-byte offsets and lengths)
 *   - object headers v1 and v2, continuation blocks (OCHK)
 *   - compact link messages and dense link storage (fractal heap, root
 *     direct block or one level of root indirect block)
 *   - dataspace v1/v2, fixed-point + IEEE float datatypes (little-endian)
 *   - data layout v3: contiguous and chunked (v1 B-tree chunk index, any depth)
 *   - filters: deflate (1), shuffle (2), fletcher32 (3), in any pipeline order
 * Not supported (throws): superblock v0/v1 symbol-table groups, layout v4
 * chunk indexes, big-endian types, huge/tiny heap objects, other filters.
 *
 * Why hand-rolled: the repo has no HDF5 dependency, and adding one is a
 * shared package.json edit. Range reads fetch ~5 MB (CO) / ~11 MB (NO2) of a
 * 220-600 MB orbit file, which is what makes the keyless path affordable.
 *
 * Spec: https://docs.hdfgroup.org/hdf5/v1_14/_f_m_t3.html
 */
import { inflateSync } from "node:zlib";

export class S5pHdf5Error extends Error {
  constructor(msg: string) {
    super(`[s5p-hdf5] PARSER GUARD: ${msg}`);
    this.name = "S5pHdf5Error";
  }
}

/** Byte-range source: a local buffer in tests, HTTP Range GETs live. */
export interface RangeSource {
  read(offset: number, length: number): Promise<Uint8Array>;
}

export function bufferSource(buf: Uint8Array): RangeSource {
  return {
    async read(offset, length) {
      if (offset < 0 || offset >= buf.length) {
        throw new S5pHdf5Error(`read at ${offset} outside ${buf.length}-byte buffer`);
      }
      return buf.subarray(offset, Math.min(buf.length, offset + length)); // short at EOF, like HTTP 206
    },
  };
}

/**
 * HTTP Range source with a page cache for metadata reads. Large reads (chunk
 * payloads) bypass the cache. Every non-206 answer throws: a server that
 * ignores Range would otherwise stream the whole 600 MB file.
 */
export function httpRangeSource(
  url: string,
  opts: { pageSize?: number; timeoutMs?: number; retries?: number; onBytes?: (n: number) => void } = {},
): RangeSource {
  const pageSize = opts.pageSize ?? 64 * 1024;
  const timeoutMs = opts.timeoutMs ?? 60_000;
  const retries = opts.retries ?? 2;
  const pages = new Map<number, Promise<Uint8Array>>();

  async function get(offset: number, length: number): Promise<Uint8Array> {
    let lastErr: unknown = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const res = await fetch(url, {
          headers: { Range: `bytes=${offset}-${offset + length - 1}` },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (res.status !== 206) {
          await res.body?.cancel();
          throw new S5pHdf5Error(`expected HTTP 206 for range read, got ${res.status} (${url})`);
        }
        const buf = new Uint8Array(await res.arrayBuffer());
        opts.onBytes?.(buf.length);
        return buf;
      } catch (e) {
        lastErr = e;
        if (e instanceof S5pHdf5Error) throw e;
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      }
    }
    throw new S5pHdf5Error(`range read failed after ${retries + 1} attempts: ${String(lastErr)}`);
  }

  function page(i: number): Promise<Uint8Array> {
    let p = pages.get(i);
    if (!p) {
      p = get(i * pageSize, pageSize);
      pages.set(i, p);
      p.catch(() => pages.delete(i));
    }
    return p;
  }

  return {
    async read(offset, length) {
      if (length > pageSize * 4) return get(offset, length);
      const first = Math.floor(offset / pageSize);
      const last = Math.floor((offset + length - 1) / pageSize);
      const parts = await Promise.all(
        Array.from({ length: last - first + 1 }, (_, k) => page(first + k)),
      );
      const out = new Uint8Array(length);
      let written = 0;
      for (let k = 0; k < parts.length; k++) {
        const pageStart = (first + k) * pageSize;
        const from = Math.max(offset, pageStart) - pageStart;
        const to = Math.min(offset + length, pageStart + parts[k].length) - pageStart;
        if (to <= from) break;
        out.set(parts[k].subarray(from, to), written);
        written += to - from;
      }
      if (written === 0) throw new S5pHdf5Error(`empty range read at ${offset}`);
      return written === length ? out : out.subarray(0, written); // short only at EOF
    },
  };
}

// ---------------------------------------------------------------- cursor

const UNDEF = -1;

class Cur {
  pos = 0;
  constructor(
    readonly b: Uint8Array,
    readonly base: number,
  ) {}
  get dv(): DataView {
    return new DataView(this.b.buffer, this.b.byteOffset, this.b.byteLength);
  }
  need(n: number): void {
    if (this.pos + n > this.b.length) {
      throw new S5pHdf5Error(`truncated structure at file offset ${this.base + this.pos} (+${n})`);
    }
  }
  u8(): number {
    this.need(1);
    return this.b[this.pos++];
  }
  u16(): number {
    this.need(2);
    const v = this.dv.getUint16(this.pos, true);
    this.pos += 2;
    return v;
  }
  u32(): number {
    this.need(4);
    const v = this.dv.getUint32(this.pos, true);
    this.pos += 4;
    return v;
  }
  /** Unsigned little-endian integer of `n` bytes (n <= 8); all-0xFF = UNDEF. */
  uN(n: number): number {
    this.need(n);
    let allFF = true;
    let v = 0;
    let mul = 1;
    for (let i = 0; i < n; i++) {
      const byte = this.b[this.pos + i];
      if (byte !== 0xff) allFF = false;
      v += byte * mul;
      mul *= 256;
    }
    this.pos += n;
    if (allFF && n >= 4) return UNDEF;
    if (!Number.isSafeInteger(v)) throw new S5pHdf5Error(`integer beyond 2^53 at ${this.base + this.pos - n}`);
    return v;
  }
  bytes(n: number): Uint8Array {
    this.need(n);
    const v = this.b.subarray(this.pos, this.pos + n);
    this.pos += n;
    return v;
  }
  sig(expected: string): void {
    const got = String.fromCharCode(...this.bytes(4));
    if (got !== expected) throw new S5pHdf5Error(`expected signature ${expected} at ${this.base + this.pos - 4}, got ${JSON.stringify(got)}`);
  }
}

// ---------------------------------------------------------------- types

export type DType = { kind: "float" | "uint" | "int"; size: 1 | 2 | 4 | 8 };

export interface DatasetInfo {
  shape: number[];
  dtype: DType;
  layout:
    | { kind: "contiguous"; address: number; size: number }
    | { kind: "chunked"; btree: number; chunk: number[] }
    | { kind: "compact"; data: Uint8Array };
  filters: number[];
}

interface RawMsg {
  type: number;
  data: Uint8Array;
  addr: number;
}

export type TypedData = Float32Array | Float64Array | Uint8Array | Uint16Array | Uint32Array | Int8Array | Int16Array | Int32Array;

// ---------------------------------------------------------------- file

export class S5pHdf5File {
  private O = 8;
  private L = 8;
  private rootAddr = 0;
  private constructor(private readonly src: RangeSource) {}

  static async open(src: RangeSource): Promise<S5pHdf5File> {
    const f = new S5pHdf5File(src);
    const head = await src.read(0, 48);
    const sig = [0x89, 0x48, 0x44, 0x46, 0x0d, 0x0a, 0x1a, 0x0a];
    if (!sig.every((v, i) => head[i] === v)) throw new S5pHdf5Error("not an HDF5 file (bad superblock signature at 0)");
    const version = head[8];
    if (version !== 2 && version !== 3) {
      throw new S5pHdf5Error(`superblock v${version} unsupported (TROPOMI netCDF4 files are v2)`);
    }
    f.O = head[9];
    f.L = head[10];
    if (f.O !== 8 || f.L !== 8) throw new S5pHdf5Error(`offset/length size ${f.O}/${f.L}, expected 8/8`);
    const c = new Cur(head, 0);
    c.pos = 12;
    c.uN(8); // base address
    c.uN(8); // superblock extension
    c.uN(8); // end of file
    f.rootAddr = c.uN(8);
    return f;
  }

  /** Read all header messages of the object at `addr` (v1 or v2 header). */
  private async messages(addr: number): Promise<RawMsg[]> {
    const first = await this.src.read(addr, 16);
    if (first[0] === 0x4f && first[1] === 0x48 && first[2] === 0x44 && first[3] === 0x52) return this.messagesV2(addr);
    if (first[0] === 1) return this.messagesV1(addr);
    throw new S5pHdf5Error(`unknown object header at ${addr} (byte0=${first[0]})`);
  }

  private async messagesV2(addr: number): Promise<RawMsg[]> {
    const pre = new Cur(await this.src.read(addr, 48), addr);
    pre.sig("OHDR");
    if (pre.u8() !== 2) throw new S5pHdf5Error(`OHDR version != 2 at ${addr}`);
    const flags = pre.u8();
    if (flags & 0x20) pre.pos += 16;
    if (flags & 0x10) pre.pos += 4;
    const sizeBytes = 1 << (flags & 3);
    const chunk0 = pre.uN(sizeBytes);
    const start = pre.pos;
    const crtOrder = (flags & 0x04) !== 0;
    const out: RawMsg[] = [];
    const blocks: Array<{ addr: number; dataStart: number; dataLen: number }> = [
      { addr, dataStart: start, dataLen: chunk0 },
    ];
    for (let bi = 0; bi < blocks.length; bi++) {
      const blk = blocks[bi];
      const total = blk.dataStart + blk.dataLen + 4;
      const c = new Cur(await this.src.read(blk.addr, total), blk.addr);
      if (bi > 0) c.sig("OCHK");
      c.pos = blk.dataStart;
      const end = blk.dataStart + blk.dataLen;
      const hdr = crtOrder ? 6 : 4;
      while (c.pos + hdr <= end) {
        const type = c.u8();
        const size = c.u16();
        c.u8(); // message flags
        if (crtOrder) c.u16();
        const data = c.bytes(size);
        if (type === 0x10) {
          const cc = new Cur(data, 0);
          const caddr = cc.uN(this.O);
          const clen = cc.uN(this.L);
          blocks.push({ addr: caddr, dataStart: 4, dataLen: clen - 8 });
        } else if (type !== 0) {
          out.push({ type, data, addr: blk.addr });
        }
      }
    }
    return out;
  }

  private async messagesV1(addr: number): Promise<RawMsg[]> {
    const pre = new Cur(await this.src.read(addr, 16), addr);
    pre.u8();
    pre.u8();
    const nmsgs = pre.u16();
    pre.u32();
    const hsize = pre.u32();
    const blocks: Array<{ addr: number; len: number }> = [{ addr: addr + 16, len: hsize }];
    const out: RawMsg[] = [];
    let seen = 0;
    for (let bi = 0; bi < blocks.length && seen < nmsgs; bi++) {
      const blk = blocks[bi];
      const c = new Cur(await this.src.read(blk.addr, blk.len), blk.addr);
      while (c.pos + 8 <= blk.len && seen < nmsgs) {
        const type = c.u16();
        const size = c.u16();
        c.u8();
        c.pos += 3;
        const data = c.bytes(size);
        seen++;
        if (type === 0x10) {
          const cc = new Cur(data, 0);
          blocks.push({ addr: cc.uN(this.O), len: cc.uN(this.L) });
        } else if (type !== 0) {
          out.push({ type, data, addr: blk.addr });
        }
      }
    }
    return out;
  }

  /** Map of child link name -> object header address for the group at `addr`. */
  async links(addr: number): Promise<Map<string, number>> {
    const msgs = await this.messages(addr);
    const out = new Map<string, number>();
    for (const m of msgs) {
      if (m.type === 0x11) throw new S5pHdf5Error("symbol-table (pre-1.8) group unsupported");
      if (m.type === 0x06) {
        const l = this.parseLink(new Cur(m.data, m.addr));
        if (l) out.set(l.name, l.addr);
      }
      if (m.type === 0x02) {
        const c = new Cur(m.data, m.addr);
        if (c.u8() !== 0) throw new S5pHdf5Error("link info message version != 0");
        const f = c.u8();
        if (f & 1) c.pos += 8;
        const heap = c.uN(this.O);
        if (heap !== UNDEF) for (const [k, v] of await this.denseLinks(heap)) out.set(k, v);
      }
    }
    return out;
  }

  private parseLink(c: Cur): { name: string; addr: number } | null {
    const version = c.u8();
    if (version !== 1) throw new S5pHdf5Error(`link message version ${version} != 1 at ${c.base + c.pos - 1}`);
    const flags = c.u8();
    const linkType = flags & 0x08 ? c.u8() : 0;
    if (flags & 0x04) c.pos += 8;
    if (flags & 0x10) c.u8();
    const nlen = c.uN(1 << (flags & 3));
    if (nlen <= 0 || nlen > 1024) throw new S5pHdf5Error(`implausible link name length ${nlen}`);
    const name = new TextDecoder().decode(c.bytes(nlen));
    if (linkType !== 0) return null; // soft / external links are not followed
    return { name, addr: c.uN(this.O) };
  }

  /**
   * Dense link storage: walk the fractal heap's direct blocks in heap order
   * and parse the managed objects (link messages) back to back. The count
   * must equal the heap header's managed-object count, or we throw.
   */
  private async denseLinks(heapAddr: number): Promise<Map<string, number>> {
    const h = new Cur(await this.src.read(heapAddr, 256), heapAddr);
    h.sig("FRHP");
    h.u8();
    h.u16(); // heap id length
    const filterLen = h.u16();
    if (filterLen !== 0) throw new S5pHdf5Error("filtered fractal heap unsupported");
    const hflags = h.u8();
    h.u32(); // max managed object size
    h.uN(this.L);
    h.uN(this.O);
    h.uN(this.L);
    h.uN(this.O);
    h.uN(this.L);
    h.uN(this.L);
    h.uN(this.L);
    const nManaged = h.uN(this.L);
    h.uN(this.L);
    const nHuge = h.uN(this.L);
    h.uN(this.L);
    const nTiny = h.uN(this.L);
    if (nHuge || nTiny) throw new S5pHdf5Error("huge/tiny heap objects unsupported in link heap");
    const width = h.u16();
    const startBlock = h.uN(this.L);
    const maxDirect = h.uN(this.L);
    const maxHeapBits = h.u16();
    h.u16(); // starting rows
    const root = h.uN(this.O);
    const curRows = h.u16();
    const offBytes = Math.ceil(maxHeapBits / 8);
    const checksummed = (hflags & 0x02) !== 0;

    const direct: Array<{ addr: number; size: number }> = [];
    if (root === UNDEF) return new Map();
    if (curRows === 0) {
      direct.push({ addr: root, size: startBlock });
    } else {
      const maxDirectRows = Math.log2(maxDirect) - Math.log2(startBlock) + 2;
      const entries = curRows * width;
      const ib = new Cur(await this.src.read(root, 5 + this.O + offBytes + entries * this.O + 4), root);
      ib.sig("FHIB");
      ib.u8();
      ib.uN(this.O);
      ib.uN(offBytes);
      for (let r = 0; r < curRows; r++) {
        const rowSize = r < 2 ? startBlock : startBlock * 2 ** (r - 1);
        for (let col = 0; col < width; col++) {
          const a = ib.uN(this.O);
          if (a === UNDEF) continue;
          if (r >= maxDirectRows) throw new S5pHdf5Error("nested indirect heap blocks unsupported");
          direct.push({ addr: a, size: rowSize });
        }
      }
    }

    const out = new Map<string, number>();
    let parsed = 0;
    for (const blk of direct) {
      const c = new Cur(await this.src.read(blk.addr, blk.size), blk.addr);
      c.sig("FHDB");
      c.u8();
      c.uN(this.O);
      c.uN(offBytes);
      if (checksummed) c.u32();
      while (parsed < nManaged && c.pos < blk.size && c.b[c.pos] === 1) {
        const l = this.parseLink(c);
        parsed++;
        if (l) out.set(l.name, l.addr);
      }
    }
    if (parsed !== nManaged) {
      throw new S5pHdf5Error(`dense link heap: parsed ${parsed} objects, header says ${nManaged}`);
    }
    return out;
  }

  /** Resolve a slash path like "PRODUCT/qa_value" to an object header address. */
  async resolve(path: string): Promise<number> {
    let addr = this.rootAddr;
    for (const part of path.split("/").filter(Boolean)) {
      const next = (await this.links(addr)).get(part);
      if (next == null) throw new S5pHdf5Error(`path component "${part}" not found in "${path}"`);
      addr = next;
    }
    return addr;
  }

  async list(path: string): Promise<string[]> {
    return [...(await this.links(await this.resolve(path))).keys()];
  }

  async datasetInfo(path: string): Promise<DatasetInfo> {
    const msgs = await this.messages(await this.resolve(path));
    let shape: number[] | null = null;
    let dtype: DType | null = null;
    let layout: DatasetInfo["layout"] | null = null;
    let filters: number[] = [];
    for (const m of msgs) {
      const c = new Cur(m.data, m.addr);
      if (m.type === 0x01) {
        const v = c.u8();
        const rank = c.u8();
        c.u8();
        if (v === 1) c.pos += 5;
        else if (v === 2) c.u8();
        else throw new S5pHdf5Error(`dataspace v${v} unsupported`);
        shape = Array.from({ length: rank }, () => c.uN(this.L));
      } else if (m.type === 0x03) {
        const b0 = c.u8();
        const cls = b0 & 0x0f;
        const bits0 = c.u8();
        c.u8();
        c.u8();
        const size = c.u32();
        if (bits0 & 0x01) throw new S5pHdf5Error(`big-endian datatype unsupported in ${path}`);
        if (![1, 2, 4, 8].includes(size)) throw new S5pHdf5Error(`datatype size ${size} unsupported in ${path}`);
        if (cls === 1) dtype = { kind: "float", size: size as DType["size"] };
        else if (cls === 0) dtype = { kind: bits0 & 0x08 ? "int" : "uint", size: size as DType["size"] };
        else throw new S5pHdf5Error(`datatype class ${cls} unsupported in ${path}`);
      } else if (m.type === 0x08) {
        const v = c.u8();
        if (v !== 3) throw new S5pHdf5Error(`data layout v${v} unsupported in ${path} (expected v3)`);
        const cls = c.u8();
        if (cls === 0) {
          const n = c.u16();
          layout = { kind: "compact", data: c.bytes(n) };
        } else if (cls === 1) {
          layout = { kind: "contiguous", address: c.uN(this.O), size: c.uN(this.L) };
        } else if (cls === 2) {
          const nd = c.u8();
          const btree = c.uN(this.O);
          const dims = Array.from({ length: nd }, () => c.u32());
          layout = { kind: "chunked", btree, chunk: dims.slice(0, -1) };
        } else throw new S5pHdf5Error(`layout class ${cls} unsupported`);
      } else if (m.type === 0x0b) {
        filters = parseFilterPipeline(c);
      }
    }
    if (!shape || !dtype || !layout) throw new S5pHdf5Error(`${path}: missing dataspace/datatype/layout message`);
    return { shape, dtype, layout, filters };
  }

  /** Read a whole dataset into a flat typed array (row-major). */
  async readDataset(path: string): Promise<{ info: DatasetInfo; data: TypedData }> {
    const info = await this.datasetInfo(path);
    const n = info.shape.reduce((a, b) => a * b, 1);
    const es = info.dtype.size;
    const raw = new Uint8Array(n * es);
    if (info.layout.kind === "compact") {
      raw.set(info.layout.data.subarray(0, raw.length));
    } else if (info.layout.kind === "contiguous") {
      if (info.layout.address !== UNDEF) raw.set(await this.src.read(info.layout.address, n * es));
    } else {
      const chunkDims = info.layout.chunk;
      if (chunkDims.length !== info.shape.length) throw new S5pHdf5Error(`${path}: chunk rank mismatch`);
      const chunks = await this.chunkIndex(info.layout.btree, chunkDims.length + 1);
      const chunkN = chunkDims.reduce((a, b) => a * b, 1);
      for (const ch of chunks) {
        const enc = await this.src.read(ch.addr, ch.size);
        const dec = decodeFilters(enc, info.filters, ch.mask, es);
        if (dec.length < chunkN * es) throw new S5pHdf5Error(`${path}: chunk decoded to ${dec.length} bytes, expected ${chunkN * es}`);
        scatterChunk(raw, info.shape, dec, chunkDims, ch.offset, es);
      }
    }
    return { info, data: typed(raw, info.dtype) };
  }

  private async chunkIndex(
    addr: number,
    nd: number,
  ): Promise<Array<{ addr: number; size: number; mask: number; offset: number[] }>> {
    const keySize = 8 + 8 * nd;
    const head = new Cur(await this.src.read(addr, 24), addr);
    head.sig("TREE");
    const type = head.u8();
    if (type !== 1) throw new S5pHdf5Error(`B-tree node type ${type} is not a chunk index`);
    const level = head.u8();
    const entries = head.u16();
    const body = new Cur(await this.src.read(addr, 24 + (entries + 1) * keySize + entries * this.O), addr);
    body.pos = 24;
    const out: Array<{ addr: number; size: number; mask: number; offset: number[] }> = [];
    for (let i = 0; i < entries; i++) {
      const size = body.u32();
      const mask = body.u32();
      const offset = Array.from({ length: nd }, () => body.uN(8)).slice(0, -1);
      const child = body.uN(this.O);
      if (level === 0) out.push({ addr: child, size, mask, offset });
      else out.push(...(await this.chunkIndex(child, nd)));
    }
    return out;
  }
}

function parseFilterPipeline(c: Cur): number[] {
  const v = c.u8();
  const n = c.u8();
  const ids: number[] = [];
  if (v === 1) {
    c.pos += 6;
    for (let i = 0; i < n; i++) {
      const id = c.u16();
      const nameLen = c.u16();
      c.u16();
      const nvals = c.u16();
      c.pos += nameLen + 4 * nvals + (nvals % 2 ? 4 : 0);
      ids.push(id);
    }
  } else if (v === 2) {
    for (let i = 0; i < n; i++) {
      const id = c.u16();
      const nameLen = id >= 256 ? c.u16() : 0;
      c.u16();
      const nvals = c.u16();
      c.pos += nameLen + 4 * nvals;
      ids.push(id);
    }
  } else throw new S5pHdf5Error(`filter pipeline v${v} unsupported`);
  for (const id of ids) if (![1, 2, 3].includes(id)) throw new S5pHdf5Error(`filter id ${id} unsupported`);
  return ids;
}

/** Undo a filter pipeline (applied in listed order on write, reversed here). */
export function decodeFilters(buf: Uint8Array, filters: number[], mask: number, elemSize: number): Uint8Array {
  let b = buf;
  for (let i = filters.length - 1; i >= 0; i--) {
    if (mask & (1 << i)) continue; // filter skipped for this chunk
    const id = filters[i];
    if (id === 1) b = new Uint8Array(inflateSync(b));
    else if (id === 2) b = unshuffle(b, elemSize);
    else if (id === 3) {
      if (b.length < 4) throw new S5pHdf5Error("fletcher32 chunk shorter than its checksum");
      b = b.subarray(0, b.length - 4);
    }
  }
  return b;
}

export function unshuffle(b: Uint8Array, es: number): Uint8Array {
  if (es <= 1) return b;
  const n = Math.floor(b.length / es);
  const out = new Uint8Array(b.length);
  for (let byte = 0; byte < es; byte++) {
    const src = byte * n;
    for (let i = 0; i < n; i++) out[i * es + byte] = b[src + i];
  }
  out.set(b.subarray(n * es), n * es); // trailing remainder is left unshuffled
  return out;
}

function scatterChunk(
  dst: Uint8Array,
  shape: number[],
  chunk: Uint8Array,
  chunkDims: number[],
  offset: number[],
  es: number,
): void {
  const rank = shape.length;
  const strides = new Array(rank).fill(1);
  for (let d = rank - 2; d >= 0; d--) strides[d] = strides[d + 1] * shape[d + 1];
  const cstrides = new Array(rank).fill(1);
  for (let d = rank - 2; d >= 0; d--) cstrides[d] = cstrides[d + 1] * chunkDims[d + 1];
  const inner = Math.min(chunkDims[rank - 1], shape[rank - 1] - offset[rank - 1]);
  if (inner <= 0) return;
  const outerDims = chunkDims.slice(0, -1);
  const idx = new Array(rank - 1).fill(0);
  const total = outerDims.reduce((a, b) => a * b, 1);
  for (let k = 0; k < total; k++) {
    let rem = k;
    for (let d = rank - 2; d >= 0; d--) {
      idx[d] = rem % outerDims[d];
      rem = Math.floor(rem / outerDims[d]);
    }
    let inside = true;
    let dOff = offset[rank - 1];
    let cOff = 0;
    for (let d = 0; d < rank - 1; d++) {
      const g = offset[d] + idx[d];
      if (g >= shape[d]) {
        inside = false;
        break;
      }
      dOff += g * strides[d];
      cOff += idx[d] * cstrides[d];
    }
    if (!inside) continue;
    dst.set(chunk.subarray(cOff * es, (cOff + inner) * es), dOff * es);
  }
}

function typed(raw: Uint8Array, t: DType): TypedData {
  const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
  if (t.kind === "float") {
    if (t.size === 4) return new Float32Array(buf);
    if (t.size === 8) return new Float64Array(buf);
  } else if (t.kind === "uint") {
    if (t.size === 1) return new Uint8Array(buf);
    if (t.size === 2) return new Uint16Array(buf);
    if (t.size === 4) return new Uint32Array(buf);
  } else {
    if (t.size === 1) return new Int8Array(buf);
    if (t.size === 2) return new Int16Array(buf);
    if (t.size === 4) return new Int32Array(buf);
  }
  throw new S5pHdf5Error(`no typed-array view for ${t.kind}${t.size * 8}`);
}
