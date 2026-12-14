/**
 * ingest-seismic-deep.ts — the deep seismic layer under the Sala de Crisis.
 *
 * `ingest-seismic.ts` bakes the month-window event catalogue. This script goes
 * one level down, into the USGS **event products** for the 2026-08-10 M7.4
 * mainshock, and bakes four surfaces the catalogue alone cannot answer:
 *
 *   1. `seismic-catalog.json` — the full post-mainshock aftershock catalogue
 *      (M2.5+ over the affected corridor). Read the note before quoting it:
 *      USGS is a *teleseismic* catalogue and does not see the dense M2–M4
 *      sequence the national network records — a short list is a detection
 *      floor, not a quiet sequence.
 *   2. `shakemap-intensity.json` — the ShakeMap MMI contours (cont_mmi.json),
 *      coordinate-decimated to render as an SVG overlay. Contour *levels* are
 *      untouched; only vertex density is reduced, and the reduction is recorded.
 *   3. `shakemap-departments.json` — max instrumental intensity per affected
 *      department, sampled from the ShakeMap MMI grid at each municipal seat
 *      (coordinates from `demographics.json`). A derived-but-real computation:
 *      grid values are USGS's, seats are DANE's, and the method is in the note.
 *   4. `pager-estimates.json` — PAGER alert level plus fatality/economic-loss
 *      probability bins. These are **model estimates published before the
 *      ground truth existed**, never counts; any surface must label them so.
 *   5. `dyfi.json` — Did-You-Feel-It totals: responses and max CDI.
 *
 * Every fetch goes through the shared disk cache; a missing product is baked
 * as its own honest outcome, never as invented rows.
 *
 * Run: `bun run scripts/colombia/ingest-seismic-deep.ts [--refresh] [--restamp]`
 */

import fs from "node:fs/promises";
import path from "node:path";
import {
  fetchJson,
  REAL_DIR,
  upsertCitations,
  writeBaked,
  type IngestOutcome,
  type RealCitation,
} from "./lib/ingest-lib";
import type {
  CatalogEvent,
  DeptIntensity,
  DyfiSummary,
  IntensityContour,
  PagerEstimate,
} from "../../src/components/colombia/sala/seismic/seismic-deep-model";

/**
 * The aftershock window and box, exactly as specified for this layer: from the
 * day of the mainshock, over the Chocó–Eje Cafetero–Valle corridor, M2.5+.
 * Tighter than the national bbox `ingest-seismic.ts` uses — this is the
 * sequence, not the country.
 */
const CATALOG_URL =
  "https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson" +
  "&starttime=2026-08-10" +
  "&minlatitude=2.5&maxlatitude=7.5&minlongitude=-78.5&maxlongitude=-74" +
  "&minmagnitude=2.5&orderby=time";

const detailUrl = (eventId: string): string =>
  `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&eventid=${eventId}`;

/**
 * Vertex budget for the baked contour file. The raw cont_mmi.json carries
 * ~4.5k vertices at grid resolution; an SVG overlay needs far fewer and the
 * bake must stay well under 300 KB. Levels are never dropped — only vertices.
 */
const MAX_CONTOUR_POINTS = 2600;

/* ─── Upstream shapes (only the fields read) ─────────────────────────────── */

interface UsgsFeature {
  id: string;
  properties: {
    mag: number | null;
    magType: string | null;
    place: string | null;
    time: number;
    url: string;
    status: string;
  };
  geometry: { coordinates: [number, number, number] };
}

interface UsgsCatalog {
  metadata: { count: number };
  features: UsgsFeature[];
}

interface ProductContent {
  url: string;
  length: number;
}

interface UsgsProduct {
  updateTime?: number;
  properties: Record<string, string>;
  contents: Record<string, ProductContent>;
}

interface UsgsDetail {
  id: string;
  properties: {
    products: Record<string, UsgsProduct[]>;
  };
}

interface ContourFeature {
  properties: { value: number; units: string };
  geometry: { type: string; coordinates: [number, number][][] };
}

