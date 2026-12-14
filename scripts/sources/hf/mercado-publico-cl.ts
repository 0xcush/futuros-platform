/**
 * ChileCompra · API de Mercado Público (Chile, Ley 19.886). Daily counts only.
 *
 * Endpoints (JSON, one GET per endpoint per day):
 *   https://api.mercadopublico.cl/servicios/v1/publico/licitaciones.json?fecha=DDMMYYYY&ticket={TICKET}
 *   https://api.mercadopublico.cl/servicios/v1/publico/ordenesdecompra.json?fecha=DDMMYYYY&ticket={TICKET}
 *
 * What the `fecha` list actually is (verified live 2026-09-30 against per-code
 * detail calls): the records that had a lifecycle EVENT on that date, each
 * tagged with its CodigoEstado. It is not "created on that date":
 *   licitaciones: 5 Publicada (FechaPublicacion = fecha), 6 Cerrada (FechaCierre),
 *                 7 Desierta / 8 Adjudicada (FechaAdjudicacion), 15 Revocada, 16 Suspendida.
 *   ordenes:      4 Enviada a proveedor (FechaEnvio), 5 En proceso, 6 Aceptada
 *                 (FechaAceptacion), 9 Cancelada (FechaCancelacion), 12 Recepcion conforme.
 * So every stored metric is "records with an event of type X on day D, as listed
 * by the API at fetch time". We only store counts per estado. No names, RUTs,
 * amounts or codes are persisted (aggregates only).
 *
 * Only closed days are fetched (default: yesterday back to MP_DAYS_BACK days),
 * because today's list is still growing.
 *
 * Access: every call needs a ticket. A dedicated one is requested with Clave
 * Unica at https://api.mercadopublico.cl/modules/IniciarSesion.aspx and goes in
 * env MERCADOPUBLICO_TICKET. The docs page (https://www.chilecompra.cl/api/)
 * prints a public example ticket; it is used as a fallback. It is shared
 * worldwide and often answers {Codigo:10500,"peticiones simultaneas"} or HTTP 429,
 * so calls are strictly serial with a 5 s backoff and bounded retries. If neither
 * ticket answers, the adapter returns skipped:true (never throws, never invents).
 * The ticket is redacted to {TICKET} in every cited URL.
 *
 * Licence: ChileCompra API "Terminos y condiciones de uso" (https://www.chilecompra.cl/api/#condiciones-de-uso):
 * public data, free for all users, use through the ticket mechanism, 10,000 requests/day
 * per ticket. ChileCompra's general terms (https://www.chilecompra.cl/terminos-y-condiciones/)
 * allow reuse and require that republished data name its source. Posture: cite-only
 * (attribution), redistribute: true for aggregates.
 */
import {
  type HfAdapter,
  type HfAdapterResult,
  type HfObservation,
  type HfSource,
  periodToTs,
  ymd,
} from "./types";

// Until the integrator adds "MERCADO_PUBLICO_CL" to HF_SOURCES (types.ts), the
// literal is not a member of the HfSource union. Keep the cast in ONE place.
export const MP_SOURCE: HfSource = "MERCADO_PUBLICO_CL";
export const MP_TICKET_ENV = "MERCADOPUBLICO_TICKET";
export const MP_DAYS_BACK_ENV = "MP_DAYS_BACK";
/** Public example ticket printed on https://www.chilecompra.cl/api/ (provider docs). */
export const MP_EXAMPLE_TICKET = "F8537A18-6766-4DEF-9E59-426B4FEE2844";
export const MP_API_BASE = "https://api.mercadopublico.cl/servicios/v1/publico";
export const MP_DOCS_URL = "https://www.chilecompra.cl/api/";

export const MP_VERSION_TENDERS = "mp-cl-licitaciones-fecha-v1";
export const MP_VERSION_ORDERS = "mp-cl-ordenesdecompra-fecha-v1";

export type MpEndpoint = "licitaciones" | "ordenesdecompra";

/** Estado codes as documented by ChileCompra; key = metric field suffix. */
export const MP_TENDER_STATES: Record<number, string> = {
  5: "published",
  6: "closed",
  7: "deserted",
  8: "awarded",
  15: "revoked",
  16: "suspended",
};
export const MP_ORDER_STATES: Record<number, string> = {
  4: "sent",
  5: "in_process",
  6: "accepted",
  9: "cancelled",
  12: "received",
};

