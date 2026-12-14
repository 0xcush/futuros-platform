#!/usr/bin/env node
// Reads v2/geo/raw/gb_adm1_*.geojson and emits a JSON map ISO3 → AdminUnit[]
// used to update src/data/geographies.ts.
//
// Centroid: bbox-midpoint of the largest polygon ring (label-point quality).
// Encoding: CHL file is double-UTF-8; we round-trip latin-1 to recover.
// Codes: shapeISO is canonical for most countries; CHL/SLV need manual maps.

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { fileURLToPath } from "node:url";
// Repo-root relative so this survives the checkout folder being renamed.
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// Directory of gb_adm1_<ISO3>.geojson files; pass as the first argument.
const RAW_DIR = process.argv[2] ?? join(REPO_ROOT, "v2/geo/raw");
const OUT = join(REPO_ROOT, "scripts/adm1-states.json");

// Manual ISO 3166-2 code maps for files where shapeISO is broken/missing.
const CHL_CODES = {
  "Región de Antofagasta": "AN",
  "Región de Arica y Parinacota": "AP",
  "Región de Atacama": "AT",
  "Región de Aysén del Gral.Ibañez del Campo": "AI",
  "Región de Coquimbo": "CO",
  "Región de La Araucanía": "AR",
  "Región de Los Lagos": "LL",
  "Región de Los Ríos": "LR",
  "Región de Magallanes y Antártica Chilena": "MA",
  "Región de Ñuble": "NB",
  "Región de Tarapacá": "TA",
  "Región de Valparaíso": "VS",
  "Región del Bío-Bío": "BI",
  "Región del Libertador Bernardo O'Higgins": "LI",
  "Región del Maule": "ML",
  "Región Metropolitana de Santiago": "RM",
};
const CHL_NAMES = {
  "Región de Antofagasta": "Antofagasta",
  "Región de Arica y Parinacota": "Arica y Parinacota",
  "Región de Atacama": "Atacama",
  "Región de Aysén del Gral.Ibañez del Campo": "Aysén",
  "Región de Coquimbo": "Coquimbo",
  "Región de La Araucanía": "La Araucanía",
  "Región de Los Lagos": "Los Lagos",
  "Región de Los Ríos": "Los Ríos",
  "Región de Magallanes y Antártica Chilena": "Magallanes",
  "Región de Ñuble": "Ñuble",
  "Región de Tarapacá": "Tarapacá",
  "Región de Valparaíso": "Valparaíso",
  "Región del Bío-Bío": "Biobío",
  "Región del Libertador Bernardo O'Higgins": "O'Higgins",
  "Región del Maule": "Maule",
  "Región Metropolitana de Santiago": "Metropolitana",
};

const SLV_CODES = {
  "Departamento de Ahuachapán": "AH",
  "Departamento de Cabañas": "CA",
  "Departamento de Chalatenango": "CH",
  "Departamento de Cuscatlán": "CU",
  "La Libertad": "LI",
  "Departamento de La Paz": "PA",
  "Departamento de La Unión": "UN",
  "Departamento de Morazán": "MO",
  "Departamento de San Miguel": "SM",
  "Departamento de San Salvador": "SS",
  "San Vicente": "SV",
  "Departamento de Santa Ana": "SA",
  "Departamento de Sonsonate": "SO",
  "Departamento de Usulután": "US",
};
const SLV_NAMES = {
  "Departamento de Ahuachapán": "Ahuachapán",
  "Departamento de Cabañas": "Cabañas",
  "Departamento de Chalatenango": "Chalatenango",
  "Departamento de Cuscatlán": "Cuscatlán",
  "La Libertad": "La Libertad",
  "Departamento de La Paz": "La Paz",
  "Departamento de La Unión": "La Unión",
  "Departamento de Morazán": "Morazán",
  "Departamento de San Miguel": "San Miguel",
  "Departamento de San Salvador": "San Salvador",
  "San Vicente": "San Vicente",
  "Departamento de Santa Ana": "Santa Ana",
  "Departamento de Sonsonate": "Sonsonate",
  "Departamento de Usulután": "Usulután",
};

