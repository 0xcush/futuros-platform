/**
 * ingest-satellite.ts — the satellite damage layer: Copernicus EMS EMSR916.
 *
 * The EU's Emergency Management Service was activated for this earthquake on
 * 10 August (EMSR916, requested by DG ECHO) and its Rapid Mapping dashboard
 * exposes the whole activation as JSON: every AOI, every grading product, its
 * delivery status, the sensor that imaged it, and — where a grading product has
 * delivered — the published damage statistics. This script bakes that surface,
 * plus the two adjacent international records: GDACS (the Red alert that frames
 * the event's severity) and UNOSAT/UNITAR (the UN's own satellite product).
 *
 * ## What is deliberately NOT here
 *
 * The grading vectors themselves ship as shapefiles inside product ZIPs. This
 * lane has a no-new-dependencies rule and no shapefile parser, so the ZIPs are
 * recorded as links and only the statistics CEMS itself publishes in the API
 * are baked. A per-building damage map would need the vectors; the published
 * per-AOI counts do not.
 *
 * ## Endpoint provenance
 *
 * The public activation page is a JS viewer; its data comes from
 * `rapidmapping.emergency.copernicus.eu/backend/dashboard-api/public-activations/`,
 * the URL the viewer bundle itself constructs. The one-letter product status
 * codes are translated with the viewer's own map (F=Completed, W=Planned,
 * I=In progress, N=Not produced), extracted from the same bundle.
 *
 * Run: `bun run scripts/colombia/ingest-satellite.ts [--refresh] [--restamp]`
 */

import fs from "node:fs/promises";
import path from "node:path";
import type {
  GradingCount,
  SatelliteAoi,
  SatelliteDamageFile,
  SatelliteProduct,
  SatelliteProductStatus,
} from "../../src/components/colombia/obras/satellite/satellite-data";
import {
  CIT_COPERNICUS,
  CIT_GDACS,
  CIT_UNOSAT,
  PRODUCT_TYPE_LABELS,
} from "../../src/components/colombia/obras/satellite/satellite-data";
import { REAL_DIR, RESTAMP, fetchJson, upsertCitations } from "./lib/ingest-lib";

const ACTIVATION_CODE = "EMSR916";
const ACTIVATION_PAGE = `https://mapping.emergency.copernicus.eu/activations/${ACTIVATION_CODE}/`;
const DASHBOARD_API = `https://rapidmapping.emergency.copernicus.eu/backend/dashboard-api/public-activations/?code=${ACTIVATION_CODE}`;
const GDACS_API = "https://www.gdacs.org/gdacsapi/api/events/geteventdata";
const UNOSAT_PRODUCTS = "https://unosat.org/our_products/";

/**
 * The licence line. CEMS data is free to use, but the terms make attribution
 * mandatory on any reproduction — the UI must render this string verbatim.
 */
const ATTRIBUTION = "© Unión Europea, Copernicus Emergency Management Service (CEMS)";

/** The viewer bundle's own status-code map. */
const STATUS_MAP: Record<string, SatelliteProductStatus> = {
  F: "completed",
  W: "planned",
  I: "in_progress",
  N: "not_produced",
};

/* ─── Upstream shapes (only the fields read) ─────────────────────────────── */

interface CemsImage {
  sensorName?: string;
  acquisitionTime?: string;
}

interface CemsProduct {
  id: number;
  type: string;
  monitoring?: boolean;
  monitoringNumber?: number;
  images?: CemsImage[];
  stats?: Record<string, Record<string, { unit?: string; total?: number | string; affected?: number | string }>> | null;
  mapsCount?: number;
  expectedDelivery?: string | null;
  downloadPath?: string | null;
  version?: { number?: number; deliveryTime?: string | null; statusCode?: string };
}

interface CemsAoi {
  name: string;
  number: number;
  products?: CemsProduct[];
}

interface CemsActivation {
  code: string;
  name: string;
  reason?: string;
  category?: string;
  subCategory?: string;
  reportLink?: string;
  activator?: string;
  eventTime?: string;
  activationTime?: string;
  closed?: boolean;
  gdacsId?: string;
  countries?: Array<{ name: string }>;
  aois?: CemsAoi[];
  charterNumber?: string | number | null;
  charterUrl?: string | null;
  productsPath?: string | null;
}

interface CemsResponse {
  count: number;
  results: CemsActivation[];
}

interface GdacsResponse {
  properties?: {
    eventid?: number;
    glide?: string;
    alertlevel?: string;
    fromdate?: string;
    severitydata?: { severitytext?: string };
    url?: { report?: string };
  };
}