/**
 * Metric fields for this source (flat numbers, like every other HF metric). The
 * integrator adds these as OPTIONAL fields on HfObservation (types.ts); until
 * then they ride on this local intersection. Which fields are present depends on
 * `version` (tenders vs purchase orders). A state absent from the day's list is
 * a real zero for that day (the list is complete: Listado length == Cantidad).
 */
export interface MercadoPublicoMetrics {
  /** Total records in the day's list (== upstream Cantidad). */
  mp_n_listed?: number;
  mp_n_published?: number;
  mp_n_closed?: number;
  mp_n_deserted?: number;
  mp_n_awarded?: number;
  mp_n_revoked?: number;
  mp_n_suspended?: number;
  mp_n_sent?: number;
  mp_n_in_process?: number;
  mp_n_accepted?: number;
  mp_n_cancelled?: number;
  mp_n_received?: number;
  /** Rows whose CodigoEstado is not in the documented table. */
  mp_n_other?: number;
}
export type MercadoPublicoObservation = HfObservation & MercadoPublicoMetrics;

/** DDMMYYYY for the API `fecha` parameter, from a YYYY-MM-DD period. */
export function mpFecha(period: string): string {
  const [y, m, d] = period.split("-");
  return `${d}${m}${y}`;
}

export function mpUrl(endpoint: MpEndpoint, period: string, ticket: string): string {
  return `${MP_API_BASE}/${endpoint}.json?fecha=${mpFecha(period)}&ticket=${ticket}`;
}

/** The URL that is cited: identical GET with the ticket redacted. */
export function citeMpUrl(endpoint: MpEndpoint, period: string): string {
  return mpUrl(endpoint, period, "{TICKET}");
}

export type MpParse =
  | { ok: true; listed: number; byState: Record<string, number> }
  | { ok: false; retryable: boolean; reason: string };

/**
 * Parse one `fecha` list body. Counts are taken from Listado and must equal
 * Cantidad; a truncated or inconsistent body is rejected, never patched.
 */
export function parseMpList(body: string | null, endpoint: MpEndpoint): MpParse {
  if (!body) return { ok: false, retryable: true, reason: "empty body" };
  let j: unknown;
  try {
    // Upstream names sometimes carry raw control characters; JSON.parse rejects
    // them, so replace control chars with spaces first (counts are unaffected).
    // Past days are a snapshot: records keep moving between estados, so a
    // re-fetch of the same day may differ slightly and replaces the row by key.
    j = JSON.parse(body.replace(/[\u0000-\u001f]/g, " "));
  } catch {
    return { ok: false, retryable: true, reason: "non-JSON body" };
  }
  const o = j as { Codigo?: number; Mensaje?: string; Cantidad?: number; Listado?: unknown };
  if (typeof o.Codigo === "number") {
    // 10500 = concurrent requests on the shared ticket (retry); 203 = invalid ticket.
    return { ok: false, retryable: o.Codigo === 10500, reason: `Codigo ${o.Codigo}: ${o.Mensaje ?? ""}`.trim() };
  }
  if (typeof o.Cantidad !== "number" || !Array.isArray(o.Listado)) {
    return { ok: false, retryable: false, reason: "missing Cantidad/Listado" };
  }
  if (o.Listado.length !== o.Cantidad) {
    return { ok: false, retryable: true, reason: `Listado ${o.Listado.length} != Cantidad ${o.Cantidad}` };
  }
  const labels = endpoint === "licitaciones" ? MP_TENDER_STATES : MP_ORDER_STATES;
  const byState: Record<string, number> = {};
  for (const row of o.Listado as Array<{ CodigoEstado?: unknown }>) {
    const code = Number(row?.CodigoEstado);
    const key = Number.isFinite(code) && labels[code] ? labels[code] : "other";
    byState[key] = (byState[key] ?? 0) + 1;
  }
  return { ok: true, listed: o.Cantidad, byState };
}

/** Flatten a parsed day into mp_n_* fields; every documented state gets a number. */
export function mpMetricFields(
  endpoint: MpEndpoint,
  parsed: { listed: number; byState: Record<string, number> },
): MercadoPublicoMetrics {
  const labels = endpoint === "licitaciones" ? MP_TENDER_STATES : MP_ORDER_STATES;
  const out: Record<string, number> = { mp_n_listed: parsed.listed };
  for (const label of Object.values(labels)) out[`mp_n_${label}`] = parsed.byState[label] ?? 0;
  out.mp_n_other = parsed.byState.other ?? 0;
  return out as MercadoPublicoMetrics;
}