// PRY names are ALL CAPS in the source. Title-case + add accents.
const PRY_NAMES = {
  "ASUNCION": "Asunción",
  "CONCEPCION": "Concepción",
  "SAN PEDRO": "San Pedro",
  "CORDILLERA": "Cordillera",
  "GUAIRA": "Guairá",
  "CAAGUAZU": "Caaguazú",
  "CAAZAPA": "Caazapá",
  "ITAPUA": "Itapúa",
  "MISIONES": "Misiones",
  "PARAGUARI": "Paraguarí",
  "ALTO PARANA": "Alto Paraná",
  "CENTRAL": "Central",
  "ÑEEMBUCU": "Ñeembucú",
  "AMAMBAY": "Amambay",
  "CANINDEYU": "Canindeyú",
  "PRESIDENTE HAYES": "Presidente Hayes",
  "BOQUERON": "Boquerón",
  "ALTO PARAGUAY": "Alto Paraguay",
};

// Code overrides per ISO3 keyed by cleaned name. Used when the source's
// shapeISO is wrong (e.g., Mexico CDMX coded as MX-MEX, Ecuador Cotopaxi
// coded as EC-H). Values are the canonical ISO 3166-2 short.
const CODE_OVERRIDES = {
  MEX: { "Ciudad de México": "CMX" },
  ECU: { "Cotopaxi": "X" },
};

// Upstream typo / accent fixes per ISO3. Applied to the cleaned name.
const UPSTREAM_FIXES = {
  ARG: { "La Roja": "La Rioja" },
  GUY: { "Barina-Waini": "Barima-Waini" },
  COL: {
    "Archipiélago de San Andrés, Providencia y Santa Catalina": "San Andrés y Providencia",
    "Bogota Capital District": "Bogotá D.C.",
    "Bogotá Distrito Capital": "Bogotá D.C.",
  },
  CUB: { "Havana": "La Habana", "Isle of Youth": "Isla de la Juventud" },
  DOM: {
    "El Seybo": "El Seibo",
    "Hermanas": "Hermanas Mirabal",
    "La Estrelleta": "Elías Piña",
  },
  HND: { "Bay Islands": "Islas de la Bahía" },
  ECU: { "Sucumbios": "Sucumbíos", "Manabi": "Manabí" },
  HTI: {
    "Artibonite Department": "Artibonito",
    "Centre Department": "Centro",
    "la Grande-Anse": "Grand'Anse",
    "Nord": "Norte",
    "Nord-Est Department": "Noreste",
    "Nord-Ouest Department": "Noroeste",
    "Ouest": "Oeste",
    "Sud Department": "Sur",
    "Sud-Est": "Sureste",
    "Nippes Department": "Nippes",
  },
  NIC: {
    "Matagalpa (Departemento)": "Matagalpa",
    "North Carribean Coast Autonomous Region": "Costa Caribe Norte",
    "South Atlantic Autonomous Region": "Costa Caribe Sur",
  },
  PAN: { "Colón Province": "Colón" },
  BRA: {
    "Amapa": "Amapá",
    "Ceara": "Ceará",
    "Espirito Santo": "Espírito Santo",
    "Goias": "Goiás",
    "Maranhao": "Maranhão",
    "Para": "Pará",
    "Paraiba": "Paraíba",
    "Parana": "Paraná",
    "Piaui": "Piauí",
    "Rio de Jeneiro": "Rio de Janeiro",
    "Rio Granda do Norte": "Rio Grande do Norte",
    "Rondonia": "Rondônia",
    "Sao Paulo": "São Paulo",
  },
  MEX: {
    "Mexico": "México",
    "Michoacan de Ocampo": "Michoacán",
    "Nuevo Leon": "Nuevo León",
    "Queretaro de Arteaga": "Querétaro",
    "San Luis Potosi": "San Luis Potosí",
    "Veracruz de Ignacio de la Llave": "Veracruz",
    "Yucatan": "Yucatán",
    "Distrito Federal": "Ciudad de México",
    "Coahuila de Zaragoza": "Coahuila",
  },
};

// CRI source names have "Provincia X" prefix; strip for display.
const STRIP_PREFIXES = [
  "Provincia de ",
  "Provincia ",
  "Departamento de ",
  "Département de l'",
  "Département du ",
  "Département de ",
];

function fixDoubleUtf8(s) {
  // Recovers proper UTF-8 from text that was encoded UTF-8, then re-decoded
  // as Latin-1 and re-encoded as UTF-8 (classic mojibake).
  if (!s.includes("Ã")) return s;
  try {
    return Buffer.from(s, "latin1").toString("utf8");
  } catch { return s; }
}

