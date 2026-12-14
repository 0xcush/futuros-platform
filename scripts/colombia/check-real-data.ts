/**
 * check-real-data.ts — the gate on the Colombia real-data lane.
 *
 * The pitch is "every number traces to a primary source in two clicks." That is
 * a claim about invariants, and invariants that nothing enforces are wishes.
 * This script enforces four:
 *
 *   1. **Shape.** Every row matches the type it claims, checked field by field
 *      against `src/lib/colombia-real-data.ts` and `src/types/colombia.ts`.
 *      Hand-rolled validators — no new dependencies, and a validator you can
 *      read is worth more here than a schema you have to trust.
 *   2. **Provenance.** Every file with rows names at least one citation, every
 *      named citation exists in `citations-real.json`, and every citation
 *      carries a URL, a licence and a retrieval date. This holds at the row
 *      level too: every id a row cites must resolve in the registry and be
 *      declared by its own file. A cited-but-missing source is worse than an
 *      uncited number: it looks verified, and renders as a dangling chip.
 *   3. **Honesty of the envelope.** No real file may claim `synthetic: true`,
 *      `count` must equal the actual row count, and the `ingest.status` must be
 *      consistent with what is in the file — a `live` file with zero rows, or a
 *      `fallback_window` file without a caveat, is a lie the checker refuses.
 *   4. **Staleness.** Retrieval stamps are present, parseable, not in the
 *      future, and reported with their age so a stale bake is visible rather
 *      than silently shipped.
 *
 * Exits non-zero on any error. Warnings (staleness, thin coverage) report
 * without failing, so a slow news week does not block a deploy.
 *
 * Run: `bun run scripts/colombia/check-real-data.ts`
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { SUITE_MODULES } from "../../src/components/colombia/propuesta/modules";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");
const REAL_DIR = path.join(ROOT, "public", "data", "colombia", "real");
const CITATIONS_REAL = path.join(ROOT, "public", "data", "colombia", "citations-real.json");

/** Age past which a bake is called out as stale. Beyond a crisis news cycle. */
const STALE_DAYS = 14;

const errors: string[] = [];
const warnings: string[] = [];

function fail(file: string, message: string): void {
  errors.push(`${file}: ${message}`);
}
function warn(file: string, message: string): void {
  warnings.push(`${file}: ${message}`);
}

/* ─── Field validators ───────────────────────────────────────────────────── */

type Row = Record<string, unknown>;
type Check = (value: unknown) => boolean;

const isString: Check = (v) => typeof v === "string" && v.length > 0;
const isNumber: Check = (v) => typeof v === "number" && Number.isFinite(v);
const isBool: Check = (v) => typeof v === "boolean";
const optional = (check: Check): Check => (v) => v === undefined || v === null || check(v);
const oneOf =
  (...allowed: string[]): Check =>
  (v) =>
    typeof v === "string" && allowed.includes(v);
const isIsoDate: Check = (v) => typeof v === "string" && !Number.isNaN(Date.parse(v));

/** DIVIPOLA municipality code: five digits, department prefix among the five. */
const AFFECTED = new Set(["27", "66", "63", "17", "76"]);
const isDivipola: Check = (v) => typeof v === "string" && /^\d{5}$/.test(v) && AFFECTED.has(v.slice(0, 2));
const isDeptCode: Check = (v) => typeof v === "string" && AFFECTED.has(v);

/**
 * Every citation id a row points at, wherever it points from: the `citations`
 * array most files use, the singular `citation_id` of an official balance, and
 * the per-count `citation` of a satellite grading. Collected raw — validating
 * that each one is a string and resolves is the caller's job, because a
 * silently-skipped non-string would be exactly the hole this closes.
 */
function rowCitationRefs(row: Row): unknown[] {
  const refs: unknown[] = [];
  if (Array.isArray(row.citations)) refs.push(...(row.citations as unknown[]));
  if (row.citation_id !== undefined && row.citation_id !== null) refs.push(row.citation_id);
  if (Array.isArray(row.grading_counts)) {
    for (const c of row.grading_counts as Row[]) {
      if (c && c.citation !== undefined && c.citation !== null) refs.push(c.citation);
    }
  }
  return refs;
}

interface FileSpec {
  file: string;
  /** The array key inside the envelope. */
  key: string;
  /** Required field → validator. */
  required: Record<string, Check>;
  /** Extra whole-row invariants, returning an error string or null. */
  rowRule?: (row: Row) => string | null;
  /** Whole-file invariants beyond the generic envelope checks. */
  fileRule?: (rows: Row[], meta: Row) => string | null;
}