export function toMpObservation(
  endpoint: MpEndpoint,
  period: string,
  parsed: { listed: number; byState: Record<string, number> },
  availableTs: string,
): MercadoPublicoObservation {
  return {
    iso3: "CHL",
    period,
    observation_ts: periodToTs(period),
    available_ts: availableTs,
    source: MP_SOURCE,
    version: endpoint === "licitaciones" ? MP_VERSION_TENDERS : MP_VERSION_ORDERS,
    source_url: citeMpUrl(endpoint, period),
    geo_method: "national",
    ...mpMetricFields(endpoint, parsed),
  };
}

/** Closed days to fetch: yesterday back `daysBack` days, newest first. */
export function mpPeriods(now: Date, daysBack: number): string[] {
  const n = Math.max(1, Math.min(90, Math.floor(daysBack) || 1));
  const out: string[] = [];
  for (let i = 1; i <= n; i++) out.push(ymd(new Date(now.getTime() - i * 86_400_000)));
  return out;
}

export function mpTickets(): string[] {
  const own = (process.env[MP_TICKET_ENV] ?? "").trim();
  return own && own !== MP_EXAMPLE_TICKET ? [own, MP_EXAMPLE_TICKET] : [MP_EXAMPLE_TICKET];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const BACKOFF_MS = 5_000;
const MAX_TRIES = 6;

async function getBody(url: string): Promise<{ status: number; body: string | null }> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "FuturosIngest/1.0 (https://futuros.xyz)", Accept: "application/json" },
      signal: AbortSignal.timeout(120_000),
    });
    return { status: res.status, body: res.ok ? await res.text() : null };
  } catch {
    return { status: 0, body: null };
  }
}

/** Serial fetch with backoff. Returns null (and a reason) when every try fails. */
async function fetchDay(
  endpoint: MpEndpoint,
  period: string,
  ticket: string,
): Promise<{ parsed: Extract<MpParse, { ok: true }> | null; reason: string; badTicket: boolean }> {
  let reason = "";
  for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
    if (attempt > 0) await sleep(BACKOFF_MS);
    const { status, body } = await getBody(mpUrl(endpoint, period, ticket));
    if (status === 429) {
      reason = "HTTP 429";
      continue;
    }
    const p = parseMpList(body, endpoint);
    if (p.ok) return { parsed: p, reason: "", badTicket: false };
    reason = status && status !== 200 ? `HTTP ${status}` : p.reason;
    if (/Codigo 203/.test(p.reason)) return { parsed: null, reason, badTicket: true };
    if (!p.retryable && status === 200) break;
  }
  return { parsed: null, reason, badTicket: false };
}

export const adapterMercadoPublicoCl: HfAdapter = {
  name: "ChileCompra Mercado Publico",
  source: MP_SOURCE,
  run: async (): Promise<HfAdapterResult> => {
    const now = new Date();
    const periods = mpPeriods(now, Number(process.env[MP_DAYS_BACK_ENV] ?? 3));
    const tickets = mpTickets();
    const observations: MercadoPublicoObservation[] = [];
    const reasons: string[] = [];
    for (const period of periods) {
      for (const endpoint of ["licitaciones", "ordenesdecompra"] as const) {
        let got: Extract<MpParse, { ok: true }> | null = null;
        for (const ticket of tickets) {
          const r = await fetchDay(endpoint, period, ticket);
          if (r.parsed) {
            got = r.parsed;
            break;
          }
          reasons.push(`${endpoint} ${period}: ${r.reason}${r.badTicket ? " (ticket rejected)" : ""}`);
        }
        if (got) {
          observations.push(toMpObservation(endpoint, period, got, new Date().toISOString()));
          console.log(`  [mercado-publico] CHL ${period} ${endpoint}: ${got.listed}`);
        } else {
          console.warn(`  [mercado-publico] CHL ${period} ${endpoint}: no data · gap kept`);
        }
        await sleep(BACKOFF_MS);
      }
    }
    if (!observations.length) {
      const reason = `no ticket answered (${reasons.slice(0, 3).join("; ") || "unknown"})`;
      console.warn(`  [mercado-publico] ${reason} · skipped`);
      return { source: MP_SOURCE, observations: [], skipped: true, skip_reason: reason, coverage_iso3: [] };
    }
    return { source: MP_SOURCE, observations, coverage_iso3: ["CHL"] };
  },
};
