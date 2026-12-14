/**
 * Compact a raw OGDILAC API pack (captured in a browser that already passed
 * Cloudflare) into public/data/ogdilac/. Not part of prebuild: prod-back.ogdilac.org
 * does not answer a plain fetch.
 *
 *   node scripts/sources/gap/wave-g/compact-ogdilac.mjs /tmp/ogdilac/raw-pack.json
 *
 * The pack is the object written by the one-shot capture: dims, enablerCatalog,
 * enablerByIso, idx (countryData), catalog, guides, regs, systems, projects, lotl.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const RETRIEVED = "2026-10-02";
const M49 = {
  "32": "ARG", "84": "BLZ", "68": "BOL", "76": "BRA", "152": "CHL", "170": "COL",
  "188": "CRI", "214": "DOM", "218": "ECU", "222": "SLV", "320": "GTM", "328": "GUY",
  "340": "HND", "332": "HTI", "388": "JAM", "484": "MEX", "558": "NIC", "591": "PAN",
  "600": "PRY", "604": "PER", "740": "SUR", "780": "TTO", "858": "URY", "862": "VEN",
};
const NAME = {
  Argentina: "ARG", Belice: "BLZ", Bolivia: "BOL", Brasil: "BRA", Chile: "CHL",
  Colombia: "COL", "Costa Rica": "CRI", Ecuador: "ECU", "El Salvador": "SLV",
  Guatemala: "GTM", Guyana: "GUY", "Haití": "HTI", Honduras: "HND", Jamaica: "JAM",
  "México": "MEX", Nicaragua: "NIC", "Panamá": "PAN", Paraguay: "PRY", "Perú": "PER",
  "República Dominicana": "DOM", Surinam: "SUR", "Trinidad y Tobago": "TTO",
  Uruguay: "URY", Venezuela: "VEN",
};
const ISO2 = {
  ARG: "AR", BLZ: "BZ", BOL: "BO", BRA: "BR", CHL: "CL", COL: "CO", CRI: "CR",
  DOM: "DO", ECU: "EC", SLV: "SV", GTM: "GT", GUY: "GY", HND: "HN", HTI: "HT",
  JAM: "JM", MEX: "MX", NIC: "NI", PAN: "PA", PRY: "PY", PER: "PE", SUR: "SR",
  TTO: "TT", URY: "UY", VEN: "VE",
};
const FUT = new Set(Object.keys(ISO2));

function num(v) {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (v && typeof v === "object" && typeof v.value === "number" && Number.isFinite(v.value)) return v.value;
  return null;
}
function http(v) {
  if (typeof v !== "string") return null;
  const u = v.trim();
  return /^https?:\/\//i.test(u) ? u : null;
}
function isoOf(row) {
  const id = row.id != null ? String(row.id) : "";
  return M49[id] || NAME[row.name] || null;
}

const rawPath = process.argv[2];
if (!rawPath) {
  console.error("usage: node compact-ogdilac.mjs <raw-pack.json>");
  process.exit(1);
}
const packed = JSON.parse(readFileSync(rawPath, "utf8"));
const outDir = path.resolve("public/data/ogdilac");
mkdirSync(outDir, { recursive: true });

const subsByOrg = new Map();
for (const row of packed.catalog) {
  const list = subsByOrg.get(row.orgCode) || [];
  list.push(row);
  subsByOrg.set(row.orgCode, list);
}
for (const list of subsByOrg.values()) list.sort((a, b) => a.idSubindexCatalog - b.idSubindexCatalog);

const points = new Map();
for (const row of packed.idx) {
  if (row.isRegion === 1) continue;
  const iso3 = isoOf(row);
  if (!iso3 || !FUT.has(iso3)) continue;
  const value = num(row.score) ?? num(row.total);
  if (value == null || !Number.isFinite(row.year)) continue;
  const key = `${iso3}|${row.code}|${row.year}`;
  const stamp = row.fechaActualizacion || "";
  const prev = points.get(key);
  if (prev && prev.stamp > stamp) continue;
  const bare = [];
  for (let i = 1; i <= 7; i++) {
    const v = num(row[`subindex${i}`]);
    if (v != null) bare.push(v);
  }
  const spec = subsByOrg.get(row.code) || [];
  const subs = bare.map((v, i) => ({ column: spec[i]?.columnName ?? `sub${i + 1}`, value: v }));
  points.set(key, {
    iso3,
    code: row.code,
    year: row.year,
    value,
    worldRank: Number.isFinite(row.worldRank) ? row.worldRank : null,
    alcRank: Number.isFinite(row.alcRank) ? row.alcRank : null,
    subs,
    stamp,
  });
}

const byIso = {};
for (const iso3 of FUT) byIso[iso3] = [];
for (const p of points.values()) byIso[p.iso3].push(p);

function indexBlock(rows) {
  const codes = [...new Set(rows.map((r) => r.code))];
  return codes.sort().map((code) => {
    const series = rows.filter((r) => r.code === code).sort((a, b) => a.year - b.year);
    const latest = series[series.length - 1];
    const edition = code === "OCDE";
    return {
      code,
      series: series.map((r) => ({ year: r.year, value: r.value })),
      latest: {
        year: latest.year,
        value: latest.value,
        world_rank: edition ? null : latest.worldRank,
        alc_rank: latest.alcRank,
        edition_rank: edition ? latest.worldRank : null,
        subs: latest.subs,
      },
    };
  });
}

function takeAi(rows) {
  const out = {};
  for (const iso3 of FUT) out[iso3] = [];
  for (const r of rows) {
    if (!FUT.has(r.iso3)) continue;
    out[r.iso3].push(r);
  }
  return out;
}
const guides = takeAi(packed.guides);
const regs = takeAi(packed.regs);
const systems = takeAi(packed.systems);

function projectsFor(iso2) {
  const body = packed.projects[iso2];
  const rows = body && Array.isArray(body.rows) ? body.rows : [];
  return rows.map((r) => ({
    id: r.oper_num,
    name: r.oper_nm,
    year: typeof r.apprvl_dt === "string" ? Number(r.apprvl_dt.slice(0, 4)) : null,
    status: r.publc_sts_nm,
    sector: r.sector_nm,
    cost: num(typeof r.totl_cost_orig === "string" ? Number(r.totl_cost_orig) : r.totl_cost_orig),
    url: http(r.project_url),
  })).sort((a, b) => (b.year || 0) - (a.year || 0) || String(a.id).localeCompare(String(b.id)));
}

function lotlFor(iso2) {
  const body = packed.lotl[iso2];
  if (!Array.isArray(body)) return [];
  return body.map((r) => ({
    name: r.nombre,
    services: Array.isArray(r.tipoServicios) ? r.tipoServicios.map((s) => s.nombre).filter(Boolean) : [],
  }));
}

const catalog = {
  retrieved_at: RETRIEVED,
  source: "https://ogdilac.org/",
  dimensions: packed.dims.map((d) => ({ id: d.id, name: d.name })),
  enablers: packed.enablerCatalog.map((e) => ({
    id: e.id,
    dimension_id: e.dimensionId,
    name: e.name,
    description: e.description,
  })),
  subindices: packed.catalog
    .slice()
    .sort((a, b) => a.idSubindexCatalog - b.idSubindexCatalog)
    .map((c) => ({ org: c.orgCode, column: c.columnName, name_es: c.nameEs })),
};
writeFileSync(path.join(outDir, "_catalog.json"), JSON.stringify(catalog, null, 2) + "\n");

const counts = [];
for (const iso3 of [...FUT].sort()) {
  const iso2 = ISO2[iso3];
  const sheet = {
    iso3,
    iso2,
    retrieved_at: RETRIEVED,
    ficha: `https://ogdilac.org/datos/fichaPais?country=${iso2}`,
    enablers: (packed.enablerByIso[iso3] || []).map((c) => ({
      id: c.id,
      status: c.status,
      link: http(c.link),
      updated: c.updated,
    })),
    indices: indexBlock(byIso[iso3] || []),
    governance: (guides[iso3] || []).map((r) => ({
      id: r.id, name: r.name, type: r.type, year: r.year, in_force: r.inForce, body: r.body, link: http(r.link),
    })),
    regulation: (regs[iso3] || []).map((r) => ({
      id: r.id, name: r.name, type: r.type, status: r.status, year: r.year, body: r.body, link: http(r.link),
    })),
    systems: (systems[iso3] || []).map((r) => ({
      id: r.id, name: r.name, entity: r.entity, status: r.status, year: r.year, sector: r.sector, level: r.level,
    })),
    lotl: lotlFor(iso2),
    projects: projectsFor(iso2),
  };
  writeFileSync(path.join(outDir, `${iso3}.json`), JSON.stringify(sheet) + "\n");
  counts.push({
    iso3,
    enablers: sheet.enablers.length,
    indices: sheet.indices.map((i) => i.code).join(","),
    gov: sheet.governance.length,
    reg: sheet.regulation.length,
    sys: sheet.systems.length,
    lotl: sheet.lotl.length,
    projects: sheet.projects.length,
  });
}
console.log(JSON.stringify(counts, null, 2));