interface CovJsonGrid {
  domain: {
    axes: {
      x: { start: number; stop: number; num: number };
      y: { start: number; stop: number; num: number };
    };
  };
  ranges: {
    MMI: { shape: [number, number]; axisNames: [string, string]; values: (number | null)[] };
  };
}

interface PagerAlertBin {
  color: string;
  min: string;
  max: string;
  probability: number;
}

interface PagerAlerts {
  fatality?: { units: string; level: string; summary: boolean; bins: PagerAlertBin[] };
  economic?: { units: string; level: string; summary: boolean; bins: PagerAlertBin[] };
}

interface PagerLosses {
  empirical_fatality?: { total_fatalities: number };
  empirical_economic?: { total_dollars: number };
}

/* ─── 1 · Aftershock catalogue ───────────────────────────────────────────── */

async function ingestCatalog(): Promise<string | null> {
  console.log("[seismic-deep] 1/5 aftershock catalogue");
  const res = await fetchJson<UsgsCatalog>(CATALOG_URL, { label: "usgs:aftershock-catalog" });

  if (!res.ok) {
    await writeBaked("seismic-catalog.json", "events", [] as CatalogEvent[], {
      source_note:
        "Catálogo de réplicas USGS FDSN (M2,5+ desde el 2026-08-10 sobre el corredor afectado). La consulta falló en la última corrida; el archivo queda vacío a propósito.",
      citations: ["col-usgs-aftershock-catalog-2026"],
      ingest: {
        status: "unavailable",
        endpoints: [CATALOG_URL],
        retrieved_at: new Date().toISOString(),
        note: `USGS FDSN no respondió: ${res.reason}. Sin catálogo de réplicas en esta corrida.`,
      },
    });
    return null;
  }

  const rows = res.data.features.filter((f) => f.properties.mag !== null);
  const mainshock = rows.reduce((a, b) => ((b.properties.mag ?? 0) > (a.properties.mag ?? 0) ? b : a));
  const t0 = mainshock.properties.time;

  const events: CatalogEvent[] = rows
    .map((f): CatalogEvent => {
      const [lng, lat, depth] = f.geometry.coordinates;
      return {
        event_id: f.id,
        time: new Date(f.properties.time).toISOString(),
        magnitude: f.properties.mag as number,
        magnitude_type: f.properties.magType ?? "unknown",
        depth_km: Math.round(depth * 10) / 10,
        lat,
        lng,
        place: f.properties.place ?? "",
        url: f.properties.url,
        is_mainshock: f.id === mainshock.id,
        hours_after_mainshock: Math.round(((f.properties.time - t0) / 3_600_000) * 100) / 100,
      };
    })
    .sort((a, b) => a.time.localeCompare(b.time));

  const aftershocks = events.filter((e) => e.hours_after_mainshock > 0).length;
  await writeBaked("seismic-catalog.json", "events", events, {
    source_note:
      "Catálogo de réplicas del USGS FDSN (dominio público): M2,5+ desde el 2026-08-10 sobre el corredor Chocó–Eje Cafetero–Valle (lat 2,5–7,5, lng −78,5–−74). Es un catálogo TELESISMICO: por debajo de ~M4,5 USGS no detecta en Colombia, así que estas filas son un piso del conteo de réplicas, no el total — la secuencia M2–M4 la registra la red nacional del SGC, cuyos endpoints no fueron alcanzables (brecha declarada en REAL_DATA_GAPS).",
    citations: ["col-usgs-aftershock-catalog-2026"],
    ingest: {
      status: "live",
      endpoints: [CATALOG_URL],
      retrieved_at: new Date().toISOString(),
      note:
        `${events.length} eventos M2,5+ en la caja desde el 2026-08-10: sismo principal M${mainshock.properties.mag} ` +
        `(${mainshock.id}) y ${aftershocks} réplica(s) catalogadas por USGS. El conteo es un piso telesísmico: ` +
        "las réplicas menores solo existen en el catálogo nacional del SGC, no alcanzable desde esta ingesta.",
    },
  });
  return mainshock.id;
}

