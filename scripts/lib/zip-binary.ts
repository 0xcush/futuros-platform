/**
 * Minimal ZIP reader/writer for OOXML (deflate method 8, no zip64 / encryption).
 * Lets bake-api stream a multi-hundred-MB sheet without holding it in RAM.
 */

import {
  closeSync,
  createReadStream,
  createWriteStream,
  openSync,
  readSync,
  unlinkSync,
  writeSync,
  statSync,
} from "node:fs";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { crc32, createDeflateRaw, deflateRawSync, inflateRawSync } from "node:zlib";

export type ZipEntry = { name: string; data: Buffer };

const LOCAL_SIG = 0x04034b50;
const CENTRAL_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;
const DOS_TIME = 0;
const DOS_DATE = ((2020 - 1980) << 9) | (1 << 5) | 1;

function u16(n: number): Buffer {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n & 0xffff, 0);
  return b;
}
function u32(n: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n >>> 0, 0);
  return b;
}

/** Parse a ZIP buffer into uncompressed entries (local-header order). */
export function readZipEntries(buf: Buffer): ZipEntry[] {
  const out: ZipEntry[] = [];
  let o = 0;
  while (o + 30 <= buf.length) {
    const sig = buf.readUInt32LE(o);
    if (sig === CENTRAL_SIG || sig === EOCD_SIG) break;
    if (sig !== LOCAL_SIG) {
      throw new Error(`zip: bad local signature at ${o}: 0x${sig.toString(16)}`);
    }
    const method = buf.readUInt16LE(o + 8);
    const compSize = buf.readUInt32LE(o + 18);
    const nameLen = buf.readUInt16LE(o + 26);
    const extraLen = buf.readUInt16LE(o + 28);
    const name = buf.subarray(o + 30, o + 30 + nameLen).toString("utf8");
    const dataStart = o + 30 + nameLen + extraLen;
    const comp = buf.subarray(dataStart, dataStart + compSize);
    let data: Buffer;
    if (method === 0) data = Buffer.from(comp);
    else if (method === 8) data = Buffer.from(inflateRawSync(comp));
    else throw new Error(`zip: unsupported method ${method} for ${name}`);
    out.push({ name, data });
    o = dataStart + compSize;
  }
  return out;
}

export type ZipWriteEntry = {
  name: string;
  data?: Buffer;
  streamPath?: string;
  streamPrepend?: Buffer;
  streamAppend?: Buffer;
};

type CentralRec = {
  name: string;
  crc: number;
  compSize: number;
  uncompSize: number;
  localOffset: number;
};

/** CRC32 + byte count over prepend + file + append without retaining the body. */
export function crc32StreamParts(
  streamPath: string,
  prepend?: Buffer,
  append?: Buffer,
): { crc: number; size: number } {
  let crc = 0;
  let size = 0;
  const feed = (buf: Buffer) => {
    if (!buf.length) return;
    crc = crc32(buf, crc) >>> 0;
    size += buf.length;
  };
  if (prepend?.length) feed(prepend);
  const fd = openSync(streamPath, "r");
  try {
    const chunk = Buffer.alloc(1 << 20);
    for (;;) {
      const n = readSync(fd, chunk, 0, chunk.length, null);
      if (n === 0) break;
      feed(chunk.subarray(0, n));
    }
  } finally {
    closeSync(fd);
  }
  if (append?.length) feed(append);
  return { crc, size };
}

/** Deflate prepend + file + append to `outPath` (raw deflate). */
export async function deflateRawToFile(
  outPath: string,
  streamPath: string,
  prepend?: Buffer,
  append?: Buffer,
): Promise<number> {
  const deflator = createDeflateRaw({ level: 6 });
  const out = createWriteStream(outPath);
  let compSize = 0;
  deflator.on("data", (c: Buffer) => {
    compSize += c.length;
  });

  const parts: Readable[] = [];
  if (prepend?.length) parts.push(Readable.from([prepend]));
  parts.push(createReadStream(streamPath));
  if (append?.length) parts.push(Readable.from([append]));

  const concat = Readable.from(
    (async function* () {
      for (const p of parts) {
        for await (const chunk of p) yield chunk as Buffer;
      }
    })(),
  );

  await pipeline(concat, deflator, out);
  return compSize;
}