function ringBboxCentroid(coords) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of coords) {
    if (x < minX) minX = x; if (y < minY) minY = y;
    if (x > maxX) maxX = x; if (y > maxY) maxY = y;
  }
  return [(minX + maxX) / 2, (minY + maxY) / 2];
}

function ringArea(coords) {
  let s = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    s += coords[i][0] * coords[i + 1][1] - coords[i + 1][0] * coords[i][1];
  }
  return Math.abs(s / 2);
}

function geometryCentroid(geom) {
  let bestArea = -1, bestRing = null;
  if (geom.type === "Polygon") {
    for (const ring of geom.coordinates) {
      const a = ringArea(ring);
      if (a > bestArea) { bestArea = a; bestRing = ring; }
    }
  } else if (geom.type === "MultiPolygon") {
    for (const poly of geom.coordinates) {
      for (const ring of poly) {
        const a = ringArea(ring);
        if (a > bestArea) { bestArea = a; bestRing = ring; }
      }
    }
  }
  return bestRing ? ringBboxCentroid(bestRing) : [0, 0];
}

function shortCode(shapeISO, name) {
  if (shapeISO && shapeISO.includes("-")) {
    return shapeISO.split("-")[1].replace(/\*/g, "");
  }
  return name.replace(/[^A-Za-zÀ-ÿ]/g, "").slice(0, 3).toUpperCase();
}

function cleanName(iso3, rawName) {
  let n = fixDoubleUtf8(rawName);
  if (iso3 === "CHL" && CHL_NAMES[n]) return CHL_NAMES[n];
  if (iso3 === "SLV" && SLV_NAMES[n]) return SLV_NAMES[n];
  if (iso3 === "PRY" && PRY_NAMES[n]) return PRY_NAMES[n];
  for (const p of STRIP_PREFIXES) {
    if (n.startsWith(p)) { n = n.slice(p.length); break; }
  }
  const fixes = UPSTREAM_FIXES[iso3];
  if (fixes && fixes[n]) return fixes[n];
  return n;
}

function resolveCode(iso3, shapeISO, rawName, cleanedName) {
  const fixedRaw = fixDoubleUtf8(rawName);
  const override = CODE_OVERRIDES[iso3]?.[cleanedName];
  if (override) return override;
  if (iso3 === "CHL") return CHL_CODES[fixedRaw] ?? shortCode(shapeISO, cleanedName);
  if (iso3 === "SLV") return SLV_CODES[fixedRaw] ?? shortCode(shapeISO, cleanedName);
  return shortCode(shapeISO, cleanedName);
}

// Supplemental units missing from upstream geoBoundaries data.
// Entre Ríos is a real Argentine province absent from gb_adm1_ARG.geojson.
const SUPPLEMENTAL = {
  ARG: [
    { code: "E", name: "Entre Ríos", centroid: [-59.20, -32.06] },
  ],
};

const files = readdirSync(RAW_DIR).filter((f) => /^gb_adm1_[A-Z]{3}\.geojson$/.test(f));
const out = {};

for (const f of files) {
  const iso3 = f.match(/gb_adm1_([A-Z]{3})\.geojson/)[1];
  const gj = JSON.parse(readFileSync(join(RAW_DIR, f), "utf8"));
  const units = [];
  for (const feat of gj.features) {
    const p = feat.properties || {};
    const name = cleanName(iso3, p.shapeName);
    const code = resolveCode(iso3, p.shapeISO, p.shapeName, name);
    const [lon, lat] = geometryCentroid(feat.geometry);
    units.push({
      code,
      name,
      centroid: [Number(lon.toFixed(2)), Number(lat.toFixed(2))],
    });
  }
  if (SUPPLEMENTAL[iso3]) units.push(...SUPPLEMENTAL[iso3]);
  units.sort((a, b) => a.name.localeCompare(b.name, "es"));
  out[iso3] = units;
}

writeFileSync(OUT, JSON.stringify(out, null, 2));
const totals = Object.entries(out).map(([k, v]) => `${k}=${v.length}`).join(" ");
console.log(`Wrote ${OUT}`);
console.log(`Counts: ${totals}`);
console.log(`Total ADM1 features: ${Object.values(out).reduce((s, v) => s + v.length, 0)}`);
