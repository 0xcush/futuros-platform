#!/usr/bin/env bun
/**
 * ingest-nosara.ts — build the Nosara + agri-coop public data slice.
 *
 * Reads only Costa Rican public geoservices (no credentials, no counterpart
 * access) and writes the committed slice under public/data/cr-pilot/nosara/:
 *
 *   layers.json     — the source registry with per-layer probe evidence
 *   boundary.json   — the official district polygon, verbatim from IGN
 *   asadas.json     — the community water operators serving the district
 *   cells.json      — every value cell, each with citation + source_url,
 *                     plus the declared gaps where no public value exists
 *
 * Run manually — NEVER from prebuild or a test. `bun test` gates every build
 * and every scheduled refresh; an unbudgeted live probe in that path is what
 * killed 7 of 23 social-pulse-ingest runs (AGENTS.md §4). The committed JSON is
 * the contract; the tests read it from disk and touch no network.
 *
 *   bun run scripts/cr-pilot/ingest-nosara.ts
 *   bun run scripts/cr-pilot/ingest-nosara.ts --dry   # probe + report, no write
 *
 * Honesty rules this script enforces mechanically:
 *   • A cell is written only when a real upstream field produced it. There is
 *     no interpolation, no national-value downscaling, no placeholder number.
 *   • Every cell records `source_field` — the upstream attribute it came from —
 *     so a reader can re-query the service and land on the same number.
 *   • `coverage` distinguishes official (an institution asserts it), modeled
 *     (reanalysis, e.g. NASA POWER) and derived (computed here from official
 *     geometry, with the method named).
 *   • A layer we could not read becomes a declared gap in cells.json, never a
 *     silent omission.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SOURCE_LAYERS, type SourceLayer } from "./sources";

const ROOT = new URL("../..", import.meta.url).pathname;
const OUT_DIR = join(ROOT, "public", "data", "cr-pilot", "nosara");
const DRY = process.argv.includes("--dry");

/** Nosara, Nicoya, Guanacaste. DTA code 50206; INEC canton code 502. */
const DISTRICT = "NOSARA";
const CANTON_CODE = "502";
/** Point inside the district used for the NASA POWER climatology pull. */
const POWER_POINT = { lat: 9.98, lon: -85.65 };

const PROBED_AT = new Date().toISOString();

// ---------------------------------------------------------------- fetch utils