const SPECS: FileSpec[] = [
  {
    file: "seismic-events.json",
    key: "events",
    required: {
      event_id: isString,
      network: isString,
      time: isIsoDate,
      magnitude: isNumber,
      magnitude_type: isString,
      depth_km: isNumber,
      lat: isNumber,
      lng: isNumber,
      place: (v) => typeof v === "string",
      tsunami: isBool,
      review_status: isString,
      url: isString,
      is_mainshock: isBool,
      epicenter_distance_km: isNumber,
      hours_after_mainshock: isNumber,
    },
    rowRule: (r) => {
      const mag = r.magnitude as number;
      if (mag < 0 || mag > 10) return `magnitude ${mag} fuera de rango físico`;
      const depth = r.depth_km as number;
      if (depth < 0 || depth > 800) return `depth_km ${depth} fuera de rango físico`;
      const lat = r.lat as number;
      const lng = r.lng as number;
      if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return "coordenadas fuera de rango";
      return null;
    },
    fileRule: (rows) => {
      if (rows.length === 0) return null;
      const mains = rows.filter((r) => r.is_mainshock === true);
      if (mains.length !== 1) return `se esperaba exactamente 1 sismo principal, hay ${mains.length}`;
      const main = mains[0];
      const biggest = rows.reduce((a, b) => ((b.magnitude as number) > (a.magnitude as number) ? b : a));
      if (biggest.event_id !== main.event_id)
        return `el marcado como principal (${main.event_id}) no es el de mayor magnitud (${biggest.event_id})`;
      if (main.epicenter_distance_km !== 0) return "el sismo principal debe tener epicenter_distance_km = 0";
      return null;
    },
  },
  {
    file: "demographics.json",
    key: "municipalities",
    required: {
      divipola: isDivipola,
      municipality: isString,
      dept_code: isDeptCode,
      dept_name: isString,
    },
    rowRule: (r) => {
      if ((r.divipola as string).slice(0, 2) !== r.dept_code)
        return `divipola ${r.divipola} no corresponde al dept_code ${r.dept_code}`;
      const pop = r.school_age_population_5_16;
      if (pop !== null && pop !== undefined && (typeof pop !== "number" || pop < 0))
        return "school_age_population_5_16 debe ser un número no negativo o null";
      return null;
    },
    fileRule: (rows) => {
      const seen = new Set<string>();
      for (const r of rows) {
        const code = r.divipola as string;
        if (seen.has(code)) return `código DIVIPOLA duplicado: ${code}`;
        seen.add(code);
      }
      // The five departments must all be represented, or a join will silently
      // drop a department's worth of denominators.
      const depts = new Set(rows.map((r) => r.dept_code as string));
      const missing = [...AFFECTED].filter((d) => !depts.has(d));
      if (rows.length > 0 && missing.length) return `faltan departamentos: ${missing.join(", ")}`;
      return null;
    },
  },
  {
    file: "health-facilities.json",
    key: "facilities",
    required: {
      sede_code: isString,
      provider_code: isString,
      provider_name: isString,
      sede_name: isString,
      dept_code: isDeptCode,
      municipality_code: isDivipola,
      municipality: (v) => typeof v === "string",
      is_public_ese: isBool,
    },
    rowRule: (r) =>
      (r.municipality_code as string).slice(0, 2) === r.dept_code
        ? null
        : `municipality_code ${r.municipality_code} no corresponde al dept_code ${r.dept_code}`,
  },
  {
    file: "schools.json",
    key: "schools",
    required: {
      sede_code: isString,
      sede_name: (v) => typeof v === "string",
      est_code: isString,
      dept_code: isDeptCode,
      municipality_code: isDivipola,
      is_main_site: isBool,
    },
    rowRule: (r) => {
      if ((r.municipality_code as string).slice(0, 2) !== r.dept_code)
        return `municipality_code ${r.municipality_code} no corresponde al dept_code ${r.dept_code}`;
      const zone = r.zone;
      if (zone !== undefined && zone !== null && !["URBANA", "RURAL"].includes(zone as string))
        return `zone inesperada: ${String(zone)}`;
      return null;
    },
  },
  {
    file: "procurement.json",
    key: "processes",
    required: {
      process_id: isString,
      entity: isString,
      dept_entity: isString,
      published_at: isIsoDate,
      is_urgencia_manifiesta: isBool,
      awarded: isBool,
    },
    rowRule: (r) => {
      const base = r.base_price_cop;
      if (base !== null && base !== undefined && (typeof base !== "number" || base < 0))
        return "base_price_cop negativo o no numérico";
      return null;
    },
    fileRule: (rows, meta) => {
      const ingest = meta.ingest as Row;
      // A live emergency-window file must not contain pre-earthquake rows: that
      // would mean the date filter silently failed.
      if (ingest?.status === "live") {
        const early = rows.filter((r) => (r.published_at as string) < "2026-08-10");
        if (early.length) return `${early.length} procesos anteriores al sismo en una ventana marcada «live»`;
      }
      if (ingest?.status === "fallback_window" && !/SUSTITUCIÓN DE VENTANA/i.test(String(ingest.note ?? "")))
        return "status fallback_window sin la advertencia de sustitución en ingest.note";
      return null;
    },
  },
  {
    file: "sitreps.json",
    key: "entries",
    required: {
      id: isString,
      kind: oneOf("ifrc_appeal", "ifrc_event", "ifrc_sitrep", "reliefweb_report"),
      title: isString,
      org: isString,
      date: isIsoDate,
    },
  },
  {
    file: "fiscal.json",
    key: "series",
    required: {
      indicator_code: isString,
      indicator_name: isString,
      unit: isString,
      note_es: isString,
    },
    rowRule: (r) => {
      const points = r.points;
      if (!Array.isArray(points) || points.length === 0) return "series sin observaciones";
      for (const p of points as Row[]) {
        if (!isNumber(p.year) || !isNumber(p.value)) return "punto con year o value no numérico";
      }
      const years = (points as Row[]).map((p) => p.year as number);
      if (years.some((y, i) => i > 0 && y <= years[i - 1])) return "los años no son estrictamente ascendentes";
      if (r.latest_year !== years[years.length - 1]) return "latest_year no coincide con la última observación";
      return null;
    },
  },
  {
    file: "services-status.json",
    key: "services",
    required: {
      id: isString,
      sector: oneOf("energia", "telecom", "vias", "aeropuertos", "acueductos", "conectividad_emergencia"),
      name: isString,
      scope: oneOf("nacional", "departamento", "municipio", "corredor", "puerto", "aeropuerto", "servicio"),
      status: oneOf("restaurado", "parcial", "critico", "sin_datos"),
      note_es: isString,
    },
    rowRule: (r) => {
      const cites = r.citations;
      if (!Array.isArray(cites)) return "citations debe ser un arreglo";
      if (r.status === "sin_datos") {
        // The honest hole: no figure may ride on a row that claims no data.
        if (r.pct !== undefined && r.pct !== null) return "una fila sin_datos no puede llevar pct";
        if (r.stat_value !== undefined && r.stat_value !== null) return "una fila sin_datos no puede llevar stat_value";
      } else {
        if (cites.length === 0) return `status «${String(r.status)}» sin ninguna cita — toda cifra real lleva fuente`;
        if (!isIsoDate(r.as_of)) return "una fila con datos debe llevar as_of";
      }
      const pct = r.pct;
      if (pct !== undefined && pct !== null) {
        if (typeof pct !== "number" || pct < 0 || pct > 100) return `pct ${String(pct)} fuera de rango 0–100`;
        if (!["restaurado", "afectado_pico"].includes(String(r.pct_kind)))
          return "pct sin pct_kind válido — restauración y afectación pico no son el mismo eje";
      }
      return null;
    },
    fileRule: (rows) => {
      const seen = new Set<string>();
      for (const r of rows) {
        const id = r.id as string;
        if (seen.has(id)) return `id de activo duplicado: ${id}`;
        seen.add(id);
      }
      return null;
    },
  },
  {
    file: "satellite-damage.json",
    key: "aois",
    required: {
      aoi: isString,
      aoi_number: isNumber,
      products: (v) => Array.isArray(v) && v.length > 0,
    },
    rowRule: (r) => {
      for (const p of r.products as Row[]) {
        if (!isString(p.name) || !isString(p.type) || !isString(p.url))
          return `producto ${String(p.id)} sin name/type/url`;
        if (!["completed", "in_progress", "planned", "not_produced"].includes(String(p.status)))
          return `status de producto inesperado: ${String(p.status)}`;
      }
      const counts = r.grading_counts;
      if (counts !== undefined) {
        if (!Array.isArray(counts) || counts.length === 0) return "grading_counts presente pero vacío";
        for (const c of counts as Row[]) {
          // A damage figure without a citation is exactly what this lane forbids.
          if (!isString((c as Row).citation)) return "conteo de grading sin citation";
        }
      }
      return null;
    },
    fileRule: (rows, meta) => {
      // Rendering the EU attribution is a licence obligation, so its absence
      // from the baked file is an error, not a style choice.
      const attribution = meta.attribution;
      if (typeof attribution !== "string" || !attribution.includes("Copernicus"))
        return "falta la línea de atribución de Copernicus (obligación de la licencia CEMS)";
      if (rows.length > 0 && !meta.activation)
        return "hay AOIs pero no hay metadatos de activación";
      return null;
    },
  },
  {
    file: "situation-reports.json",
    key: "reports",
    required: {
      report_id: isString,
      published_at: isIsoDate,
      source: isString,
      provenance: oneOf("oficial_transcrito", "reconstruido_demo"),
    },
    rowRule: (r) => {
      const figures = r.figures as Row | undefined;
      if (!figures) return "informe sin figures";
      // The 16 counters of the UNGRD balance, in the order they were read.
      const counters = [
        "dead", "injured", "missing", "families_affected", "people_affected",
        "homes_destroyed", "homes_damaged", "buildings_collapsed", "schools_damaged",
        "community_centers", "health_centers", "ped_bridges", "road_bridges",
        "roads_affected", "aqueducts", "airports",
      ];
      const missing = counters.filter((c) => !isNumber(figures[c]));
      if (missing.length) return `faltan contadores: ${missing.join(", ")}`;
      if (r.provenance === "oficial_transcrito" && !isString(r.citation_id))
        return "un balance oficial debe llevar citation_id";
      return null;
    },
    fileRule: (rows) => {
      // The real lane must never carry the fixture's invented trend snapshots.
      const demo = rows.filter((r) => r.provenance === "reconstruido_demo");
      if (demo.length)
        return `${demo.length} informe(s) «reconstruido_demo» en el carril real — esos pertenecen solo a las fixtures`;
      return null;
    },
  },
  {
    file: "seismic-catalog.json",
    key: "events",
    required: {
      event_id: isString,
      time: isIsoDate,
      magnitude: isNumber,
      magnitude_type: isString,
      depth_km: isNumber,
      lat: isNumber,
      lng: isNumber,
      place: (v) => typeof v === "string",
      url: isString,
      is_mainshock: isBool,
      hours_after_mainshock: isNumber,
    },
    rowRule: (r) => {
      const mag = r.magnitude as number;
      if (mag < 0 || mag > 10) return `magnitude ${mag} fuera de rango físico`;
      if ((r.depth_km as number) < 0 || (r.depth_km as number) > 800) return "depth_km fuera de rango físico";
      return null;
    },
    fileRule: (rows) => {
      if (rows.length === 0) return null;
      const mains = rows.filter((r) => r.is_mainshock === true);
      if (mains.length !== 1) return `se esperaba exactamente 1 sismo principal, hay ${mains.length}`;
      if (mains[0].hours_after_mainshock !== 0) return "el sismo principal debe tener hours_after_mainshock = 0";
      return null;
    },
  },
  {
    file: "feeds.json",
    key: "entries",
    required: {
      id: isString,
      source: oneOf("reliefweb", "ifrc", "gdacs"),
      kind: isString,
      title: isString,
      org: isString,
      date: isIsoDate,
      url: (v) => isString(v) && /^https?:\/\//.test(String(v)),
    },
    fileRule: (rows) => {
      // The unified feed merges systems that republish each other; the bake
      // dedupes by URL and this holds it to that.
      const urls = new Set<string>();
      for (const r of rows) {
        const u = String(r.url);
        if (urls.has(u)) return `URL duplicada en el feed: ${u}`;
        urls.add(u);
      }
      return null;
    },
  },
  {
    file: "pledges.json",
    key: "pledges",
    required: {
      pledge_id: isString,
      donor: isString,
      donor_kind: oneOf("multilateral", "bilateral", "privado"),
      type: oneOf("credito", "donacion", "en_especie", "equipo"),
      status: oneOf("ofrecido", "confirmado", "desembolsado", "denegado"),
      detail_es: isString,
      as_of: isIsoDate,
    },
    rowRule: (r) => {
      // Currency discipline: no bare numbers. An amount always names its scale
      // unit, monetary pledges always name their currency, and a currency never
      // rides without an amount.
      const amount = r.amount;
      const currency = r.currency;
      const unit = r.unit;
      if (amount !== null && (typeof amount !== "number" || amount <= 0)) return "amount debe ser positivo o null";
      if (amount !== null && !isString(unit)) return "amount sin unit — un número sin escala no es citable";
      if (amount === null && (currency !== null || unit !== null)) return "currency/unit sin amount";
      const monetary = r.type === "credito" || r.type === "donacion";
      if (monetary && !["USD", "COP", "EUR", "CHF"].includes(currency as string))
        return `un ${String(r.type)} exige currency explícita (hay «${String(currency)}»)`;
      if (!monetary && currency !== null) return "en_especie/equipo no llevan currency";
      if (monetary && !["unidades", "miles", "millones"].includes(unit as string))
        return `unit monetaria inválida: «${String(unit)}»`;
      if (r.status === "denegado" && !isString(r.note_es))
        return "una oferta denegada debe llevar note_es explicando el registro";
      const cites = r.citations;
      if (!Array.isArray(cites) || cites.length === 0) return "fila sin citas";
      return null;
    },
    fileRule: (rows) => {
      // Offers are not receipts: no multilateral/bilateral money may claim
      // `desembolsado` unless the record actually shows a receipt (none does).
      const official = rows.filter((r) => r.donor_kind !== "privado" && r.status === "desembolsado");
      if (official.length)
        return `${official.length} fila(s) oficiales marcadas «desembolsado» — ningún desembolso al Estado consta en el registro`;
      const seen = new Set<string>();
      for (const r of rows) {
        if (seen.has(r.pledge_id as string)) return `pledge_id duplicado: ${String(r.pledge_id)}`;
        seen.add(r.pledge_id as string);
      }
      return null;
    },
  },
  {
    file: "shakemap-intensity.json",
    key: "contours",
    required: {
      mmi: (v) => isNumber(v) && (v as number) >= 1 && (v as number) <= 12,
      rings: (v) => Array.isArray(v) && v.length > 0,
    },
  },
  {
    file: "shakemap-departments.json",
    key: "departments",
    required: {
      dept_code: isDeptCode,
      dept_name: isString,
      max_mmi: (v) => isNumber(v) && (v as number) >= 1 && (v as number) <= 12,
      at_municipality: isString,
      municipalities_sampled: isNumber,
    },
  },
  {
    file: "pager-estimates.json",
    key: "estimates",
    required: {
      metric: oneOf("fatality", "economic"),
      alert_level: oneOf("green", "yellow", "orange", "red"),
      units: isString,
      bins: (v) => Array.isArray(v) && v.length > 0,
    },
  },
  {
    file: "dyfi.json",
    key: "summary",
    required: {
      event_id: isString,
      url: isString,
    },
  },
  {
    file: "ifrc-appeal.json",
    key: "appeals",
    required: {
      code: isString,
      name: isString,
      start_date: isIsoDate,
      currency: isString,
      event_id: isNumber,
      url: isString,
    },
    rowRule: (r) => {
      for (const f of ["amount_requested", "amount_funded", "people_targeted"]) {
        const v = r[f];
        if (v !== null && (!isNumber(v) || (v as number) < 0)) return `«${f}» debe ser número ≥ 0 o null`;
      }
      return null;
    },
  },
  {
    file: "cat-ddo-terms.json",
    key: "terms",
    required: {
      term_id: isString,
      as_of: isIsoDate,
    },
    rowRule: (r) => {
      const value = r.value;
      if (!isString(value) && !isNumber(value)) return "value debe ser cadena o número";
      if (isNumber(value) && !isString(r.unit)) return "un value numérico exige unit";
      if (r.currency !== undefined && !["USD", "COP", "EUR", "CHF"].includes(r.currency as string))
        return `currency inválida: «${String(r.currency)}»`;
      const cites = r.citations;
      if (!Array.isArray(cites) || cites.length === 0) return "fila sin citas";
      return null;
    },
  },
  {
    file: "gdacs.json",
    key: "events",
    required: {
      event_id: isNumber,
      event_type: isString,
      name: isString,
      alert_level: oneOf("Green", "Orange", "Red"),
      from_date: isIsoDate,
      url: isString,
    },
    rowRule: (r) => {
      for (const f of ["exposed_population_shakemap", "exposed_population_rapid", "alert_score"]) {
        const v = r[f];
        if (v !== null && (!isNumber(v) || (v as number) < 0)) return `«${f}» debe ser número ≥ 0 o null`;
      }
      return null;
    },
  },
  {
    file: "external-trackers.json",
    key: "trackers",
    required: {
      id: isString,
      name: isString,
      url: isString,
      label_es: isString,
      method: oneOf("html_scrape", "research_snapshot"),
    },
    rowRule: (r) => {
      // A citizen platform may never pass for state data.
      if (r.official !== false) return "«official» debe ser literalmente false — son plataformas ciudadanas";
      if (!/no oficial/i.test(String(r.label_es))) return "label_es debe declarar «no oficial»";
      for (const f of ["registered", "missing", "located"]) {
        const v = r[f];
        if (v !== null && (!Number.isInteger(v) || (v as number) < 0)) return `«${f}» debe ser entero ≥ 0 o null`;
      }
      return null;
    },
  },
  {
    file: "trm.json",
    key: "rates",
    required: {
      rate_id: isString,
      cop_per_usd: isNumber,
      valid_from: isIsoDate,
      valid_to: isIsoDate,
      source: isString,
    },
    rowRule: (r) => {
      const rate = r.cop_per_usd as number;
      // Sanity band, not a forecast: outside this range the bake is far more
      // likely to be a unit error than a real market move.
      if (rate < 1000 || rate > 20000) return `cop_per_usd ${rate} fuera de rango plausible — ¿error de unidad?`;
      if ((r.valid_from as string) > (r.valid_to as string)) return "vigencia invertida";
      return null;
    },
  },
  {
    file: "donation-channels.json",
    key: "channels",
    required: {
      id: isString,
      kind: (v) => v === "verificada" || v === "no_recauda",
      entity: isString,
      note_es: isString,
    },
    rowRule: (r) => {
      // A verified channel without an account number, NIT or Bre-B key cannot
      // be matched by the verifier — it would render as trust with no anchor.
      if (r.kind === "verificada") {
        const accounts = Array.isArray(r.accounts) ? (r.accounts as Record<string, unknown>[]) : [];
        const hasAccount = accounts.some((a) => typeof a.number === "string" && (a.number as string).length > 0);
        if (!hasAccount && typeof r.nit !== "string" && typeof r.bre_b_key !== "string")
          return `canal verificado ${r.id} sin cuenta, NIT ni llave Bre-B`;
      }
      return null;
    },
  },
  {
    file: "promesas-tecnologicas.json",
    key: "promises",
    required: {
      id: isString,
      title_es: isString,
      owner: isString,
      announced_at: isIsoDate,
      status: (v) =>
        v === "cumplido" || v === "en_curso" || v === "sin_instrumento" || v === "sin_fecha" || v === "vencido",
      status_note_es: isString,
    },
    rowRule: (r) => {
      // due_date is nullable by design (Gobierno Vitrina has no date), but when
      // present it must parse and not precede the announcement.
      if (r.due_date != null) {
        if (typeof r.due_date !== "string" || Number.isNaN(Date.parse(r.due_date)))
          return `due_date ilegible en ${r.id}`;
        if ((r.due_date as string) < (r.announced_at as string)) return `due_date anterior al anuncio en ${r.id}`;
      }
      return null;
    },
  },
  {
    file: "global-initiatives.json",
    key: "initiatives",
    required: {
      id: isString,
      name: isString,
      country_es: isString,
      years: isString,
      what_it_proved_es: isString,
      outcome_note_es: isString,
      applies_to: (v) => Array.isArray(v),
      citations: (v) => Array.isArray(v),
    },
    rowRule: (r) => {
      // A referente with no source is an anecdote, and one that validates no
      // module is decoration on a pitch page. Both are refused.
      const cites = r.citations as string[];
      if (cites.length === 0) return `«${String(r.id)}» sin ninguna cita — un referente sin fuente es una anécdota`;
      const applies = r.applies_to as string[];
      if (applies.length === 0) return `«${String(r.id)}» no valida ningún módulo de la suite`;
      const unknown = applies.filter((m) => !SUITE_MODULE_SLUGS.has(m));
      if (unknown.length) return `«${String(r.id)}» apunta a módulos inexistentes: ${unknown.join(", ")}`;
      return null;
    },
    fileRule: (rows) => {
      const seen = new Set<string>();
      for (const r of rows) {
        const id = r.id as string;
        if (seen.has(id)) return `id de iniciativa duplicado: ${id}`;
        seen.add(id);
      }
      return null;
    },
  },
];

