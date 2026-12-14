#!/usr/bin/env bun
/**
 * refresh-sesnsp-delitos.ts · live refresh of the committed SESNSP aggregates.
 *
 * Re-scrapes the gob.mx listing (through r.jina.ai) for the current
 * SharePoint share links, downloads the fuero común · Delitos files and
 * writes two derived aggregates (no microdata; the source has none):
 *
 *   scripts/sources/gap/wave-h/data/sesnsp-delitos-estatal.json
 *     annual 2015-2025 (full years, old methodology) + RNID monthly 2026+
 *     for 6 delitos × 32 entidades + national totals
 *   scripts/sources/gap/wave-h/data/sesnsp-rnid-municipal.json   (--municipal)
 *     RNID monthly counts per municipio (2,500+ municipios), same 6 delitos
 *
 * Nothing under public/data is touched; `bake-adm1-sesnsp-delitos.ts`
 * turns the estatal aggregate into adm1-series cells offline.
 *
 * Usage:
 *   bun run scripts/refresh-sesnsp-delitos.ts --dry-run [--municipal]
 *   bun run scripts/refresh-sesnsp-delitos.ts [--municipal]
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { fetchSesnspSnapshot } from "./gap/wave-h/sesnsp-municipal";

const ROOT = resolve(import.meta.dir, "../..");
const DATA_DIR = resolve(ROOT, "scripts/sources/gap/wave-h/data");
const DRY = process.argv.includes("--dry-run");
const MUNICIPAL = process.argv.includes("--municipal");

const today = new Date().toISOString().slice(0, 10);
const { state, municipal, links } = await fetchSesnspSnapshot({ retrievedAt: today, municipal: MUNICIPAL });

console.log("links:");
for (const [k, v] of Object.entries(links)) console.log(`  ${k}: ${v?.label ?? "-"}`);

if (!state) {
  console.error("✗ SESNSP: nothing fetched; committed snapshot left untouched");
  process.exit(1);
}

const fmt = (xs: Array<{ value: number }> | undefined, n = 12) =>
  (xs ?? []).slice(-n).map((p) => p.value).join(", ");

if (state.annual) {
  const a = state.annual;
  const h = a.national.homicidio_doloso ?? [];
  console.log(`\nannual (${a.file.filename}, vintage ${a.file.vintage}) · ${a.entities.length} entidades · ${h[0]?.year}-${h[h.length - 1]?.year} · ${a.citation_id}`);
  for (const [k, s] of Object.entries(a.national)) console.log(`  MEX ${k}: ${s!.map((p) => `${p.year}:${p.value}`).join(" ")}`);
}
if (state.monthly_rnid) {
  const m = state.monthly_rnid;
  console.log(`\nRNID monthly (${m.file.filename}) · ${m.entities.length} entidades · last ${m.last_period} · ${m.citation_id}`);
  for (const [k, s] of Object.entries(m.national)) console.log(`  MEX ${k}: ${fmt(s)}`);
  for (const slug of ["sinaloa", "guanajuato", "chihuahua", "baja-california"]) {
    const e = m.entities.find((x) => x.slug === slug);
    console.log(`  ${slug} homicidio_doloso: ${fmt(e?.monthly?.homicidio_doloso)}`);
  }
}
if (municipal) {
  console.log(`\nmunicipal RNID (${municipal.file.filename}) · ${municipal.municipios.length} municipios · ${municipal.periods[0]}..${municipal.periods[municipal.periods.length - 1]}`);
  for (const cve of ["2004", "25006", "8037", "11020"]) {
    const r = municipal.municipios.find((x) => x.cve === cve);
    console.log(`  ${cve} ${r?.name ?? "?"} homicidio_doloso: ${r?.homicidio_doloso?.join(", ") ?? "-"}`);
  }
}

if (DRY) {
  console.log("\n(dry-run: nothing written)");
} else {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(resolve(DATA_DIR, "sesnsp-delitos-estatal.json"), JSON.stringify(state) + "\n");
  console.log("\n✔ wrote scripts/sources/gap/wave-h/data/sesnsp-delitos-estatal.json");
  if (municipal) {
    writeFileSync(resolve(DATA_DIR, "sesnsp-rnid-municipal.json"), JSON.stringify(municipal) + "\n");
    console.log("✔ wrote scripts/sources/gap/wave-h/data/sesnsp-rnid-municipal.json");
  }
}
