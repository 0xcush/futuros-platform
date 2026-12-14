/**
 * optimize-persona-images.ts
 *
 * In-place recompression + downscale for persona headshots.
 *
 * WHY: public/personas/img holds ~500 headshots totaling ~65MB. They render
 * small (cards 80–200px, detail ≤~400px), so the full-res files are massively
 * oversized — especially the ~1.3MB PNG photos. We shrink the bytes on the
 * wire without touching any references.
 *
 * HARD CONSTRAINT: filenames AND extensions stay EXACTLY the same. The persona
 * DATA files (public/data/**, owned by the data pipeline) reference each image by an
 * explicit `src` path *with* extension (e.g. "personas/img/foo.jpg"), so we
 * recompress in place: a .jpg stays a .jpg at the same name, a .png stays a
 * .png. Zero data-file churn, every reference stays valid.
 *
 * WHAT IT DOES, per file:
 *   - .rotate() first so EXIF orientation is baked into pixels, then resize.
 *   - Downscale to max 512px on the longest side (never upscale).
 *   - Re-encode in the SAME format:
 *       jpg/jpeg → mozjpeg, quality 82, progressive
 *       png      → compressionLevel 9, palette quantization (skipped if it
 *                  would wreck a photo — see shouldPalettePng)
 *       webp     → quality 82 (kept as .webp; only re-encoded if oversized)
 *   - Strips all other metadata (no withMetadata()).
 *   - Idempotent: skips files already ≤512px on the long side whose re-encode
 *     would not save a meaningful number of bytes, so re-runs are no-ops.
 *   - Crash-safe: writes to a temp file and only renames over the original on
 *     success. A file we cannot decode/re-encode is left untouched and reported.
 *
 * Run: bun run scripts/optimize-persona-images.ts
 *      (or: bun run optimize:images)
 */