/**
 * The module slugs a referente may claim to validate — derived from the same
 * `SUITE_MODULES` the pitch page renders, never re-typed here. A hand-kept copy
 * drifts silently (it did: it was missing `albergues` on its first write) and,
 * worse, a renamed surface would still pass a gate that only compares the data
 * against the gate's own frozen list. Deriving makes the rename break here.
 */
const SUITE_MODULE_SLUGS = new Set(SUITE_MODULES.map((m) => m.id));

/* ─── Runner ─────────────────────────────────────────────────────────────── */

interface Envelope extends Row {
  synthetic?: unknown;
  generated_at?: unknown;
  count?: unknown;
  citations?: unknown;
  ingest?: Row;
}

async function readJson(file: string): Promise<Envelope | null> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as Envelope;
  } catch (err) {
    return null;
  }
}

async function main(): Promise<void> {
  console.log("[check-real-data] validando public/data/colombia/real/\n");

  /* Citations registry first — everything else validates against it. */
  const citationsFile = await readJson(CITATIONS_REAL);
  const citationIds = new Set<string>();
  if (!citationsFile) {
    fail("citations-real.json", "no existe o no es JSON válido");
  } else {
    const list = (citationsFile.citations as Row[] | undefined) ?? [];
    if (list.length === 0) fail("citations-real.json", "registro de citas vacío");
    for (const c of list) {
      const id = c.id as string;
      if (!isString(id)) {
        fail("citations-real.json", `cita sin id: ${JSON.stringify(c).slice(0, 80)}`);
        continue;
      }
      if (citationIds.has(id)) fail("citations-real.json", `id de cita duplicado: ${id}`);
      citationIds.add(id);
      for (const field of ["source", "title", "retrieved_at"]) {
        if (!isString(c[field])) fail("citations-real.json", `${id}: falta «${field}»`);
      }
      if (!isString(c.url)) fail("citations-real.json", `${id}: sin URL — una cita sin enlace no es trazable`);
      if (!isString(c.license)) warn("citations-real.json", `${id}: sin licencia declarada`);
      if (isString(c.retrieved_at) && Number.isNaN(Date.parse(c.retrieved_at as string)))
        fail("citations-real.json", `${id}: retrieved_at ilegible «${String(c.retrieved_at)}»`);
    }
    if (citationsFile.synthetic !== false) fail("citations-real.json", "debe declarar synthetic: false");
    console.log(`  citations-real.json · ${citationIds.size} fuentes registradas`);
  }

  /* Then every baked file. */
  const now = Date.now();
  let totalRows = 0;

  for (const spec of SPECS) {
    const target = path.join(REAL_DIR, spec.file);
    const data = await readJson(target);
    if (!data) {
      fail(spec.file, "no existe o no es JSON válido — ¿corrió su script de ingesta?");
      continue;
    }

    const rows = (data[spec.key] as Row[] | undefined) ?? [];
    if (!Array.isArray(data[spec.key])) {
      fail(spec.file, `falta el arreglo «${spec.key}»`);
      continue;
    }
    totalRows += rows.length;

    /* Envelope. */
    if (data.synthetic !== false) fail(spec.file, "un archivo del carril real debe declarar synthetic: false");
    if (data.count !== rows.length) fail(spec.file, `count=${String(data.count)} pero hay ${rows.length} filas`);
    if (!isIsoDate(data.generated_at)) fail(spec.file, "generated_at ausente o ilegible");
    if (!isString(data.source_note)) fail(spec.file, "sin source_note");

    /* Provenance. */
    const cited = (data.citations as string[] | undefined) ?? [];
    if (rows.length > 0 && cited.length === 0)
      fail(spec.file, `${rows.length} filas sin ninguna cita declarada`);
    for (const id of cited) {
      if (!citationIds.has(id)) fail(spec.file, `cita declarada inexistente en citations-real.json: ${id}`);
    }

    /* Ingest outcome. */
    const ingest = data.ingest;
    const validStatuses = ["live", "live_empty", "fallback_window", "manual_cited", "unavailable"];
    if (!ingest || !validStatuses.includes(String(ingest.status))) {
      fail(spec.file, `ingest.status ausente o inválido: ${String(ingest?.status)}`);
    } else {
      if (!isString(ingest.note)) fail(spec.file, "ingest.note vacío — todo estado debe explicarse");
      if (ingest.status === "live" && rows.length === 0)
        fail(spec.file, "status «live» con cero filas: debería ser «live_empty» o «unavailable»");
      if (ingest.status === "live_empty" && rows.length > 0)
        fail(spec.file, `status «live_empty» con ${rows.length} filas`);
      if (ingest.status === "unavailable" && rows.length > 0)
        fail(spec.file, `status «unavailable» con ${rows.length} filas — no se puede tener datos de una fuente caída`);

      /* Staleness. */
      const stamp = ingest.retrieved_at;
      if (!isIsoDate(stamp)) {
        fail(spec.file, "ingest.retrieved_at ausente o ilegible");
      } else {
        const ageMs = now - Date.parse(stamp as string);
        if (ageMs < -60 * 60 * 1000) fail(spec.file, `retrieved_at está en el futuro: ${String(stamp)}`);
        const ageDays = Math.floor(ageMs / 86_400_000);
        if (ageDays > STALE_DAYS)
          warn(spec.file, `horneado hace ${ageDays} días (umbral ${STALE_DAYS}) — vuelva a correr la ingesta`);
      }
    }

    /* Rows. */
    let rowErrors = 0;
    for (const [index, row] of rows.entries()) {
      if (rowErrors >= 5) {
        fail(spec.file, `… y más filas inválidas (se reportan las primeras 5)`);
        break;
      }
      for (const [field, check] of Object.entries(spec.required)) {
        if (!check(row[field])) {
          fail(spec.file, `fila ${index}: campo «${field}» inválido (${JSON.stringify(row[field])})`);
          rowErrors++;
          break;
        }
      }
      if (rowErrors > 0 && !spec.rowRule) continue;
      const ruleError = spec.rowRule?.(row);
      if (ruleError) {
        fail(spec.file, `fila ${index}: ${ruleError}`);
        rowErrors++;
      }

      /* Row-level provenance. Counting a row's citations is not checking them:
         a typo'd id passes a length test and ships a dangling chip, because the
         registry check above only sees the envelope's declared list. So every
         id a row names must resolve in citations-real.json AND be declared by
         its own file, which is what puts it in front of the registry check. */
      for (const ref of rowCitationRefs(row)) {
        if (!isString(ref) || !citationIds.has(ref as string)) {
          fail(spec.file, `fila ${index}: cita «${String(ref)}» inexistente en citations-real.json`);
          rowErrors++;
          break;
        }
        if (!cited.includes(ref as string)) {
          fail(spec.file, `fila ${index}: cita «${String(ref)}» no declarada en el arreglo «citations» del archivo`);
          rowErrors++;
          break;
        }
      }
    }

    const fileError = spec.fileRule?.(rows, data);
    if (fileError) fail(spec.file, fileError);

    const statusLabel = String(ingest?.status ?? "?");
    console.log(`  ${spec.file.padEnd(26)} ${String(rows.length).padStart(5)} filas · ${statusLabel}`);
  }

  /* Every registered citation should actually back something. */
  if (citationsFile) {
    const declared = new Set<string>();
    for (const spec of SPECS) {
      const data = await readJson(path.join(REAL_DIR, spec.file));
      for (const id of ((data?.citations as string[] | undefined) ?? [])) declared.add(id);
    }
    for (const id of citationIds) {
      if (!declared.has(id)) warn("citations-real.json", `${id} no está declarada por ningún archivo`);
    }
  }

  /* MANIFEST must cover every baked file. */
  try {
    const manifest = await fs.readFile(path.join(REAL_DIR, "MANIFEST.md"), "utf8");
    for (const spec of SPECS) {
      if (!manifest.includes(spec.file)) fail("MANIFEST.md", `no documenta ${spec.file}`);
    }
  } catch {
    fail("MANIFEST.md", "no existe — cada archivo horneado debe estar documentado con fuente, licencia y caveat");
  }

  /* Report. */
  console.log(`\n  ${totalRows.toLocaleString("es-CO")} filas reales en total`);
  if (warnings.length) {
    console.log(`\n[check-real-data] ${warnings.length} advertencia(s):`);
    for (const w of warnings) console.log(`  ⚠ ${w}`);
  }
  if (errors.length) {
    console.error(`\n[check-real-data] ${errors.length} ERROR(es):`);
    for (const e of errors) console.error(`  ✗ ${e}`);
    process.exit(1);
  }
  console.log("\n[check-real-data] OK — esquemas, procedencia, envolturas y frescura verificados.");
}

await main();