interface UnosatProduct {
  map_event?: { id?: number; title?: string; glide?: string; created_at?: string };
  area_event_name?: string;
  activation_type?: string;
}

interface UnosatResponse {
  products?: UnosatProduct[];
}

/* ─── Mapping ────────────────────────────────────────────────────────────── */

/** "NA" and friends → null; numbers pass through. Never coerced to zero. */
function numOrNull(v: number | string | undefined): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  return null;
}

function mapProduct(p: CemsProduct, aoiNumber: number): SatelliteProduct {
  const version = p.version?.number ?? 1;
  const nn = String(aoiNumber).padStart(2, "0");
  // Monitoring re-runs share AOI and type with their parent product; the
  // MONIT‑n segment keeps the name unique (Buenaventura has both at once).
  const monit = p.monitoring ? ` MONIT${p.monitoringNumber ?? 1}` : "";
  return {
    id: p.id,
    name: `${ACTIVATION_CODE} AOI${nn} ${p.type}${monit} v${version}`,
    type: p.type,
    type_label: PRODUCT_TYPE_LABELS[p.type] ?? p.type,
    monitoring: p.monitoring ?? false,
    status: STATUS_MAP[p.version?.statusCode ?? ""] ?? "planned",
    published_at: p.version?.deliveryTime ?? null,
    expected_at: p.expectedDelivery ?? null,
    maps_count: p.mapsCount ?? 0,
    url: ACTIVATION_PAGE,
    download_url: p.downloadPath || null,
    version,
    imagery: (p.images ?? [])
      .filter((i) => i.sensorName && i.acquisitionTime)
      .map((i) => ({ sensor: i.sensorName as string, acquired_at: i.acquisitionTime as string })),
  };
}

/**
 * Flatten a delivered product's statistics block into rows, keeping the API's
 * own category/item names. Rows where the service published neither a total
 * nor an affected count (its "NA" placeholder rows) carry no information and
 * are dropped; everything else is baked verbatim with its citation.
 */
function mapGradingCounts(products: CemsProduct[]): GradingCount[] {
  const rows: GradingCount[] = [];
  for (const p of products) {
    if (!p.stats) continue;
    for (const [category, items] of Object.entries(p.stats)) {
      for (const [item, v] of Object.entries(items)) {
        const total = numOrNull(v.total);
        const affected = numOrNull(v.affected);
        if (total === null && affected === null) continue;
        rows.push({
          category,
          item,
          unit: v.unit || null,
          total,
          affected,
          citation: CIT_COPERNICUS,
        });
      }
    }
  }
  return rows;
}

/* ─── Idempotent writer (envelope has activation/related extras) ─────────── */

const VOLATILE = new Set(["generated_at", "retrieved_at"]);

function stripVolatile(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripVolatile);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (!VOLATILE.has(k)) out[k] = stripVolatile(v);
    }
    return out;
  }
  return value;
}

/**
 * Same contract as ingest-lib's writeBaked — rewrite only when substance
 * changed, `--restamp` to force timestamps — but for this file's envelope,
 * which carries `activation`, `related` and `attribution` alongside the row
 * array. writeBaked's envelope is fixed; duplicating ten lines here beats
 * widening a shared function every other stream depends on.
 */