/* ─── 2 · ShakeMap contours ──────────────────────────────────────────────── */

/** Keep every step-th vertex of a ring, always retaining the endpoints. */
export function decimateRing(ring: [number, number][], step: number): [number, number][] {
  if (step <= 1 || ring.length <= 3) return ring.map(roundPt);
  const out: [number, number][] = [];
  for (let i = 0; i < ring.length; i += step) out.push(roundPt(ring[i]));
  const last = roundPt(ring[ring.length - 1]);
  const tail = out[out.length - 1];
  if (tail[0] !== last[0] || tail[1] !== last[1]) out.push(last);
  return out;
}

/** ~110 m at the equator — beyond the ShakeMap grid's own resolution. */
function roundPt([lng, lat]: [number, number]): [number, number] {
  return [Math.round(lng * 1000) / 1000, Math.round(lat * 1000) / 1000];
}

async function ingestShakemap(detail: UsgsDetail | null, endpointsSeen: string[]): Promise<{
  ok: boolean;
  version_time: string | null;
}> {
  console.log("[seismic-deep] 2/5 shakemap contours");
  const product = detail?.properties.products.shakemap?.[0];
  // The product file has been published as cont_mmi.json (current) and
  // cont_mi.json (older ShakeMap versions) — accept either key.
  const contourEntry =
    product?.contents["download/cont_mmi.json"] ?? product?.contents["download/cont_mi.json"];

  const bakeMissing = async (note: string) => {
    await writeBaked("shakemap-intensity.json", "contours", [] as IntensityContour[], {
      source_note:
        "Contornos de intensidad instrumental (MMI) del ShakeMap del USGS para el sismo principal, simplificados para superposición SVG. Sin producto disponible en esta corrida.",
      citations: ["col-usgs-shakemap-us6000tjl2"],
      ingest: { status: "unavailable", endpoints: endpointsSeen, retrieved_at: new Date().toISOString(), note },
    });
  };

  if (!product || !contourEntry) {
    await bakeMissing(
      detail
        ? "El feed del evento no publica el producto shakemap o su archivo de contornos (cont_mmi.json/cont_mi.json)."
        : "El feed de detalle del evento no respondió; no hay producto ShakeMap que leer.",
    );
    return { ok: false, version_time: null };
  }

  const res = await fetchJson<{ features: ContourFeature[] }>(contourEntry.url, {
    label: "usgs:shakemap-cont_mmi",
  });
  if (!res.ok) {
    await bakeMissing(`El archivo de contornos no respondió: ${res.reason}.`);
    return { ok: false, version_time: null };
  }

  const rawPoints = res.data.features.reduce(
    (n, f) => n + f.geometry.coordinates.reduce((m, ring) => m + ring.length, 0),
    0,
  );
  const step = Math.max(1, Math.ceil(rawPoints / MAX_CONTOUR_POINTS));

  const contours: IntensityContour[] = res.data.features
    .filter((f) => f.properties.units === "mmi" && f.geometry.type === "MultiLineString")
    .map((f) => ({
      mmi: f.properties.value,
      rings: f.geometry.coordinates.map((ring) => decimateRing(ring, step)).filter((r) => r.length >= 2),
    }))
    .sort((a, b) => a.mmi - b.mmi);

  const keptPoints = contours.reduce((n, c) => n + c.rings.reduce((m, r) => m + r.length, 0), 0);
  const versionTime = product.updateTime ? new Date(product.updateTime).toISOString() : null;

  await writeBaked("shakemap-intensity.json", "contours", contours, {
    source_note:
      "Contornos de intensidad instrumental (MMI, escala Mercalli modificada) del ShakeMap del USGS para el sismo principal us6000tjl2, en isolíneas de 0,5 MMI. Simplificados SOLO en densidad de vértices para render SVG: se conservan todos los niveles publicados y las coordenadas se redondean a 3 decimales (~110 m, por debajo de la resolución del grid). ShakeMap es un modelo instrumental de sacudida, no un mapa de daño.",
    citations: ["col-usgs-shakemap-us6000tjl2"],
    ingest: {
      status: "live",
      endpoints: [...endpointsSeen, contourEntry.url],
      retrieved_at: new Date().toISOString(),
      note:
        `${contours.length} niveles MMI (${contours[0]?.mmi ?? "—"}–${contours[contours.length - 1]?.mmi ?? "—"}), ` +
        `${rawPoints} vértices originales → ${keptPoints} tras decimación 1:${step}. ` +
        `Versión ShakeMap (updateTime): ${versionTime ?? "no publicada"}; estado del mapa: ${product.properties["map-status"] ?? "?"}.`,
    },
  });
  return { ok: true, version_time: versionTime };
}

