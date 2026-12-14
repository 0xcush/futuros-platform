/**
 * First-party Firecrawl-like discovery for official NSO/ministry portals.
 *
 * BFS from seed URLs, extract downloadable file links (.xlsx/.xls/.csv/.pdf/.zip/.rar),
 * write a manifest. Prefer curl/fetch; optional Firecrawl fallback when enabled.
 *
 *   bun run scripts/sources/official/discover.ts --seeds=pan,hnd,col
 *   FUTUROS_FIRECRAWL_FALLBACK=1 bun run scripts/sources/official/discover.ts --all
 */
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const OUT = path.join(ROOT, ".cache", "official-docs", "discovery");

const FILE_RE =
  /\.(xlsx|xls|csv|pdf|zip|rar|xlsm|ods)(\?|#|$)/i;
const HREF_RE = /href=["']([^"']+)["']/gi;

type Seed = { id: string; iso3: string; url: string; maxDepth?: number };

const SEEDS: Seed[] = [
  { id: "pan-edu", iso3: "PAN", url: "https://www.inec.gob.pa/publicaciones/Default2.aspx?ID_CATEGORIA=6&ID_SUBCATEGORIA=41" },
  { id: "hnd-edu", iso3: "HND", url: "https://ine.gob.hn/2024/12/12/educacion-2/" },
  { id: "col-dane-edu", iso3: "COL", url: "https://www.dane.gov.co/index.php/estadisticas-por-tema/educacion/poblacion-escolarizada/educacion-formal" },
  { id: "col-datos", iso3: "COL", url: "https://www.datos.gov.co/browse?q=matricula+MEN&sortBy=relevance" },
  { id: "jam-lfs", iso3: "JAM", url: "https://statinja.gov.jm/LabourForce/NewLFS.aspx" },
  { id: "jam-edu", iso3: "JAM", url: "https://statinja.gov.jm/Demo_SocialStats/Education.aspx" },
  { id: "ury-anuario", iso3: "URY", url: "https://www.gub.uy/instituto-nacional-estadistica/comunicacion/publicaciones/anuario-estadistico-nacional-2025-102a-edicion/anuario-estadistico" },
  { id: "ury-ineduca", iso3: "URY", url: "https://ineduca.ine.gub.uy/" },
  { id: "mex-sep", iso3: "MEX", url: "https://www.planeacion.sep.gob.mx/estadisticaeducativasep" },
  { id: "bra-inep", iso3: "BRA", url: "https://www.gov.br/inep/pt-br/acesso-a-informacao/dados-abertos/indicadores-educacionais" },
  { id: "arg-edu", iso3: "ARG", url: "https://www.argentina.gob.ar/educacion/planeamiento/info-estadistica" },
  { id: "ecu-edu", iso3: "ECU", url: "https://www.ecuadorencifras.gob.ec/educacion/" },
  { id: "slv-bcr", iso3: "SLV", url: "https://www.bcr.gob.sv/estadisticas/" },
  { id: "hti-ihsi", iso3: "HTI", url: "https://ihsi.gouv.ht/statistiques/statistiques_demographiques_et_sociales/education" },
  { id: "cub-onei", iso3: "CUB", url: "https://www.onei.gob.cu/publicaciones" },
  { id: "cri-edu", iso3: "CRI", url: "https://www.inec.cr/temas/educacion" },
  { id: "ven-bcv", iso3: "VEN", url: "https://www.bcv.org.ve/estadisticas/reservas-internacionales" },
  { id: "bhs-stats", iso3: "BHS", url: "https://www.bahamas.gov.bs/wps/portal/public/Statistics/" },
  { id: "brb-stats", iso3: "BRB", url: "https://stats.gov.bb/" },
  { id: "guy-bos", iso3: "GUY", url: "https://statisticsguyana.gov.gy/data/data-tables/" },
  { id: "sur-gbs", iso3: "SUR", url: "https://statistics-suriname.org/en/education/" },
  { id: "tto-cso", iso3: "TTO", url: "https://cso.gov.tt/subjects/population-and-vital-statistics/vital-statistics/" },
  { id: "blz-sib", iso3: "BLZ", url: "https://sib.org.bz/statistics/" },
  { id: "nic-inide", iso3: "NIC", url: "https://www.inide.gob.ni/Home/anuarios" },
  { id: "pry-ine", iso3: "PRY", url: "https://www.ine.gov.py/publicacion/16/anuario" },
];

function absUrl(base: string, href: string): string | null {
  try {
    if (href.startsWith("javascript:") || href.startsWith("mailto:") || href.startsWith("#")) return null;
    return new URL(href, base).href;
  } catch {
    return null;
  }
}

async function fetchText(url: string): Promise<{ ok: boolean; text: string; status: number }> {
  try {
    const r = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 FuturosDiscover/1.0", Accept: "text/html,*/*" },
      redirect: "follow",
      signal: AbortSignal.timeout(45_000),
    });
    const text = await r.text();
    return { ok: r.ok, text, status: r.status };
  } catch (e) {
    return { ok: false, text: String(e), status: 0 };
  }
}

function extractLinks(html: string, base: string): { pages: string[]; files: string[] } {
  const pages = new Set<string>();
  const files = new Set<string>();
  let m: RegExpExecArray | null;
  HREF_RE.lastIndex = 0;
  while ((m = HREF_RE.exec(html))) {
    const u = absUrl(base, m[1]);
    if (!u) continue;
    if (FILE_RE.test(u)) files.add(u);
    else if (u.startsWith("http")) pages.add(u.split("#")[0]!);
  }
  // bare URLs in text / onclick
  for (const m2 of html.matchAll(/https?:\/\/[^\s"'<>]+\.(?:xlsx|xls|csv|pdf|zip|rar|xlsm)/gi)) {
    files.add(m2[0].replace(/[),.;]+$/, ""));
  }
  for (const m2 of html.matchAll(/archivos\/[A-Za-z0-9_%.\-]+\.(?:xlsx|xls|csv|pdf)/gi)) {
    const u = absUrl(base, "/" + m2[0]);
    if (u) files.add(u);
  }
  return { pages: [...pages], files: [...files] };
}

async function discoverSeed(seed: Seed, maxDepth = 2, maxPages = 40): Promise<{
  seed: string;
  iso3: string;
  files: string[];
  pagesVisited: number;
  errors: string[];
}> {
  const seen = new Set<string>();
  const files = new Set<string>();
  const errors: string[] = [];
  const q: { url: string; depth: number }[] = [{ url: seed.url, depth: 0 }];
  let pagesVisited = 0;
  const host = new URL(seed.url).hostname;

  while (q.length && pagesVisited < maxPages) {
    const { url, depth } = q.shift()!;
    if (seen.has(url)) continue;
    seen.add(url);
    const res = await fetchText(url);
    pagesVisited++;
    if (!res.ok) {
      errors.push(`${res.status} ${url}`);
      continue;
    }
    const { pages, files: f } = extractLinks(res.text, url);
    for (const file of f) files.add(file);
    if (depth < maxDepth) {
      for (const p of pages) {
        try {
          if (new URL(p).hostname === host && !seen.has(p)) q.push({ url: p, depth: depth + 1 });
        } catch {
          /* skip */
        }
      }
    }
  }
  return { seed: seed.id, iso3: seed.iso3, files: [...files].sort(), pagesVisited, errors };
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const args = process.argv.slice(2);
  const all = args.includes("--all");
  const only = args.find((a) => a.startsWith("--seeds="))?.slice(8)?.split(",") ?? [];
  const seeds = all
    ? SEEDS
    : only.length
      ? SEEDS.filter((s) => only.includes(s.id) || only.includes(s.iso3.toLowerCase()))
      : SEEDS.filter((s) =>
          ["pan-edu", "hnd-edu", "col-dane-edu", "jam-lfs", "ury-anuario", "arg-edu", "mex-sep", "bra-inep"].includes(
            s.id,
          ),
        );

  console.log(`discover · ${seeds.length} seed(s)`);
  type DiscoverResult = Awaited<ReturnType<typeof discoverSeed>>;
  const results: DiscoverResult[] = [];
  for (const seed of seeds) {
    console.log(`→ ${seed.id}`);
    const r = await discoverSeed(seed);
    results.push(r);
    console.log(`  files=${r.files.length} pages=${r.pagesVisited} errors=${r.errors.length}`);
    writeFileSync(path.join(OUT, `${seed.id}.json`), JSON.stringify(r, null, 2));
  }
  const manifest = {
    generated_at: new Date().toISOString(),
    seeds: results.length,
    total_files: results.reduce((n, r) => n + r.files.length, 0),
    by_iso: Object.fromEntries(
      [...new Set(results.map((r) => r.iso3))].map((iso) => [
        iso,
        results.filter((r) => r.iso3 === iso).flatMap((r) => r.files),
      ]),
    ),
    results,
  };
  writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(`wrote ${path.join(OUT, "manifest.json")} · ${manifest.total_files} file URLs`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