/** Write a ZIP whose large entry may already be pre-deflated on disk. */
export function writeZipWithPredeflated(
  outPath: string,
  entries: Array<{
    name: string;
    data?: Buffer;
    deflatedPath?: string;
    crc?: number;
    uncompSize?: number;
  }>,
): void {
  const fd = openSync(outPath, "w");
  const central: CentralRec[] = [];
  let offset = 0;

  const write = (buf: Buffer) => {
    writeSync(fd, buf);
    offset += buf.length;
  };

  try {
    for (const ent of entries) {
      const nameBuf = Buffer.from(ent.name, "utf8");
      let crc: number;
      let comp: Buffer | null = null;
      let compSize: number;
      let uncompSize: number;
      let deflatedPath: string | undefined;

      if (ent.deflatedPath) {
        if (ent.crc === undefined || ent.uncompSize === undefined) {
          throw new Error(`zip: streamed entry ${ent.name} missing crc/uncompSize`);
        }
        crc = ent.crc;
        uncompSize = ent.uncompSize;
        compSize = statSync(ent.deflatedPath).size;
        deflatedPath = ent.deflatedPath;
      } else {
        if (!ent.data) throw new Error(`zip: entry ${ent.name} has no data`);
        const raw = ent.data;
        crc = crc32(raw) >>> 0;
        comp = deflateRawSync(raw, { level: 6 });
        compSize = comp.length;
        uncompSize = raw.length;
      }

      const localOffset = offset;
      write(
        Buffer.concat([
          u32(LOCAL_SIG),
          u16(20),
          u16(0),
          u16(8),
          u16(DOS_TIME),
          u16(DOS_DATE),
          u32(crc),
          u32(compSize),
          u32(uncompSize),
          u16(nameBuf.length),
          u16(0),
          nameBuf,
        ]),
      );

      if (comp) {
        write(comp);
      } else if (deflatedPath) {
        const rfd = openSync(deflatedPath, "r");
        try {
          const chunk = Buffer.alloc(1 << 20);
          for (;;) {
            const n = readSync(rfd, chunk, 0, chunk.length, null);
            if (n === 0) break;
            write(chunk.subarray(0, n));
          }
        } finally {
          closeSync(rfd);
        }
      }

      central.push({ name: ent.name, crc, compSize, uncompSize, localOffset });
    }

    const cdStart = offset;
    for (const c of central) {
      const nameBuf = Buffer.from(c.name, "utf8");
      write(
        Buffer.concat([
          u32(CENTRAL_SIG),
          u16(20),
          u16(20),
          u16(0),
          u16(8),
          u16(DOS_TIME),
          u16(DOS_DATE),
          u32(c.crc),
          u32(c.compSize),
          u32(c.uncompSize),
          u16(nameBuf.length),
          u16(0),
          u16(0),
          u16(0),
          u16(0),
          u32(0),
          u32(c.localOffset),
          nameBuf,
        ]),
      );
    }
    const cdSize = offset - cdStart;
    write(
      Buffer.concat([
        u32(EOCD_SIG),
        u16(0),
        u16(0),
        u16(central.length),
        u16(central.length),
        u32(cdSize),
        u32(cdStart),
        u16(0),
      ]),
    );
  } finally {
    closeSync(fd);
  }
}

/**
 * Build a ZIP: small `data` entries in memory; streamed entries
 * (prepend + file + append) are deflated to a sibling temp then copied in.
 */
export async function writeZip(outPath: string, entries: ZipWriteEntry[]): Promise<void> {
  const prepared: Array<{
    name: string;
    data?: Buffer;
    deflatedPath?: string;
    crc?: number;
    uncompSize?: number;
  }> = [];
  const temps: string[] = [];

  try {
    for (const ent of entries) {
      if (ent.streamPath) {
        const { crc, size } = crc32StreamParts(ent.streamPath, ent.streamPrepend, ent.streamAppend);
        const deflatedPath = `${ent.streamPath}.deflate`;
        temps.push(deflatedPath);
        await deflateRawToFile(deflatedPath, ent.streamPath, ent.streamPrepend, ent.streamAppend);
        prepared.push({ name: ent.name, deflatedPath, crc, uncompSize: size });
      } else {
        if (!ent.data) throw new Error(`zip: entry ${ent.name} has no data`);
        prepared.push({ name: ent.name, data: ent.data });
      }
    }
    writeZipWithPredeflated(outPath, prepared);
  } finally {
    for (const t of temps) {
      try {
        unlinkSync(t);
      } catch {
        /* ignore */
      }
    }
  }
}

/** Read EOCD + central directory from a ZIP file via a bounded tail read. */
export function readZipCentralDirectory(filePath: string): Array<{
  name: string;
  compSize: number;
  uncompSize: number;
  localOffset: number;
  compressionMethod: number;
}> {
  const size = statSync(filePath).size;
  const fd = openSync(filePath, "r");
  try {
    const tailLen = Math.min(size, 65536 + 22);
    const tail = Buffer.alloc(tailLen);
    readSync(fd, tail, 0, tailLen, size - tailLen);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === EOCD_SIG) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new Error("zip: EOCD not found");
    const cdSize = tail.readUInt32LE(eocd + 12);
    const cdOffset = tail.readUInt32LE(eocd + 16);
    const cd = Buffer.alloc(cdSize);
    readSync(fd, cd, 0, cdSize, cdOffset);
    const entries: Array<{
      name: string;
      compSize: number;
      uncompSize: number;
      localOffset: number;
      compressionMethod: number;
    }> = [];
    let o = 0;
    while (o + 46 <= cd.length) {
      if (cd.readUInt32LE(o) !== CENTRAL_SIG) break;
      const method = cd.readUInt16LE(o + 10);
      const compSize = cd.readUInt32LE(o + 20);
      const uncompSize = cd.readUInt32LE(o + 24);
      const nameLen = cd.readUInt16LE(o + 28);
      const extraLen = cd.readUInt16LE(o + 30);
      const commentLen = cd.readUInt16LE(o + 32);
      const localOffset = cd.readUInt32LE(o + 42);
      const name = cd.subarray(o + 46, o + 46 + nameLen).toString("utf8");
      entries.push({ name, compSize, uncompSize, localOffset, compressionMethod: method });
      o += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  } finally {
    closeSync(fd);
  }
}

/** Inflate one ZIP entry by local-header offset (for small entries only). */
export function readZipEntryAt(
  filePath: string,
  localOffset: number,
  compSize: number,
  method: number,
): Buffer {
  const fd = openSync(filePath, "r");
  try {
    const header = Buffer.alloc(30);
    readSync(fd, header, 0, 30, localOffset);
    if (header.readUInt32LE(0) !== LOCAL_SIG) throw new Error("zip: bad local header");
    const nameLen = header.readUInt16LE(26);
    const extraLen = header.readUInt16LE(28);
    const dataOff = localOffset + 30 + nameLen + extraLen;
    const comp = Buffer.alloc(compSize);
    readSync(fd, comp, 0, compSize, dataOff);
    if (method === 0) return comp;
    if (method === 8) return Buffer.from(inflateRawSync(comp));
    throw new Error(`zip: unsupported method ${method}`);
  } finally {
    closeSync(fd);
  }
}
