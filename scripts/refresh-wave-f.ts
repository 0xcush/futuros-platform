/**
 * refresh-wave-f.ts — incremental refresh of wave-F series only.
 *
 * Spawns ingest-multisource (--only) as a child process so this file stays
 * outside the tsconfig.scripts.json quarantine around adapters.ts
 * (ingest-multisource imports adapters.ts; a static import here would pull
 * those TS2393/TS2345 errors into the prebuild typecheck).
 *
 * Then stamps `refresh-meta.json` `series:<SOURCE_KEY>` for the keys that
 * actually wrote instances, parsed from state/MULTISOURCE_INGEST.md.
 * Honest-gap adapters (RICYT, AI indices, Chile INE health, ENDI) are not
 * in this --only list: they emit nothing and must not look like a successful
 * series refresh.
 *
 * Merge discipline (refresh-meta.json is shared with other writers, including
 * the feed-freshness stream): only the named `series:*` rows are written;
 * `doc:*` / `signal:*` / `social:*` and the `indicators` block are never
 * touched.
 *
 *   bun run scripts/refresh-wave-f.ts
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const META = path.join(ROOT, "public", "data", "refresh-meta.json");
const REPORT = path.join(ROOT, "state", "MULTISOURCE_INGEST.md");

const ONLY =
  "jme wasting,unesco uis higher,dhs statcompiler,civicus,irena generation,ember electricity fill";

function hoursFromNow(h: number): string {
  return new Date(Date.now() + h * 3_600_000).toISOString();
}

function runIngest(only: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ["run", path.join(ROOT, "scripts", "ingest-multisource.ts"), `--only=${only}`],
      { cwd: ROOT, stdio: "inherit" },
    );
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ingest-multisource exited ${code}`));
    });
  });
}

/** Parse the markdown report ingest-multisource writes. */
async function parseReport(): Promise<{
  indicatorsWritten: number;
  cellsTouched: number;
  perSource: Record<string, number>;
  coverage: Array<{ source_key: string; countries: number }>;
}> {
  const md = await fs.readFile(REPORT, "utf8");
  const instances: Record<string, number> = {};
  for (const m of md.matchAll(/^\| ([A-Z][A-Z0-9_]+) \| (\d+) \|$/gm)) {
    instances[m[1]] = Number(m[2]);
  }
  const coverage: Array<{ source_key: string; countries: number }> = [];
  for (const m of md.matchAll(/^\| ([A-Z][A-Z0-9_]+) \| `[^`]+` \| [^|]+ \| (\d+) \|$/gm)) {
    coverage.push({ source_key: m[1], countries: Number(m[2]) });
  }
  const summary = md.match(
    /Appended \*\*(\d+)\*\* indicator instances across \*\*(\d+)\*\*/,
  );
  return {
    indicatorsWritten: Number(summary?.[1] ?? 0),
    cellsTouched: Number(summary?.[2] ?? 0),
    perSource: instances,
    coverage,
  };
}

async function main() {
  const onlyArg = process.argv.find((a) => a.startsWith("--only="));
  const only = onlyArg ? onlyArg.slice("--only=".length) : ONLY;
  const now = new Date().toISOString();
  await runIngest(only);
  const r = await parseReport();

  let meta: { generated_at?: string; sources?: Record<string, unknown>; [k: string]: unknown };
  try {
    meta = JSON.parse(await fs.readFile(META, "utf8"));
  } catch {
    meta = { generated_at: now, sources: {} };
  }
  meta.sources ??= {};
  const sources = meta.sources as Record<string, unknown>;

  for (const [src, n] of Object.entries(r.perSource)) {
    const cov = r.coverage.filter((c) => c.source_key === src);
    const maxCountries = cov.reduce((m, c) => Math.max(m, c.countries), 0);
    const prev = (sources[`series:${src}`] as Record<string, unknown> | undefined) ?? {};
    sources[`series:${src}`] = {
      ...prev,
      kind: "series",
      last_refreshed: now,
      next_refresh_due: hoursFromNow(720),
      indicator_instances: n,
      indicators: cov.length,
      coverage: { countries: maxCountries, of: 25 },
    };
  }
  // Do not bump top-level generated_at — that stamp means "last full ingest".
  meta.wave_f_refreshed_at = now;
  await fs.writeFile(META, JSON.stringify(meta, null, 2) + "\n");
  console.log(
    `[refresh-wave-f] ${r.indicatorsWritten} instances, ${r.cellsTouched} cells; ` +
    `stamped series:${Object.keys(r.perSource).join(", series:")}`,
  );
}

main().catch((e) => {
  console.error("[refresh-wave-f] fatal:", e);
  process.exit(1);
});
