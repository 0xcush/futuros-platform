/**
 * Network adapter for the allocator panel's regulatory sources. Fetches the
 * official records that back public/data/allocator/raw/ and writes fresh
 * snapshots there. Manual tool, run deliberately:
 *
 *   bun run scripts/allocator/fetch-allocator-sources.ts [--only=bcb|banxico|sfc|gems]
 *
 * NOT part of prebuild and never called from tests (AGENTS.md: no unbudgeted
 * network in tests). Every request carries its own timeout; a failed source is
 * reported and SKIPPED, never fabricated: the bake keeps the previous
 * committed snapshot, and a source that has never been fetched simply has no
 * snapshot to bake from (an honest gap, not an invented delta).
 *
 * Sources:
 * - BCB "exibenormativo" API (Resolução CMN 4.966/2021 + latest amending act):
 *   JSON with the authority's own amendment log (`Atualizacoes`).
 * - Banxico Circular 3/2012 index page: official list of amending circulars
 *   (PDF permalinks). The newest circular PDF's text layer is extracted with
 *   pdftotext when available on the host.
 * - SFC (Colombia): Circular Externa PDF; scanned PDFs without a text layer
 *   are recorded as blocked, with the permalink and the PDF's sha256.
 * - GEMs consortium: recent-publications page (default/recovery statistics).
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const RAW_DIR = join(import.meta.dir, "../../public/data/allocator/raw");
const TIMEOUT_MS = 12_000;
const UA =
  "Mozilla/5.0 (X11; Linux x86_64) futuros.xyz allocator panel fetcher (contact: docs.futuros.xyz)";

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

async function fetchWithBudget(url: string, accept?: string): Promise<Response> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, {
      signal: ctl.signal,
      headers: { "User-Agent": UA, ...(accept ? { Accept: accept } : {}) },
      redirect: "follow",
    });
  } finally {
    clearTimeout(timer);
  }
}

function sha256(buf: Uint8Array): string {
  return createHash("sha256").update(buf).digest("hex");
}

const BCB_API = (numero: number) =>
  `https://www.bcb.gov.br/api/conteudo/app/normativos/exibenormativo?p1=Resolu%C3%A7%C3%A3o%20CMN&p2=${numero}`;

async function fetchBcb(): Promise<void> {
  for (const numero of [4966, 5244]) {
    const res = await fetchWithBudget(BCB_API(numero), "application/json");
    if (!res.ok) throw new Error(`BCB ${numero}: HTTP ${res.status}`);
    const body = await res.json();
    if (!body?.conteudo?.[0]?.Texto) throw new Error(`BCB ${numero}: unexpected payload shape`);
    writeFileSync(
      join(RAW_DIR, `BCB__res-cmn-${numero}.json`),
      JSON.stringify(body, null, 1),
    );
    console.log(`bcb: wrote BCB__res-cmn-${numero}.json`);
  }
}

const BANXICO_INDEX =
  "https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-3-2012/operaciones-instituciones-cre.html";

async function fetchBanxico(): Promise<void> {
  const res = await fetchWithBudget(BANXICO_INDEX, "text/html");
  if (!res.ok) throw new Error(`Banxico index: HTTP ${res.status}`);
  const html = await res.text();
  const documents: Array<{ label: string; url: string }> = [];
  const re = /href="(\/marco-normativo[^"]*\.pdf)"[^>]*>\s*(?:<[^>]*>)*\s*(Circular [\d/]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const url = `https://www.banxico.org.mx${m[1]}`;
    if (!documents.some((d) => d.url === url)) documents.push({ label: m[2], url });
  }
  if (documents.length === 0) throw new Error("Banxico index: no circular PDFs parsed");
  writeFileSync(
    join(RAW_DIR, "BANXICO__circular-3-2012-index.json"),
    JSON.stringify(
      {
        source:
          "Banco de México, marco normativo, Circular 3/2012 (Disposiciones aplicables a las operaciones de las instituciones de crédito y de la Financiera Nacional de Desarrollo Agropecuario, Rural, Forestal y Pesquero)",
        url: BANXICO_INDEX,
        retrieved_at: todayIso(),
        note: "Índice oficial de la circular y sus circulares modificatorias; cada entrada enlaza el PDF oficial publicado por Banxico.",
        documents,
      },
      null,
      1,
    ),
  );
  console.log(`banxico: wrote index with ${documents.length} documents`);

  // Newest amending circular: download and try to extract the text layer.
  const newest = documents.find((d) => d.label !== "Circular 3/2012");
  if (!newest) return;
  const pdfRes = await fetchWithBudget(newest.url, "application/pdf");
  if (!pdfRes.ok) throw new Error(`Banxico ${newest.label}: HTTP ${pdfRes.status}`);
  const pdf = new Uint8Array(await pdfRes.arrayBuffer());
  const tmp = `/tmp/banxico-${Date.now()}.pdf`;
  writeFileSync(tmp, pdf);
  const slug = newest.label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  try {
    const proc = spawnSync("pdftotext", ["-layout", tmp, "-"], { encoding: "utf8" });
    const text = proc.status === 0 ? proc.stdout : "";
    if (text.trim().length > 200) {
      writeFileSync(join(RAW_DIR, `BANXICO__${slug}.txt`), text);
      console.log(`banxico: extracted text layer of ${newest.label} (sha256 ${sha256(pdf)})`);
    } else {
      console.log(
        `banxico: ${newest.label} has no usable text layer (sha256 ${sha256(pdf)}); leaving previous snapshot in place`,
      );
    }
  } catch {
    console.log("banxico: pdftotext not available on this host; PDF text not extracted");
  }
}

const SFC_CE_001_2026 =
  "https://www.superfinanciera.gov.co/loader.php?lServicio=Tools2&lTipo=descargas&lFuncion=descargar&idFile=1080722";

async function fetchSfc(): Promise<void> {
  const res = await fetchWithBudget(SFC_CE_001_2026, "application/pdf");
  if (!res.ok) throw new Error(`SFC CE 001/2026: HTTP ${res.status}`);
  const pdf = new Uint8Array(await res.arrayBuffer());
  console.log(
    `sfc: CE 001/2026 fetched, ${pdf.length} bytes, sha256 ${sha256(pdf)} (scanned PDF; see SFC__ce-001-2026.json for the blocked note)`,
  );
}

const GEMS_PUBS = "https://www.gemsriskdatabase.org/recent-publications/";

async function fetchGems(): Promise<void> {
  const res = await fetchWithBudget(GEMS_PUBS, "text/html");
  if (!res.ok) throw new Error(`GEMs: HTTP ${res.status}`);
  const html = await res.text();
  const pubs: Array<{ title: string; url: string; year: number }> = [];
  const re = /Full Publication:\s*([^<]{5,160}?)\s*<a href="(https:\/\/www\.gemsriskdatabase\.org\/wp-content\/[^"]+\.pdf)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const yearM = m[2].match(/(\d{4})/);
    pubs.push({
      title: m[1].trim(),
      url: m[2],
      year: yearM ? Number(yearM[1]) : new Date().getFullYear(),
    });
  }
  if (pubs.length === 0) throw new Error("GEMs: no publications parsed");
  writeFileSync(
    join(RAW_DIR, "GEMS__publications-2025.json"),
    JSON.stringify(
      {
        source: "GEMs Risk Database Consortium (Global Emerging Markets)",
        url: GEMS_PUBS,
        retrieved_at: todayIso(),
        note: "Estadísticas públicas de incumplimiento y recuperación del consorcio GEMs. Los PDF oficiales no traen capa de texto extraíble, por lo que se citan las publicaciones sin reproducir cifras.",
        publications: pubs,
      },
      null,
      1,
    ),
  );
  console.log(`gems: wrote ${pubs.length} publications`);
}

async function main(): Promise<void> {
  mkdirSync(RAW_DIR, { recursive: true });
  const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
  const jobs: Array<[string, () => Promise<void>]> = [
    ["bcb", fetchBcb],
    ["banxico", fetchBanxico],
    ["sfc", fetchSfc],
    ["gems", fetchGems],
  ];
  let failures = 0;
  for (const [name, job] of jobs) {
    if (only && name !== only) continue;
    try {
      await job();
    } catch (err) {
      failures++;
      console.error(
        `${name}: FETCH FAILED (${err instanceof Error ? err.message : String(err)}). ` +
          "Keeping the previous committed snapshot; do NOT hand-edit a substitute.",
      );
    }
  }
  if (failures > 0) process.exitCode = 1;
}

await main();