/* ─── 3 · Max MMI per department, sampled at municipal seats ─────────────── */

/** Nearest-neighbour lookup on the CoverageJSON MMI grid. Null off-grid. */
export function sampleGrid(grid: CovJsonGrid, lng: number, lat: number): number | null {
  const { x, y } = grid.domain.axes;
  const ix = Math.round(((lng - x.start) / (x.stop - x.start)) * (x.num - 1));
  const iy = Math.round(((lat - y.start) / (y.stop - y.start)) * (y.num - 1));
  if (ix < 0 || ix >= x.num || iy < 0 || iy >= y.num) return null;
  const value = grid.ranges.MMI.values[iy * x.num + ix];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

interface DemographicsRow {
  divipola: string;
  municipality: string;
  dept_code: string;
  dept_name: string;
  lat?: number | null;
  lng?: number | null;
}

async function ingestDeptIntensity(detail: UsgsDetail | null, endpointsSeen: string[]): Promise<void> {
  console.log("[seismic-deep] 3/5 max MMI per department");

  const bakeMissing = async (note: string, endpoints: string[]) => {
    await writeBaked("shakemap-departments.json", "departments", [] as DeptIntensity[], {
      source_note:
        "Intensidad instrumental máxima (MMI) por departamento afectado, muestreada del grid del ShakeMap del USGS en las cabeceras municipales. Sin filas en esta corrida.",
      citations: ["col-usgs-shakemap-us6000tjl2"],
      ingest: { status: "unavailable", endpoints, retrieved_at: new Date().toISOString(), note },
    });
  };

  const gridEntry = detail?.properties.products.shakemap?.[0]?.contents["download/coverage_mmi_medium_res.covjson"];
  if (!gridEntry) {
    await bakeMissing("El producto ShakeMap no publica coverage_mmi_medium_res.covjson.", endpointsSeen);
    return;
  }

  let municipalities: DemographicsRow[] = [];
  try {
    const demo = JSON.parse(
      await fs.readFile(path.join(REAL_DIR, "demographics.json"), "utf8"),
    ) as { municipalities: DemographicsRow[] };
    municipalities = demo.municipalities.filter((m) => m.lat != null && m.lng != null);
  } catch {
    await bakeMissing(
      "demographics.json no existe o no es legible — las coordenadas de cabecera municipal son el punto de muestreo; corra ingest-demographics.ts primero.",
      endpointsSeen,
    );
    return;
  }

  const res = await fetchJson<CovJsonGrid>(gridEntry.url, { label: "usgs:shakemap-mmi-grid" });
  if (!res.ok) {
    await bakeMissing(`El grid MMI no respondió: ${res.reason}.`, [...endpointsSeen, gridEntry.url]);
    return;
  }

  const byDept = new Map<string, DeptIntensity>();
  for (const m of municipalities) {
    const mmi = sampleGrid(res.data, m.lng as number, m.lat as number);
    if (mmi === null) continue;
    const rounded = Math.round(mmi * 100) / 100;
    const dept = byDept.get(m.dept_code);
    if (!dept) {
      byDept.set(m.dept_code, {
        dept_code: m.dept_code,
        dept_name: m.dept_name,
        max_mmi: rounded,
        at_municipality: m.municipality,
        municipalities_sampled: 1,
      });
    } else {
      dept.municipalities_sampled += 1;
      if (rounded > dept.max_mmi) {
        dept.max_mmi = rounded;
        dept.at_municipality = m.municipality;
      }
    }
  }

  const departments = [...byDept.values()].sort((a, b) => b.max_mmi - a.max_mmi);
  await writeBaked("shakemap-departments.json", "departments", departments, {
    source_note:
      "Intensidad instrumental máxima (MMI) por departamento afectado: el grid MMI del ShakeMap del USGS (resolución media) muestreado por vecino más cercano en la coordenada de la cabecera de cada municipio (DIVIPOLA geolocalizado, demographics.json). Es el máximo entre cabeceras, no el máximo del territorio: un pico de sacudida despoblado no aparece aquí. Derivado de dos fuentes reales con método declarado; nada interpolado más allá del vecino más cercano.",
    citations: ["col-usgs-shakemap-us6000tjl2", "col-dane-divipola-socrata"],
    ingest: {
      status: "live",
      endpoints: [...endpointsSeen, gridEntry.url],
      retrieved_at: new Date().toISOString(),
      note:
        `${departments.length} departamentos, ${municipalities.length} cabeceras municipales muestreadas. ` +
        "El MMI por cabecera hereda la versión del ShakeMap vigente en la corrida (ver shakemap-intensity.json).",
    },
  });
}

/* ─── 4 · PAGER loss estimates ───────────────────────────────────────────── */

async function ingestPager(detail: UsgsDetail | null, endpointsSeen: string[]): Promise<void> {
  console.log("[seismic-deep] 4/5 PAGER estimates");
  const product = detail?.properties.products.losspager?.[0];
  const alertsEntry = product?.contents["json/alerts.json"];
  const lossesEntry = product?.contents["json/losses.json"];

  const bakeMissing = async (note: string, endpoints: string[]) => {
    await writeBaked("pager-estimates.json", "estimates", [] as PagerEstimate[], {
      source_note:
        "Estimaciones de pérdidas del sistema PAGER del USGS para el sismo principal. Sin producto disponible en esta corrida.",
      citations: ["col-usgs-pager-us6000tjl2"],
      ingest: { status: "unavailable", endpoints, retrieved_at: new Date().toISOString(), note },
    });
  };

  if (!product || !alertsEntry) {
    await bakeMissing(
      detail
        ? "El feed del evento no publica el producto losspager o su json/alerts.json."
        : "El feed de detalle del evento no respondió; no hay producto PAGER que leer.",
      endpointsSeen,
    );
    return;
  }

  const alerts = await fetchJson<PagerAlerts>(alertsEntry.url, { label: "usgs:pager-alerts" });
  if (!alerts.ok) {
    await bakeMissing(`json/alerts.json no respondió: ${alerts.reason}.`, [...endpointsSeen, alertsEntry.url]);
    return;
  }

  // losses.json is optional depth: its point totals contextualize the bins.
  const endpoints = [...endpointsSeen, alertsEntry.url];
  let losses: PagerLosses | null = null;
  if (lossesEntry) {
    const res = await fetchJson<PagerLosses>(lossesEntry.url, { label: "usgs:pager-losses" });
    if (res.ok) {
      losses = res.data;
      endpoints.push(lossesEntry.url);
    }
  }

  const estimates: PagerEstimate[] = [];
  if (alerts.data.fatality) {
    estimates.push({
      metric: "fatality",
      alert_level: alerts.data.fatality.level,
      drives_overall_alert: alerts.data.fatality.summary,
      units: "muertes estimadas",
      bins: alerts.data.fatality.bins.map((b) => ({
        min: Number(b.min),
        max: Number(b.max),
        probability: Math.round(b.probability * 1000) / 1000,
        color: b.color,
      })),
      model_point_estimate: losses?.empirical_fatality?.total_fatalities ?? null,
    });
  }
  if (alerts.data.economic) {
    estimates.push({
      metric: "economic",
      alert_level: alerts.data.economic.level,
      drives_overall_alert: alerts.data.economic.summary,
      // The bins are in millions of USD: losses.json total_dollars (6,48e9 USD
      // = 6.480 M USD) falls in the 1.000–10.000 bin that carries the highest
      // probability — the raw file just labels the units "USD".
      units: "millones de USD",
      bins: alerts.data.economic.bins.map((b) => ({
        min: Number(b.min),
        max: Number(b.max),
        probability: Math.round(b.probability * 1000) / 1000,
        color: b.color,
      })),
      model_point_estimate:
        losses?.empirical_economic?.total_dollars != null
          ? Math.round(losses.empirical_economic.total_dollars / 1_000_000)
          : null,
    });
  }

  const overall = estimates.find((e) => e.drives_overall_alert)?.alert_level ?? product.properties.alertlevel;
  await writeBaked("pager-estimates.json", "estimates", estimates, {
    source_note:
      "Estimaciones del sistema PAGER del USGS (alerta y distribuciones de probabilidad de pérdidas) para el sismo principal us6000tjl2. Son SALIDAS DE MODELO calculadas a partir de la exposición y la sacudida estimada, publicadas antes de que existiera un conteo — nunca deben leerse como cifras observadas ni compararse sin etiqueta con el balance oficial de la UNGRD. model_point_estimate es el total puntual del modelo empírico de PAGER (losses.json); para lo económico, en millones de USD.",
    citations: ["col-usgs-pager-us6000tjl2"],
    ingest: {
      status: "live",
      endpoints,
      retrieved_at: new Date().toISOString(),
      note:
        `Alerta PAGER ${String(overall).toUpperCase()} (revisión: ${product.properties["review-status"] ?? "?"}). ` +
        `${estimates.length} métricas con bins de probabilidad` +
        (losses ? " y total puntual del modelo empírico." : "; losses.json no disponible en esta corrida."),
    },
  });
}

/* ─── 5 · Did You Feel It ────────────────────────────────────────────────── */

async function ingestDyfi(detail: UsgsDetail | null, mainshockId: string | null, endpointsSeen: string[]): Promise<void> {
  console.log("[seismic-deep] 5/5 DYFI");
  const product = detail?.properties.products.dyfi?.[0];

  if (!product) {
    await writeBaked("dyfi.json", "summary", [] as DyfiSummary[], {
      source_note:
        "Totales del sistema Did You Feel It (DYFI) del USGS para el sismo principal. Sin producto disponible en esta corrida.",
      citations: ["col-usgs-dyfi-us6000tjl2"],
      ingest: {
        status: "unavailable",
        endpoints: endpointsSeen,
        retrieved_at: new Date().toISOString(),
        note: detail
          ? "El feed del evento no publica el producto dyfi."
          : "El feed de detalle del evento no respondió; no hay producto DYFI que leer.",
      },
    });
    return;
  }

  const responses = Number(product.properties["num-responses"] ?? product.properties.numResp);
  const maxCdi = Number(product.properties.maxmmi);
  const rows: DyfiSummary[] = [
    {
      event_id: mainshockId ?? "us6000tjl2",
      responses: Number.isFinite(responses) ? responses : null,
      max_cdi: Number.isFinite(maxCdi) ? maxCdi : null,
      url: `https://earthquake.usgs.gov/earthquakes/eventpage/${mainshockId ?? "us6000tjl2"}/dyfi`,
    },
  ];

  await writeBaked("dyfi.json", "summary", rows, {
    source_note:
      "Totales del sistema Did You Feel It (DYFI) del USGS para el sismo principal: número de reportes ciudadanos recibidos y CDI máximo (Community Decimal Intensity, intensidad percibida — no confundir con el MMI instrumental del ShakeMap). El total crece mientras sigan llegando reportes.",
    citations: ["col-usgs-dyfi-us6000tjl2"],
    ingest: {
      status: "live",
      endpoints: endpointsSeen,
      retrieved_at: new Date().toISOString(),
      note: `${rows[0].responses ?? "?"} reportes ciudadanos, CDI máximo ${rows[0].max_cdi ?? "?"}. Producto DYFI del feed de detalle del evento.`,
    },
  });
}

/* ─── Citations ──────────────────────────────────────────────────────────── */

async function registerCitations(mainshockId: string): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  const eventPage = `https://earthquake.usgs.gov/earthquakes/eventpage/${mainshockId}`;
  const entries: RealCitation[] = [
    {
      id: "col-usgs-aftershock-catalog-2026",
      source: "USGS · United States Geological Survey",
      title: "FDSN Event Web Service · catálogo de réplicas M2,5+, corredor Chocó–Eje Cafetero, desde 2026-08-10",
      url: CATALOG_URL,
      year: 2026,
      retrieved_at: today,
      license: "Dominio público (U.S. Government work, 17 U.S.C. §105)",
      covers: ["real/seismic-catalog.json"],
      note: "Catálogo telesísmico: bajo ~M4,5 USGS no detecta en Colombia, así que el conteo de réplicas es un piso. La secuencia completa vive en el catálogo del SGC, no alcanzable por API.",
    },
    {
      id: "col-usgs-shakemap-us6000tjl2",
      source: "USGS · ShakeMap (NEIC)",
      title: `ShakeMap del evento ${mainshockId} · contornos y grid de intensidad instrumental (MMI)`,
      url: `${eventPage}/shakemap`,
      year: 2026,
      retrieved_at: today,
      license: "Dominio público (U.S. Government work, 17 U.S.C. §105)",
      covers: ["real/shakemap-intensity.json", "real/shakemap-departments.json"],
      note: "Modelo instrumental de sacudida, actualizado por versiones (updateTime en cada bake). Los contornos se decimaron en vértices, nunca en niveles.",
    },
    {
      id: "col-usgs-pager-us6000tjl2",
      source: "USGS · PAGER",
      title: `PAGER del evento ${mainshockId} · nivel de alerta y distribuciones de pérdidas`,
      url: `${eventPage}/pager`,
      year: 2026,
      retrieved_at: today,
      license: "Dominio público (U.S. Government work, 17 U.S.C. §105)",
      covers: ["real/pager-estimates.json"],
      note: "Estimaciones de modelo publicadas horas después del evento, no conteos observados. La alerta general la fija la métrica marcada summary (económica en este evento).",
    },
    {
      id: "col-usgs-dyfi-us6000tjl2",
      source: "USGS · Did You Feel It (DYFI)",
      title: `DYFI del evento ${mainshockId} · reportes ciudadanos e intensidad percibida (CDI)`,
      url: `${eventPage}/dyfi`,
      year: 2026,
      retrieved_at: today,
      license: "Dominio público (U.S. Government work, 17 U.S.C. §105)",
      covers: ["real/dyfi.json"],
      note: "Conteo vivo de reportes ciudadanos; el CDI es intensidad percibida y no es intercambiable con el MMI instrumental.",
    },
  ];
  await upsertCitations(entries);
}

/* ─── Main ───────────────────────────────────────────────────────────────── */

async function main(): Promise<void> {
  const mainshockId = (await ingestCatalog()) ?? "us6000tjl2";

  const detailEndpoint = detailUrl(mainshockId);
  const detailRes = await fetchJson<UsgsDetail>(detailEndpoint, { label: "usgs:event-detail" });
  const detail = detailRes.ok ? detailRes.data : null;
  const endpointsSeen = [detailEndpoint];

  await ingestShakemap(detail, endpointsSeen);
  await ingestDeptIntensity(detail, endpointsSeen);
  await ingestPager(detail, endpointsSeen);
  await ingestDyfi(detail, mainshockId, endpointsSeen);
  await registerCitations(mainshockId);

  console.log("[seismic-deep] done");
}

if (import.meta.main) {
  await main();
}
