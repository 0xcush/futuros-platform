// Generate placeholder PWA icons.
//
// No ImageMagick or rsvg-convert available in this environment, so we emit
// minimal valid PNGs by hand using only Node's built-in zlib.
//
// Each icon is a solid Oxford-blue tile (#002147) with a stylised lowercase
// "f" rendered in white (#ffffff) by drawing two simple rectangles (vertical
// stem + horizontal crossbar). A filled navy tile reads as an intentional brand
// mark at any launcher background and matches the navy favicon dot. It's
// intentionally crude — real branded artwork should replace these before
// production. See public/icons/README.md.
//
// Usage:  bun run scripts/gen-pwa-icons.ts

import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { deflateSync } from "node:zlib";

type RGBA = [number, number, number, number];

const BG: RGBA = [0x00, 0x21, 0x47, 0xff]; // Oxford blue #002147
const FG: RGBA = [0xff, 0xff, 0xff, 0xff]; // white glyph

function crc32(buf: Uint8Array): number {
  let c = 0;
  const table = crc32.table ?? (crc32.table = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let x = n;
      for (let k = 0; k < 8; k++) x = x & 1 ? 0xedb88320 ^ (x >>> 1) : x >>> 1;
      t[n] = x >>> 0;
    }
    return t;
  })());
  c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = (table[(c ^ buf[i]) & 0xff] ^ (c >>> 8)) >>> 0;
  }
  return (c ^ 0xffffffff) >>> 0;
}
// Cache for the table.
namespace crc32 {
  // eslint-disable-next-line prefer-const
  export let table: Uint32Array | undefined;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const len = data.length;
  const out = new Uint8Array(8 + len + 4);
  const view = new DataView(out.buffer);
  view.setUint32(0, len);
  out[4] = type.charCodeAt(0);
  out[5] = type.charCodeAt(1);
  out[6] = type.charCodeAt(2);
  out[7] = type.charCodeAt(3);
  out.set(data, 8);
  const crcInput = new Uint8Array(4 + len);
  crcInput.set(out.subarray(4, 8 + len));
  const c = crc32(crcInput);
  view.setUint32(8 + len, c);
  return out;
}

function encodePNG(width: number, height: number, pixels: RGBA[][]): Uint8Array {
  // PNG signature.
  const signature = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ]);

  // IHDR.
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width);
  ihdrView.setUint32(4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  // IDAT: each row prefixed with filter byte 0.
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const px = pixels[y][x];
      const o = y * (stride + 1) + 1 + x * 4;
      raw[o] = px[0];
      raw[o + 1] = px[1];
      raw[o + 2] = px[2];
      raw[o + 3] = px[3];
    }
  }
  const idat = deflateSync(raw);

  const iend = new Uint8Array(0);

  const parts = [
    signature,
    chunk("IHDR", ihdr),
    chunk("IDAT", new Uint8Array(idat)),
    chunk("IEND", iend),
  ];
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

/**
 * Build a flat-canvas icon with a stylised lowercase "f".
 * `padding` is a fraction of the canvas (0..0.5) reserved as empty margin
 * around the glyph — used for the maskable safe zone.
 */
function buildIcon(size: number, padding: number): RGBA[][] {
  const pixels: RGBA[][] = [];
  for (let y = 0; y < size; y++) {
    const row: RGBA[] = [];
    for (let x = 0; x < size; x++) row.push(BG);
    pixels.push(row);
  }

  // Glyph bounding box inside the safe zone.
  const inset = Math.round(size * padding);
  const safe = size - inset * 2;
  // Glyph occupies roughly 60% of safe zone, centered.
  const glyphH = Math.round(safe * 0.6);
  const glyphW = Math.round(glyphH * 0.55);
  const gx0 = Math.round((size - glyphW) / 2);
  const gy0 = Math.round((size - glyphH) / 2);

  // Stem: vertical bar on the right side of the glyph.
  const stemThickness = Math.max(2, Math.round(glyphW * 0.28));
  const stemX0 = gx0 + Math.round(glyphW * 0.45);
  const stemX1 = stemX0 + stemThickness;
  // Top of stem curls left (we approximate with a hook by placing a small
  // horizontal stub at the top-left of the glyph).
  const hookY1 = gy0 + stemThickness;
  const hookX0 = gx0;
  const hookX1 = stemX1;

  // Crossbar: horizontal bar across the middle.
  const barY0 = gy0 + Math.round(glyphH * 0.45);
  const barY1 = barY0 + stemThickness;
  const barX0 = gx0 + Math.round(glyphW * 0.1);
  const barX1 = gx0 + Math.round(glyphW * 0.9);

  const stemY0 = gy0;
  const stemY1 = gy0 + glyphH;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Vertical stem.
      if (x >= stemX0 && x < stemX1 && y >= stemY0 && y < stemY1) {
        pixels[y][x] = FG;
        continue;
      }
      // Top hook.
      if (x >= hookX0 && x < hookX1 && y >= stemY0 && y < hookY1) {
        pixels[y][x] = FG;
        continue;
      }
      // Crossbar.
      if (x >= barX0 && x < barX1 && y >= barY0 && y < barY1) {
        pixels[y][x] = FG;
        continue;
      }
    }
  }

  return pixels;
}

function writePNG(path: string, size: number, padding: number) {
  const abs = resolve(path);
  mkdirSync(dirname(abs), { recursive: true });
  const pixels = buildIcon(size, padding);
  const png = encodePNG(size, size, pixels);
  writeFileSync(abs, png);
  // eslint-disable-next-line no-console
  console.log(`wrote ${abs} (${size}x${size}, ${png.length} bytes)`);
}

const root = resolve(import.meta.dirname ?? ".", "..");
const iconsDir = resolve(root, "public/icons");

writePNG(resolve(iconsDir, "icon-192.png"), 192, 0.08);
writePNG(resolve(iconsDir, "icon-512.png"), 512, 0.08);
writePNG(resolve(iconsDir, "icon-maskable-192.png"), 192, 0.18);
writePNG(resolve(iconsDir, "icon-maskable-512.png"), 512, 0.18);
writePNG(resolve(iconsDir, "apple-touch-icon.png"), 180, 0.08);