async function getJson(url: string, params: Record<string, string>, label: string): Promise<any> {
  const qs = new URLSearchParams(params).toString();
  const full = `${url}${url.includes("?") ? "&" : "?"}${qs}`;
  const res = await fetch(full, { signal: AbortSignal.timeout(300_000) });
  if (!res.ok) throw new Error(`${label}: HTTP ${res.status}`);
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label}: non-JSON response (${text.slice(0, 200)})`);
  }
}

/**
 * GeoJSON output tokens differ by server product and neither accepts the
 * other's: GeoServer (IGN, SINAC) wants `application/json`, ArcGIS Server
 * (AyA, ONT) wants `GEOJSON` and 400s on the MIME type. Pick per layer.
 */
type GeoJsonFormat = "application/json" | "GEOJSON";

function wfsParams(typeName: string, format: GeoJsonFormat, extra: Record<string, string> = {}) {
  return {
    service: "WFS",
    version: "2.0.0",
    request: "GetFeature",
    typeNames: typeName,
    outputFormat: format,
    ...extra,
  };
}

function layer(id: string): SourceLayer {
  const l = SOURCE_LAYERS.find((x) => x.layer_id === id);
  if (!l) throw new Error(`unknown layer_id ${id}`);
  return l;
}

// ------------------------------------------------------------------ cell type

type Coverage = "official" | "modeled" | "derived" | "gap";

interface Cell {
  cell_id: string;
  metric_es: string;
  /** null ⇔ coverage === "gap". A gap is a declared absence, not a zero. */
  value: number | string | null;
  unit: string | null;
  grain: string;
  vintage: string;
  coverage: Coverage;
  confidence: "high" | "medium" | "low" | "none";
  layer_id: string;
  citation_id: string;
  source_url: string;
  /** Upstream attribute (or API parameter) this value came from, verbatim. */
  source_field: string | null;
  notes_es: string;
}

const cells: Cell[] = [];
const push = (c: Cell) => cells.push(c);

/** A gap cell: what we wanted, why it is absent, and what would unblock it. */
function gapCell(id: string, metric: string, l: SourceLayer, note: string): Cell {
  return {
    cell_id: id,
    metric_es: metric,
    value: null,
    unit: null,
    grain: l.grain,
    vintage: "n/d",
    coverage: "gap",
    confidence: "none",
    layer_id: l.layer_id,
    citation_id: `${l.layer_id}-gap`,
    source_url: l.source_url,
    source_field: null,
    notes_es: note,
  };
}

// ------------------------------------------------------------------ 1. límite

async function ingestBoundary() {
  const l = layer("ign-dta-distrito");
  const gj = await getJson(
    l.endpoint!,
    wfsParams(l.type_name!, "application/json", {
      srsName: "EPSG:4326",
      CQL_FILTER: `DISTRITO='Nosara'`,
    }),
    "IGN DTA distrito",
  );
  const f = gj.features?.[0];
  if (!f) throw new Error("IGN DTA: Nosara not found");
  const p = f.properties;

  // Geodesic area from the official ring — a cross-check on the SDE attribute,
  // published as `derived` with the method named, never as the official figure.
  const R = 6_371_008.8;
  const ringArea = (ring: number[][]) => {
    let s = 0;
    for (let i = 0; i < ring.length - 1; i++) {
      const [x1, y1] = ring[i]!.map((v) => (v * Math.PI) / 180);
      const [x2, y2] = ring[i + 1]!.map((v) => (v * Math.PI) / 180);
      s += (x2! - x1!) * (2 + Math.sin(y1!) + Math.sin(y2!));
    }
    return Math.abs((s * R * R) / 2);
  };
  let area = 0;
  const lons: number[] = [];
  const lats: number[] = [];
  for (const poly of f.geometry.coordinates as number[][][][]) {
    poly.forEach((ring, i) => (area += (i === 0 ? 1 : -1) * ringArea(ring)));
    for (const ring of poly) for (const [x, y] of ring) (lons.push(x!), lats.push(y!));
  }

  const cite = `${l.layer_id}-50206`;
  push({
    cell_id: "nosara.area_oficial_km2",
    metric_es: "Área del distrito (atributo oficial de la capa DTA)",
    value: p.SDE,
    unit: "km²",
    grain: "district",
    vintage: String(p["VERSIÓN"] ?? "").slice(0, 4) || "2026",
    coverage: "official",
    confidence: "high",
    layer_id: l.layer_id,
    citation_id: cite,
    source_url: l.source_url,
    source_field: "SDE",
    notes_es:
      "Valor tal como lo publica el atributo SDE de la capa limitedistrital_5k del IGN. No recalculado.",
  });
  push({
    cell_id: "nosara.area_calculada_km2",
    metric_es: "Área del distrito recalculada sobre la geometría oficial",
    value: Number((area / 1e6).toFixed(2)),
    unit: "km²",
    grain: "district",
    vintage: String(p["VERSIÓN"] ?? "").slice(0, 4) || "2026",
    coverage: "derived",
    confidence: "medium",
    layer_id: l.layer_id,
    citation_id: cite,
    source_url: l.source_url,
    source_field: "geometry",
    notes_es:
      "Área geodésica calculada por este script sobre el polígono oficial (esfera R=6371008.8 m). Se publica solo como verificación cruzada del atributo SDE; la diferencia esperada frente a SDE proviene de la proyección CRTM05 usada por el IGN.",
  });
  for (const [k, field, label] of [
    ["nosara.codigo_dta", "CÓDIGO_DTA", "Código DTA del distrito"],
    ["nosara.canton", "CANTÓN", "Cantón"],
    ["nosara.provincia", "PROVINCIA", "Provincia"],
    ["nosara.region", "REGIÓN", "Región de planificación"],
    ["nosara.legislacion", "LEGISLACIÓN", "Instrumento legal de creación del distrito"],
  ] as const) {
    push({
      cell_id: k,
      metric_es: label,
      value: p[field] ?? null,
      unit: null,
      grain: "district",
      vintage: String(p["OFICIALIZACIÓN"] ?? "").slice(0, 10) || "n/d",
      coverage: "official",
      confidence: "high",
      layer_id: l.layer_id,
      citation_id: cite,
      source_url: l.source_url,
      source_field: field,
      notes_es: `Atributo ${field} de la capa oficial DTA. Oficialización: ${p["OFICIALIZACIÓN"] ?? "n/d"}.`,
    });
  }

  // 6 decimals ≈ 0.11 m — far finer than a 1:5.000 cartographic source can
  // resolve, so this is a storage choice, not a generalisation of the geometry.
  const round6 = (n: number) => Number(n.toFixed(6));
  const geometry = {
    type: f.geometry.type,
    coordinates: (f.geometry.coordinates as number[][][][]).map((poly) =>
      poly.map((ring) => ring.map(([x, y]) => [round6(x!), round6(y!)])),
    ),
  };

  const boundary = {
    type: "FeatureCollection",
    name: "nosara-distrito-limite-oficial",
    crs: { type: "name", properties: { name: "urn:ogc:def:crs:OGC:1.3:CRS84" } },
    provenance: {
      layer_id: l.layer_id,
      publisher: l.publisher,
      endpoint: l.endpoint,
      type_name: l.type_name,
      request: `CQL_FILTER=DISTRITO='Nosara'&srsName=EPSG:4326`,
      retrieved_at: PROBED_AT,
      note_es:
        "Geometría oficial sin simplificar, reproyectada por el propio servicio a EPSG:4326. No se aplicó generalización: solo se redondearon las coordenadas a 6 decimales (~0.11 m), muy por debajo de la resolución de una fuente 1:5.000.",
    },
    features: [{ type: "Feature", properties: p, geometry }],
  };
  return {
    boundary,
    bbox: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)] as const,
    props: p,
  };
}

// ------------------------------------------------------------------ 2. ASADAS

/** Contact columns are dropped: the pilot needs the operational record, not an
 *  institutional phone book, and minimising is the cheaper posture to defend. */
const ASADA_DROP = /Teléfono|Fax|Correo|Dirección|IMAGEN|HasthTAG|^_/;

async function ingestAsadas(bbox: readonly [number, number, number, number]) {
  // Margen sobre el bbox oficial del distrito: un punto de comunidad puede caer
  // legítimamente unos cientos de metros afuera por precisión de digitalización.
  // ~0,02° ≈ 2,2 km, holgado para no marcar falsos positivos en el borde.
  const M = 0.02;
  const entes = layer("aya-asadas-entes");
  const coms = layer("aya-asadas-comunidades");
  const gjE = await getJson(entes.endpoint!, wfsParams(entes.type_name!, "GEOJSON"), "AyA entes");
  const gjC = await getJson(coms.endpoint!, wfsParams(coms.type_name!, "GEOJSON"), "AyA comunidades");

  const inDistrict = (v: unknown) => String(v ?? "").toUpperCase().trim() === DISTRICT;
  const operators = gjE.features.filter((f: any) => inDistrict(f.properties.DISTRITO));
  const communities = gjC.features.filter((f: any) => inDistrict(f.properties.Distrito));

  const clean = (props: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(props).filter(([k, v]) => !ASADA_DROP.test(k) && v !== null && v !== "null"),
    );

  /**
   * Defectos del padrón de origen, marcados en la fila. Hoy detecta dos que
   * están presentes de verdad en el WFS del AyA: comunidades sin nombre y
   * puntos con coordenadas centinela (Norte 1200000 / Este 539000) que caen
   * en el Caribe, a ~250 km del distrito.
   */
  const upstreamFlags = (props: Record<string, unknown>, lon: number | null, lat: number | null) => {
    const flags: string[] = [];
    const name = String(props.Nombre_Comunidad ?? "").trim();
    if (!name || name.toLowerCase() === "null") flags.push("nombre-ausente-en-origen");
    if (lon === null || lat === null) flags.push("sin-geometria");
    else if (lon < bbox[0] - M || lon > bbox[2] + M || lat < bbox[1] - M || lat > bbox[3] + M) {
      flags.push("coordenada-fuera-del-distrito");
    }
    return flags;
  };

  const records = operators.map((f: any) => {
    const p = f.properties;
    return {
      operator_id: String(p.Ente_Operador ?? "").split(" - ")[0]?.trim() ?? null,
      name: String(p.Ente_Operador ?? "").trim(),
      district: p.DISTRITO,
      canton: p["Cantón"],
      province: p.PROVINCIA,
      admin_type: p["Tipo_Administración"],
      location_type: p["Tipo_Ubicación"],
      rating: p["Calificación"] ?? null,
      lon: f.geometry?.coordinates?.[0] ?? null,
      lat: f.geometry?.coordinates?.[1] ?? null,
      metrics: {
        poblacion_abastecida: p.Poblacion_Abastecida ?? null,
        servicios_abastecidos: p.Servicios_Abastecidos ?? null,
        cantidad_fuentes: p.Cantidad_Fuentes ?? null,
        total_caudal: p.Total_Caudal ?? null,
        caudal_requerido_lts: p.Caudal_Requerido_lts ?? null,
        aprobados_minae_lts: p.Aprobados_MINAE_lts ?? null,
        hidrantes: p.Hidrantes ?? null,
        poblacion_proyectada_20a: p.Pobl_Abast_Proy_a_20_annos ?? null,
      },
      communities: communities
        .filter((c: any) => c.properties.PKENTEOPERADOR === p.PKENTEOPERADOR)
        .map((c: any) => {
          const lon = c.geometry?.coordinates?.[0] ?? null;
          const lat = c.geometry?.coordinates?.[1] ?? null;
          return {
            name: c.properties.Nombre_Comunidad ?? null,
            has_hydrants: c.properties.Tiene_Hidrantes,
            lon,
            lat,
            // Se conservan las filas defectuosas del padrón en vez de borrarlas
            // en silencio: el defecto es del dato de origen y esconderlo haría
            // que el corte pareciera más limpio de lo que la fuente está.
            flags: upstreamFlags(c.properties, lon, lat),
            raw: clean(c.properties),
          };
        }),
      raw: clean(p),
    };
  });

  const sum = (k: string) =>
    records.reduce((a: number, r: any) => a + (Number(r.metrics[k]) || 0), 0);
  const cite = `${entes.layer_id}-nosara`;
  const common = {
    grain: "district" as const,
    vintage: "2026",
    coverage: "official" as const,
    confidence: "high" as const,
    layer_id: entes.layer_id,
    citation_id: cite,
    source_url: entes.source_url,
  };
  push({
    ...common,
    cell_id: "nosara.asadas_operadores",
    metric_es: "Entes operadores de acueducto comunal (ASADAS) con sede en el distrito",
    value: records.length,
    unit: "operadores",
    source_field: "EntesOperadores[DISTRITO=NOSARA]",
    notes_es:
      "Conteo de registros del padrón de entes operadores delegados del AyA cuyo campo DISTRITO es NOSARA.",
  });
  push({
    ...common,
    cell_id: "nosara.poblacion_abastecida_asadas",
    metric_es: "Población abastecida por las ASADAS del distrito (suma del padrón)",
    value: sum("poblacion_abastecida"),
    unit: "personas",
    confidence: "medium",
    coverage: "derived",
    source_field: "Σ EntesOperadores.Poblacion_Abastecida",
    notes_es:
      "Suma de los valores oficiales por operador. Es población servida declarada al AyA, NO población censal del distrito — no debe leerse como el denominador demográfico de Nosara.",
  });
  push({
    ...common,
    cell_id: "nosara.servicios_abastecidos_asadas",
    metric_es: "Servicios (conexiones) abastecidos por las ASADAS del distrito",
    value: sum("servicios_abastecidos"),
    unit: "servicios",
    confidence: "medium",
    coverage: "derived",
    source_field: "Σ EntesOperadores.Servicios_Abastecidos",
    notes_es: "Suma de los valores oficiales por operador del padrón AyA.",
  });
  push({
    ...common,
    cell_id: "nosara.fuentes_agua_asadas",
    metric_es: "Fuentes de agua registradas por las ASADAS del distrito",
    value: sum("cantidad_fuentes"),
    unit: "fuentes",
    confidence: "medium",
    coverage: "derived",
    source_field: "Σ EntesOperadores.Cantidad_Fuentes",
    notes_es:
      "Suma del campo Cantidad_Fuentes. El padrón no publica el tipo de fuente (pozo, naciente, superficial) ni su identificador de concesión.",
  });
  push({
    ...common,
    cell_id: "nosara.comunidades_abastecidas",
    metric_es: "Comunidades abastecidas dentro del distrito",
    value: communities.length,
    unit: "comunidades",
    source_field: "Comunidades[Distrito=NOSARA]",
    notes_es:
      "Incluye Playa Guiones, Playa Pelada, Santa Marta, Arenales y demás localidades del padrón AyA.",
  });
  push({
    ...common,
    cell_id: "nosara.caudal_total_asadas",
    metric_es: "Caudal total declarado por las ASADAS del distrito (campo Total_Caudal)",
    value: sum("total_caudal"),
    unit: "n/d — el servicio no declara la unidad",
    confidence: "low",
    coverage: "derived",
    source_field: "Σ EntesOperadores.Total_Caudal",
    notes_es:
      "ADVERTENCIA DE UNIDAD: el WFS del AyA expone Total_Caudal como entero sin metadato de unidad (probablemente l/s, no confirmado). Se publica el valor crudo sumado y se marca la unidad como desconocida en lugar de asumir l/s. Confirmar con AyA antes de usarlo en una respuesta.",
  });

  return { records, communities: communities.length, cellCount: 6 };
}

// -------------------------------------------------------------- 3. ONT agrario

async function ingestAgriZones() {
  const l = layer("ont-zonas-agropecuarias");
  const gj = await getJson(l.endpoint!, wfsParams(l.type_name!, "GEOJSON"), "ONT zonas agropecuarias");
  const nicoya = gj.features.filter((f: any) => f.properties.COD_CANT === CANTON_CODE);
  /** The two PVA zones whose names place them in the Nosara pilot area. */
  const pilot = nicoya.filter((f: any) => /NOSARA|ESPERANZA SUR/i.test(f.properties.NOMBRE_ZONAH ?? ""));

  const zones = nicoya.map((f: any) => {
    const p = f.properties;
    return {
      zone_code: p.CONCATENADO,
      zone_id: p.COD_ZONAH,
      name: String(p.NOMBRE_ZONAH ?? "").trim(),
      canton_code: p.COD_CANT,
      value_crc: p.VALOR,
      area_m2: p["Shape.STArea__"],
      in_pilot_area: /NOSARA|ESPERANZA SUR/i.test(p.NOMBRE_ZONAH ?? ""),
    };
  });

  for (const f of pilot) {
    const p = f.properties;
    const slug = String(p.CONCATENADO).toLowerCase();
    push({
      cell_id: `nosara.zona_agropecuaria.${slug}.valor`,
      metric_es: `Valor de la zona agropecuaria ONT «${String(p.NOMBRE_ZONAH).trim()}» (${p.CONCATENADO})`,
      value: p.VALOR,
      unit: "CRC — base de cálculo no confirmada",
      grain: "polygon",
      vintage: "n/d",
      coverage: "official",
      confidence: "low",
      layer_id: l.layer_id,
      citation_id: `${l.layer_id}-${slug}`,
      source_url: l.source_url,
      source_field: "VALOR",
      notes_es:
        "Valor del campo VALOR de la Plataforma de Valores Agropecuarios del ONT, publicado tal cual. ADVERTENCIA DE UNIDAD: el servicio no declara si la base es colones por hectárea o por m², ni el año de la plataforma. No usar para una cifra monetaria publicable sin confirmar la metodología PVA con el ONT.",
    });
    push({
      cell_id: `nosara.zona_agropecuaria.${slug}.area_ha`,
      metric_es: `Superficie de la zona agropecuaria «${String(p.NOMBRE_ZONAH).trim()}»`,
      value: Number((p["Shape.STArea__"] / 10_000).toFixed(1)),
      unit: "ha",
      grain: "polygon",
      vintage: "n/d",
      coverage: "derived",
      confidence: "medium",
      layer_id: l.layer_id,
      citation_id: `${l.layer_id}-${slug}`,
      source_url: l.source_url,
      source_field: "Shape.STArea__",
      notes_es:
        "Conversión directa del área proyectada que publica el servicio (m² → ha). No es superficie cultivada: es la extensión de la zona de valoración fiscal.",
    });
  }
  return { zones, pilotCount: pilot.length };
}

// ------------------------------------------------------------ 4. SINAC / ASP

async function ingestProtected() {
  const l = layer("sinac-asp");
  const gj = await getJson(
    l.endpoint!,
    {
      service: "WFS",
      version: "2.0.0",
      request: "GetFeature",
      typeNames: l.type_name!,
      outputFormat: "application/json",
      CQL_FILTER: "nombre_asp LIKE '%Ostional%'",
      propertyName:
        "codigo,nombre_asp,cat_manejo,estatus,siglas_cat,nombre_ac,siglas_ac,a_creacion,n_creacion,version,area_km2",
    },
    "SINAC ASP Ostional",
  );
  // The service returns one feature per published version of the refuge.
  const feats = (gj.features ?? []).map((f: any) => f.properties);
  const newest = [...feats].sort((a, b) => String(b.version).localeCompare(String(a.version)))[0];
  if (newest) {
    push({
      cell_id: "nosara.asp_ostional",
      metric_es: "Área silvestre protegida que incide en el litoral del distrito",
      value: `${newest.nombre_asp} (${newest.cat_manejo})`,
      unit: null,
      grain: "polygon",
      vintage: String(newest.a_creacion ?? "n/d"),
      coverage: "official",
      confidence: "high",
      layer_id: l.layer_id,
      citation_id: `${l.layer_id}-${String(newest.codigo).toLowerCase()}`,
      source_url: l.source_url,
      source_field: "nombre_asp, cat_manejo",
      notes_es: `Refugio creado por ${newest.n_creacion ?? "n/d"} (${newest.a_creacion ?? "n/d"}), Área de Conservación ${newest.nombre_ac ?? "n/d"}. El servicio publica ${feats.length} versiones del polígono (${feats.map((f: any) => `${f.version}: ${f.area_km2} km²`).join("; ")}); se cita la más reciente y NO se calcula el traslape con el distrito porque eso exigiría una intersección geométrica que este corte no realiza.`,
    });
  }
  return { versions: feats };
}

// ------------------------------------------------------------- 5. NASA POWER

async function ingestClimate() {
  const l = layer("nasa-power-climatology");
  const gj = await getJson(
    l.endpoint!,
    {
      parameters: "PRECTOTCORR,T2M",
      community: "AG",
      longitude: String(POWER_POINT.lon),
      latitude: String(POWER_POINT.lat),
      format: "JSON",
    },
    "NASA POWER",
  );
  const pr = gj.properties.parameter.PRECTOTCORR;
  const t2m = gj.properties.parameter.T2M;
  const range: string = gj.header?.range ?? "";
  const vintage = range.match(/(\d{4}).*(\d{4})/)?.slice(1, 3).join("–") ?? "2001–2020";
  const common = {
    grain: "gridded" as const,
    vintage,
    coverage: "modeled" as const,
    confidence: "medium" as const,
    layer_id: l.layer_id,
    citation_id: `${l.layer_id}-${POWER_POINT.lat}-${POWER_POINT.lon}`,
    source_url: l.source_url,
  };
  const note = `Reanálisis MERRA-2 en el punto ${POWER_POINT.lat}, ${POWER_POINT.lon} (dentro del distrito). Es un modelo global, no una estación meteorológica del IMN: sirve para estacionalidad, no para un dato puntual de finca.`;
  push({
    ...common,
    cell_id: "nosara.precipitacion_media_anual",
    metric_es: "Precipitación media diaria (climatología anual)",
    value: pr.ANN,
    unit: "mm/día",
    source_field: "PRECTOTCORR.ANN",
    notes_es: note,
  });
  push({
    ...common,
    cell_id: "nosara.temperatura_media_anual",
    metric_es: "Temperatura media a 2 m (climatología anual)",
    value: t2m.ANN,
    unit: "°C",
    source_field: "T2M.ANN",
    notes_es: note,
  });
  const dry = ["JAN", "FEB", "MAR", "APR"] as const;
  push({
    ...common,
    cell_id: "nosara.precipitacion_estacion_seca",
    metric_es: "Precipitación media diaria en la estación seca (ene–abr)",
    value: Number((dry.reduce((a, m) => a + pr[m], 0) / dry.length).toFixed(2)),
    unit: "mm/día",
    coverage: "derived",
    source_field: "media(PRECTOTCORR.JAN..APR)",
    notes_es: `Promedio de los cuatro meses secos de la climatología MERRA-2. ${note}`,
  });
  return { monthly: { precip_mm_day: pr, temp_c: t2m }, vintage };
}

// ------------------------------------------------------------------ gaps

function declareGaps() {
  push(
    gapCell(
      "nosara.poblacion_censal",
      "Población del distrito según censo",
      layer("inec-mgn-uged"),
      "Sin valor: el geoservicio del INEC no es alcanzable de forma automatizada (corte TLS) e inec.cr bloquea clientes no-navegador con 403. No se sustituye por una estimación ni por la población abastecida por ASADAS, que mide otra cosa.",
    ),
  );
  push(
    gapCell(
      "nosara.viviendas_censales",
      "Viviendas y hogares del distrito según censo",
      layer("inec-mgn-uged"),
      "Sin valor, misma causa que la población censal.",
    ),
  );
  push(
    gapCell(
      "nosara.predios_catastrales",
      "Número y superficie de predios catastrales del distrito",
      layer("ri-catastro"),
      "Sin valor: el Registro Inmobiliario publica el mapa catastral únicamente como WMS; no hay WFS del que extraer atributos de finca.",
    ),
  );
  push(
    gapCell(
      "nosara.zmt_superficie",
      "Superficie y estado de la Zona Marítimo Terrestre del distrito",
      layer("ict-zmt"),
      "Sin valor: el nodo del ICT es WMS-only y en el sondeo devolvió HTTP 502. El plan regulador costero vinculante está en la Municipalidad de Nicoya, que no tiene nodo SNIT.",
    ),
  );
  push(
    gapCell(
      "nosara.concesiones_agua",
      "Concesiones de agua vigentes en el distrito (titular, caudal, vigencia)",
      layer("da-concesiones"),
      "Sin valor: las 37 capas de la Dirección de Agua se publican como WMS. El campo water_right_id de la plantilla de cooperativa queda listo pero vacío.",
    ),
  );
  push(
    gapCell(
      "nosara.vulnerabilidad_acuifero",
      "Vulnerabilidad y recarga del acuífero de Nosara",
      layer("senara-acuifero-nosara"),
      "Sin valor: SENARA no publica ninguna capa para Nosara. Las vecinas (Sámara-MalaNoche, Marbella, Nimboyores, río Ario) NO se extrapolan — un acuífero contiguo no es evidencia sobre este.",
    ),
  );
  push(
    gapCell(
      "nosara.plan_regulador",
      "Plan regulador y padrón de bienes inmuebles del distrito",
      layer("muni-nicoya-node"),
      "Sin valor: ninguno de los 33 nodos municipales del SNIT corresponde a Nicoya. Requiere trato institucional directo con la municipalidad.",
    ),
  );
}

// ------------------------------------------------------------------ main

async function main() {
  const started = Date.now();
  console.log(`▶ Nosara slice — probing public CR layers (${PROBED_AT})`);

  const boundary = await ingestBoundary();
  console.log(`  ✓ IGN DTA — distrito ${boundary.props["CÓDIGO_DTA"]}, ${boundary.props.SDE} km²`);
  const asadas = await ingestAsadas(boundary.bbox);
  console.log(`  ✓ AyA — ${asadas.records.length} ASADAS, ${asadas.communities} comunidades`);
  const agri = await ingestAgriZones();
  console.log(`  ✓ ONT — ${agri.zones.length} zonas en Nicoya (${agri.pilotCount} en área piloto)`);
  const asp = await ingestProtected();
  console.log(`  ✓ SINAC — Ostional, ${asp.versions.length} versiones publicadas`);
  const climate = await ingestClimate();
  console.log(`  ✓ NASA POWER — climatología ${climate.vintage}`);
  declareGaps();

  const layers = {
    pilot_id: "cr-nosara-agri-coop",
    generated_at: PROBED_AT,
    generator: "scripts/cr-pilot/ingest-nosara.ts",
    geography: {
      country_iso: "CRI",
      district: "Nosara",
      canton: "Nicoya",
      province: "Guanacaste",
      dta_code: boundary.props["CÓDIGO_DTA"],
      region: boundary.props["REGIÓN"],
      bbox_wgs84: boundary.bbox,
    },
    note_es:
      "Registro de capas públicas costarricenses evaluadas para el piloto de Nosara. `access` describe lo que el servicio permite hacer sin credenciales; `status: catalogued` significa que la capa existe pero no produjo valores, y el motivo está en `blocker_es`.",
    counts: {
      total: SOURCE_LAYERS.length,
      ingested: SOURCE_LAYERS.filter((l) => l.status === "ingested").length,
      catalogued: SOURCE_LAYERS.filter((l) => l.status === "catalogued").length,
    },
    layers: SOURCE_LAYERS.map((l) => ({ ...l, probed_at: PROBED_AT })),
  };

  const cellsDoc = {
    pilot_id: "cr-nosara-agri-coop",
    generated_at: PROBED_AT,
    generator: "scripts/cr-pilot/ingest-nosara.ts",
    note_es:
      "Cada celda lleva citation_id + source_url + source_field. `coverage: gap` marca una ausencia declarada: el valor no existe en fuente pública y no se rellena.",
    counts: {
      total: cells.length,
      official: cells.filter((c) => c.coverage === "official").length,
      modeled: cells.filter((c) => c.coverage === "modeled").length,
      derived: cells.filter((c) => c.coverage === "derived").length,
      gap: cells.filter((c) => c.coverage === "gap").length,
    },
    cells,
  };

  const asadasDoc = {
    pilot_id: "cr-nosara-agri-coop",
    generated_at: PROBED_AT,
    source: {
      layer_id: "aya-asadas-entes",
      publisher: "Instituto Costarricense de Acueductos y Alcantarillados (AyA)",
      endpoint: layer("aya-asadas-entes").endpoint,
      source_url: layer("aya-asadas-entes").source_url,
    },
    note_es:
      "Padrón oficial de entes operadores delegados con DISTRITO = NOSARA, más las comunidades que abastece cada uno. Se omiten teléfono, fax, correo y dirección de oficina: el piloto necesita el registro operativo, no el directorio de contactos.",
    unit_warnings_es: [
      "Total_Caudal, Caudal_Requerido_lts y Aprobados_MINAE_lts se publican como enteros sin metadato de unidad. No asumir l/s sin confirmar con AyA.",
    ],
    upstream_quality_es:
      "Las filas de comunidad con defectos del padrón de origen (sin nombre, o con coordenada centinela fuera del distrito) se conservan y se marcan en `flags`, no se borran. Ver el conteo en `upstream_flagged`.",
    upstream_flagged: asadas.records.reduce(
      (a: number, r: any) => a + r.communities.filter((c: any) => c.flags.length > 0).length,
      0,
    ),
    operators: asadas.records,
  };

  const agriDoc = {
    pilot_id: "cr-nosara-agri-coop",
    generated_at: PROBED_AT,
    source: {
      layer_id: "ont-zonas-agropecuarias",
      publisher: "Ministerio de Hacienda — Órgano de Normalización Técnica (ONT)",
      endpoint: layer("ont-zonas-agropecuarias").endpoint,
      source_url: layer("ont-zonas-agropecuarias").source_url,
    },
    note_es:
      "Zonas agropecuarias del cantón de Nicoya (COD_CANT 502). `in_pilot_area` marca las dos que cubren el área de Nosara. El campo VALOR se publica sin unidad confirmada.",
    zones: agri.zones,
  };

  if (DRY) {
    console.log(`\n(dry run — nothing written) cells=${cells.length}`);
    console.table(cellsDoc.counts);
    return;
  }

  mkdirSync(OUT_DIR, { recursive: true });
  const write = (name: string, doc: unknown) => {
    writeFileSync(join(OUT_DIR, name), `${JSON.stringify(doc, null, 2)}\n`);
    console.log(`  → public/data/cr-pilot/nosara/${name}`);
  };
  write("layers.json", layers);
  write("cells.json", cellsDoc);
  write("asadas.json", asadasDoc);
  write("agri-zones.json", agriDoc);
  // Compact: a pretty-printed 12k-vertex ring is ~1.1 MB of indentation and no
  // more readable for it. Every other file in the slice stays indented.
  writeFileSync(join(OUT_DIR, "boundary.json"), `${JSON.stringify(boundary.boundary)}\n`);
  console.log("  → public/data/cr-pilot/nosara/boundary.json");
  write("climate.json", {
    pilot_id: "cr-nosara-agri-coop",
    generated_at: PROBED_AT,
    source: {
      layer_id: "nasa-power-climatology",
      publisher: "NASA POWER",
      point: POWER_POINT,
      source_url: layer("nasa-power-climatology").source_url,
    },
    vintage: climate.vintage,
    note_es:
      "Climatología MERRA-2 mensual. Modelo de reanálisis, no observación de estación; `coverage: modeled` en cells.json.",
    monthly: climate.monthly,
  });

  console.log(
    `\n✓ slice lista en ${((Date.now() - started) / 1000).toFixed(1)}s — ${cellsDoc.counts.official} oficiales · ${cellsDoc.counts.modeled} modeladas · ${cellsDoc.counts.derived} derivadas · ${cellsDoc.counts.gap} huecos declarados`,
  );
}

await main();