async function writeSatellite(next: SatelliteDamageFile): Promise<void> {
  const target = path.join(REAL_DIR, "satellite-damage.json");
  let previous: unknown = null;
  try {
    previous = JSON.parse(await fs.readFile(target, "utf8"));
  } catch {
    /* first write */
  }
  if (previous && !RESTAMP) {
    if (JSON.stringify(stripVolatile(previous)) === JSON.stringify(stripVolatile(next))) {
      console.log(`  = satellite-damage.json unchanged (${next.count} AOIs)`);
      return;
    }
  }
  await fs.mkdir(REAL_DIR, { recursive: true });
  await fs.writeFile(target, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  console.log(`  → satellite-damage.json written (${next.count} AOIs, ${next.ingest.status})`);
}

/* ─── Main ───────────────────────────────────────────────────────────────── */

async function main(): Promise<void> {
  console.log("[satellite] Copernicus EMS Rapid Mapping · activación EMSR916");
  const endpoints: string[] = [];
  const notes: string[] = [];

  /* ── The activation surface ──────────────────────────────────────────── */

  const cems = await fetchJson<CemsResponse>(DASHBOARD_API, { label: "cems:public-activations" });
  endpoints.push(DASHBOARD_API);

  let activation: SatelliteDamageFile["activation"] = null;
  let aois: SatelliteAoi[] = [];
  let status: SatelliteDamageFile["ingest"]["status"] = "unavailable";

  if (!cems.ok) {
    notes.push(`El dashboard de CEMS no respondió: ${cems.reason}.`);
  } else {
    const act = cems.data.results?.find((r) => r.code === ACTIVATION_CODE);
    const isColombia = act?.countries?.some((c) => c.name === "Colombia") ?? false;
    if (!act) {
      status = "live_empty";
      notes.push(`La API respondió pero no lista ninguna activación con código ${ACTIVATION_CODE}.`);
    } else if (!isColombia) {
      // The code resolved to some other emergency: baking it would attach a
      // foreign disaster's damage counts to this one. Empty is the finding.
      status = "live_empty";
      notes.push(
        `La API devolvió ${ACTIVATION_CODE} pero no está asociada a Colombia (países: ${(act.countries ?? [])
          .map((c) => c.name)
          .join(", ") || "ninguno"}); no se hornea nada.`,
      );
    } else {
      status = "live";
      activation = {
        code: act.code,
        name: act.name,
        category: act.category ?? "",
        sub_category: act.subCategory ?? "",
        reason: act.reason ?? "",
        authority: act.activator ?? "",
        event_time: act.eventTime ?? "",
        activated_at: act.activationTime ?? "",
        closed: act.closed ?? false,
        activation_url: ACTIVATION_PAGE,
        situational_report_url: act.reportLink || null,
        products_zip_url: act.productsPath || null,
        gdacs_id: act.gdacsId || null,
        charter_number: act.charterNumber != null ? String(act.charterNumber) : null,
        charter_url: act.charterUrl || null,
      };
      aois = (act.aois ?? [])
        .slice()
        .sort((a, b) => a.number - b.number)
        .map((aoi) => {
          const products = (aoi.products ?? []).map((p) => mapProduct(p, aoi.number));
          const grading = mapGradingCounts(aoi.products ?? []);
          const entry: SatelliteAoi = { aoi: aoi.name, aoi_number: aoi.number, products };
          if (grading.length) entry.grading_counts = grading;
          return entry;
        });
      const delivered = aois.flatMap((a) => a.products).filter((p) => p.status === "completed").length;
      const total = aois.reduce((n, a) => n + a.products.length, 0);
      notes.push(
        `${aois.length} AOIs, ${total} productos (${delivered} entregados). ` +
          "Los conteos de daño son los publicados por CEMS en su API de estadísticas por producto; " +
          "los vectores de grading solo se distribuyen como shapefiles dentro de los ZIP y se registran como enlaces, no se interpretan aquí.",
      );
    }
  }

  /* ── GDACS — the severity frame ──────────────────────────────────────── */

  let gdacs: SatelliteDamageFile["related"]["gdacs"] = null;
  const gdacsDigits = activation?.gdacs_id?.replace(/\D/g, "") ?? "";
  if (gdacsDigits) {
    const gdacsUrl = `${GDACS_API}?eventtype=EQ&eventid=${gdacsDigits}`;
    const g = await fetchJson<GdacsResponse>(gdacsUrl, { label: "gdacs:event" });
    endpoints.push(gdacsUrl);
    const props = g.ok ? g.data.properties : undefined;
    if (props?.eventid) {
      gdacs = {
        event_id: props.eventid,
        glide: props.glide ?? "",
        alert_level: props.alertlevel ?? "",
        severity_text: props.severitydata?.severitytext ?? "",
        event_time: props.fromdate ?? "",
        url: props.url?.report ?? `https://www.gdacs.org/report.aspx?eventid=${gdacsDigits}&eventtype=EQ`,
        citation: CIT_GDACS,
      };
      notes.push(`GDACS ${props.eventid}: alerta ${props.alertlevel ?? "?"} (GLIDE ${props.glide ?? "n/d"}).`);
    } else {
      notes.push(`GDACS no respondió para el evento ${gdacsDigits}${g.ok ? "" : `: ${g.reason}`}.`);
    }
  } else if (activation) {
    notes.push("La activación no trae gdacsId; no se consultó GDACS.");
  }

  /* ── UNOSAT/UNITAR — the UN's own satellite product ──────────────────── */

  const unosatRes = await fetchJson<UnosatResponse>(UNOSAT_PRODUCTS, {
    label: "unosat:our_products",
    // Their DRF endpoint 406s a bare application/json Accept; the site itself
    // sends the axios default, which is what gets JSON back.
    headers: { accept: "application/json, text/plain, */*" },
  });
  endpoints.push(UNOSAT_PRODUCTS);

  let unosat: SatelliteDamageFile["related"]["unosat"] = null;
  if (unosatRes.ok) {
    const match = (unosatRes.data.products ?? []).find(
      (p) =>
        p.area_event_name === "Colombia" &&
        p.activation_type === "Earthquake" &&
        (p.map_event?.created_at ?? "") >= "2026-08-10",
    );
    if (match?.map_event?.id) {
      unosat = {
        product_id: match.map_event.id,
        title: match.map_event.title ?? "",
        glide: match.map_event.glide ?? "",
        published_at: match.map_event.created_at ?? "",
        url: `https://unosat.org/products/${match.map_event.id}`,
        citation: CIT_UNOSAT,
      };
      notes.push(`UNOSAT publicó un producto para el sismo (id ${match.map_event.id}, GLIDE ${unosat.glide}).`);
    } else {
      notes.push(
        "UNOSAT respondió pero su listado más reciente no trae un producto de Colombia posterior al sismo. " +
          "El listado es una ventana de últimos productos: la ausencia aquí no prueba que no exista.",
      );
    }
  } else {
    notes.push(`UNOSAT no respondió: ${unosatRes.reason}.`);
  }

  /* ── Bake ────────────────────────────────────────────────────────────── */

  const now = new Date().toISOString();
  await writeSatellite({
    synthetic: false,
    generated_at: now,
    source_note:
      "Activación EMSR916 del servicio Rapid Mapping de Copernicus EMS para el sismo M7,4 del 10 de agosto: AOIs, productos de grading con su estado de entrega y las estadísticas de daño que CEMS publica por producto. Se anexan el registro GDACS (alerta) y el producto UNOSAT/UNITAR. La atribución a la Unión Europea es una exigencia de la licencia, no una cortesía.",
    count: aois.length,
    citations: [CIT_COPERNICUS, CIT_GDACS, CIT_UNOSAT],
    ingest: { status, endpoints, retrieved_at: now, note: notes.join(" ") },
    attribution: ATTRIBUTION,
    activation,
    related: { gdacs, unosat },
    aois,
  });

  const day = now.slice(0, 10);
  await upsertCitations([
    {
      id: CIT_COPERNICUS,
      source: "Copernicus Emergency Management Service (CEMS) · Comisión Europea",
      title: `Copernicus EMS Rapid Mapping — ${ACTIVATION_CODE} Earthquake in Colombia`,
      url: ACTIVATION_PAGE,
      year: 2026,
      retrieved_at: day,
      license: "© Unión Europea, Copernicus Emergency Management Service — uso libre con atribución obligatoria",
      covers: ["real/satellite-damage.json"],
      note:
        "Activada el 2026-08-10 a las 17:13 UTC a solicitud de DG ECHO (evento 12:30 UTC). Los conteos de edificaciones afectadas provienen de las estadísticas por producto del dashboard público de Rapid Mapping; el mapeo satelital de grading marca daño visible desde arriba y sistemáticamente subestima el daño estructural real.",
    },
    {
      id: CIT_GDACS,
      source: "GDACS · Comisión Europea (JRC) y Naciones Unidas (OCHA)",
      title: "GDACS — Earthquake in Colombia, alerta roja (evento EQ 1557236)",
      url: `https://www.gdacs.org/report.aspx?eventid=1557236&episodeid=1724218&eventtype=EQ`,
      year: 2026,
      retrieved_at: day,
      license: "GDACS · datos públicos con atribución",
      covers: ["real/satellite-damage.json"],
      note: "Alerta roja, GLIDE EQ-2026-000146-COL. GDACS reporta M7,4 a 110,285 km de profundidad — consistente con la solución revisada de USGS en seismic-events.json.",
    },
    {
      id: CIT_UNOSAT,
      source: "UNOSAT · Centro de Satélites de las Naciones Unidas (UNITAR)",
      title: "UNOSAT — M 7.4 in South of San José del Palmar, Colombia (GLIDE EQ20260810COL)",
      url: "https://unosat.org/products/4250",
      year: 2026,
      retrieved_at: day,
      license: "UNOSAT/UNITAR · uso con atribución",
      covers: ["real/satellite-damage.json"],
      note: "Producto de mapeo de emergencia publicado el 2026-08-11, un día después del sismo. Nota: el GLIDE de UNOSAT (EQ20260810COL) y el de GDACS/IFRC (EQ-2026-000146-COL) son grafías distintas del mismo evento.",
    },
  ]);

  console.log(`[satellite] ${aois.length} AOIs, status=${status}`);
}

await main();