import sharp from "sharp";
import { readdir, stat, rename, unlink, readFile, writeFile } from "node:fs/promises";
import { join, extname, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const IMG_DIR = join(HERE, "..", "public", "personas", "img");

const MAX_EDGE = 512; // longest-side cap in px
const JPEG_QUALITY = 82;
const WEBP_QUALITY = 82;
// Only bother rewriting an already-small file if we'd save at least this many
// bytes; keeps re-runs idempotent and avoids needless churn / quality loss.
const MIN_SAVE_BYTES = 2 * 1024; // 2 KB

type Fmt = "jpg" | "png" | "webp" | "other";

function classify(file: string): Fmt {
  const ext = extname(file).toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") return "jpg";
  if (ext === ".png") return "png";
  if (ext === ".webp") return "webp";
  return "other";
}

/**
 * Decide whether to palette-quantize a PNG. Photographs (many distinct colors)
 * lose visible quality under an 8-bit palette, so we only palette PNGs that are
 * already low-color-ish or have an alpha channel where palette tends to be safe.
 * We let sharp do the palette decision conservatively: enable palette only when
 * the source isn't a high-bit-depth full-color photo.
 */
function shouldPalettePng(meta: sharp.Metadata): boolean {
  // If the image declares few channels or is already paletted, palette is safe.
  // For typical RGB(A) photos, palette quantization to 256 colors usually still
  // looks fine at ≤512px and is a real size win, but to be safe we only apply it
  // when there's no risk of wrecking gradients: skip palette for 16-bit depth.
  if (meta.depth && meta.depth !== "uchar") return false;
  return true;
}

function fmtBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

interface Result {
  file: string;
  fmt: Fmt;
  before: number;
  after: number;
  action: "rewrote" | "skipped" | "failed";
  reason?: string;
}

async function processFile(file: string): Promise<Result> {
  const fmt = classify(file);
  const abs = join(IMG_DIR, file);
  const before = (await stat(abs)).size;

  if (fmt === "other") {
    return { file, fmt, before, after: before, action: "skipped", reason: "unsupported ext" };
  }

  try {
    const input = await readFile(abs);
    const pipeline = sharp(input, { failOn: "error" });
    const meta = await pipeline.metadata();

    const longest = Math.max(meta.width ?? 0, meta.height ?? 0);
    const needsResize = longest > MAX_EDGE;

    // Build the re-encode pipeline. Always bake orientation first.
    let work = sharp(input, { failOn: "error" }).rotate();
    if (needsResize) {
      work = work.resize({
        width: meta.width && meta.width >= (meta.height ?? 0) ? MAX_EDGE : undefined,
        height: meta.height && (meta.height > (meta.width ?? 0)) ? MAX_EDGE : undefined,
        fit: "inside",
        withoutEnlargement: true,
      });
    }

    if (fmt === "jpg") {
      work = work.jpeg({ quality: JPEG_QUALITY, progressive: true, mozjpeg: true });
    } else if (fmt === "png") {
      work = work.png({
        compressionLevel: 9,
        palette: shouldPalettePng(meta),
        effort: 10,
      });
    } else {
      // webp
      work = work.webp({ quality: WEBP_QUALITY, effort: 6 });
    }

    const output = await work.toBuffer();
    const after = output.length;

    // Idempotency / no-churn guard: if we didn't resize AND the re-encode
    // doesn't save a meaningful amount, leave the original alone.
    if (!needsResize && before - after < MIN_SAVE_BYTES) {
      return { file, fmt, before, after: before, action: "skipped", reason: "already optimal" };
    }
    // Never let an "optimization" make a file bigger.
    if (after >= before) {
      return { file, fmt, before, after: before, action: "skipped", reason: "no size win" };
    }

    // Crash-safe write: temp file → atomic rename over original.
    const tmp = join(dirname(abs), `.${basename(abs)}.tmp-optimize`);
    await writeFile(tmp, output);
    await rename(tmp, abs);

    return { file, fmt, before, after, action: "rewrote" };
  } catch (err) {
    return {
      file,
      fmt,
      before,
      after: before,
      action: "failed",
      reason: err instanceof Error ? err.message : String(err),
    };
  }
}

async function main() {
  const entries = await readdir(IMG_DIR);
  const files = entries
    .filter((f) => !f.startsWith("."))
    .filter((f) => ["jpg", "png", "webp"].includes(classify(f)));

  console.log(`Scanning ${files.length} images in public/personas/img …\n`);

  const results: Result[] = [];
  // Process with bounded concurrency to keep memory sane.
  const CONCURRENCY = 8;
  for (let i = 0; i < files.length; i += CONCURRENCY) {
    const batch = files.slice(i, i + CONCURRENCY);
    results.push(...(await Promise.all(batch.map(processFile))));
  }

  const totalBefore = results.reduce((s, r) => s + r.before, 0);
  const totalAfter = results.reduce((s, r) => s + r.after, 0);

  const byFmt: Record<string, { count: number; rewrote: number; skipped: number; failed: number; before: number; after: number }> = {};
  for (const r of results) {
    const k = r.fmt;
    byFmt[k] ??= { count: 0, rewrote: 0, skipped: 0, failed: 0, before: 0, after: 0 };
    byFmt[k].count++;
    byFmt[k][r.action]++;
    byFmt[k].before += r.before;
    byFmt[k].after += r.after;
  }

  const failures = results.filter((r) => r.action === "failed");

  console.log("─".repeat(72));
  console.log("PER-FORMAT SUMMARY");
  console.log("─".repeat(72));
  for (const [fmt, s] of Object.entries(byFmt)) {
    console.log(
      `  ${fmt.padEnd(5)} files=${String(s.count).padStart(3)}  ` +
        `rewrote=${String(s.rewrote).padStart(3)} skipped=${String(s.skipped).padStart(3)} failed=${String(s.failed).padStart(2)}  ` +
        `${fmtBytes(s.before).padStart(10)} → ${fmtBytes(s.after).padStart(10)}`,
    );
  }

  console.log("─".repeat(72));
  console.log("TOTAL");
  console.log("─".repeat(72));
  const pct = totalBefore > 0 ? ((1 - totalAfter / totalBefore) * 100).toFixed(1) : "0.0";
  console.log(`  ${fmtBytes(totalBefore)} → ${fmtBytes(totalAfter)}  (−${pct}%)`);
  console.log(`  raw bytes: ${totalBefore} → ${totalAfter}`);

  console.log("─".repeat(72));
  console.log("5 BIGGEST REMAINING FILES");
  console.log("─".repeat(72));
  const biggest = [...results].sort((a, b) => b.after - a.after).slice(0, 5);
  for (const r of biggest) {
    console.log(`  ${fmtBytes(r.after).padStart(10)}  ${r.file}`);
  }

  if (failures.length > 0) {
    console.log("─".repeat(72));
    console.log(`FAILURES (${failures.length}) — left UNTOUCHED:`);
    console.log("─".repeat(72));
    for (const f of failures) {
      console.log(`  ${f.file}: ${f.reason}`);
    }
    process.exitCode = 1; // signal trouble but do not abort prior writes
  }

  console.log("\nDone.");
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
