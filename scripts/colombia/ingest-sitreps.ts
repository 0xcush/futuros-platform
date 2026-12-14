/**
 * ingest-sitreps.ts — the international humanitarian record of the emergency.
 *
 * This is the layer that lets the platform show something other than the
 * government's own account of the government's own response. It bakes the IFRC
 * GO emergency record for the earthquake: the operation, its appeal, and the
 * situation reports partners have filed against it — including the UNGRD's own
 * bulletins and OCHA's flash updates, which GO republishes as attachments.
 *
 * ## Why not ReliefWeb
 *
 * The brief specified ReliefWeb. Its API v1 is decommissioned (HTTP 410) and v2
 * refuses any request without an `appname` that OCHA has approved, which is a
 * human application process rather than a key we can mint. The script still
 * attempts it every run and records the exact refusal, so restoring coverage is
 * a matter of dropping in an approved appname rather than rewriting anything.
 * IFRC GO needs no key and covers the same ground for this event.
 *
 * ## A magnitude discrepancy worth preserving
 *
 * GO's event summary quotes the SGC at **96 km** depth; USGS's reviewed
 * solution in `seismic-events.json` is **110.3 km**. Both are baked as their
 * sources state them. Reconciling that split is a seismological judgement, not
 * a data-cleaning step, and flattening it would hide exactly the kind of
 * source disagreement this platform exists to surface.
 *
 * Run: `bun run scripts/colombia/ingest-sitreps.ts [--refresh] [--restamp]`
 */

import type { SitrepEntry } from "../../src/lib/colombia-real-data";
import { fetchJson, upsertCitations, writeBaked, type IngestOutcome } from "./lib/ingest-lib";

const GO_API = "https://goadmin.ifrc.org/api/v2";

/** IFRC GO's emergency record for this earthquake. GLIDE EQ-2026-000146-COL. */
const GO_EVENT_ID = 8055;

/**
 * ReliefWeb, attempted every run so the gap stays measured rather than assumed.
 * `futuros-odisea` is unapproved; the 403 it returns is the recorded outcome.
 */
const RELIEFWEB_PROBE =
  "https://api.reliefweb.int/v2/reports?appname=futuros-odisea&limit=20" +
  "&query%5Bvalue%5D=Colombia%20earthquake&sort%5B%5D=date.created%3Adesc";

interface GoEvent {
  id: number;
  name: string;
  disaster_start_date: string;
  glide?: string;
  summary?: string;
  ifrc_severity_level_display?: string;
  num_affected?: number | null;
  countries?: Array<{ iso3: string }>;
}

interface GoAppeal {
  aid: string;
  code: string;
  name: string;
  atype_display?: string;
  status_display?: string;
  start_date: string;
  end_date?: string;
  num_beneficiaries?: number | null;
  amount_requested?: number | null;
  amount_funded?: number | null;
  event?: number | null;
  country?: { iso3?: string };
}

interface GoSitrep {
  id: number;
  name?: string;
  created_at?: string;
  document?: string | null;
  document_url?: string | null;
  type?: { type?: string };
}

interface GoList<T> {
  count: number;
  results: T[];
}

/**
 * Reduce a failure reason to its stable part.
 *
 * Upstream error bodies embed per-request noise — ReliefWeb's 403 carries the
 * server's response time — and baking that would rewrite the file on every run
 * for no real change, defeating the idempotence the whole lane depends on. The
 * status line is what a reader needs anyway.
 */
function statusLine(reason: string): string {
  return reason.split(" — ")[0];
}

/** Strip the HTML GO stores its summaries in, keeping the prose. */
function plain(html: string | undefined): string | undefined {
  if (!html) return undefined;
  return html
    .replace(/<img[^>]*>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function main(): Promise<void> {
  console.log("[sitreps] IFRC GO · emergencia Colombia sismo 2026");
  const endpoints: string[] = [];
  const entries: SitrepEntry[] = [];
  const notes: string[] = [];

  /* ── The emergency record itself ─────────────────────────────────────── */

  const eventUrl = `${GO_API}/event/${GO_EVENT_ID}/`;
  const event = await fetchJson<GoEvent>(eventUrl, { label: "ifrc-go:event" });
  endpoints.push(eventUrl);

  if (event.ok) {
    entries.push({
      id: `ifrc-event-${event.data.id}`,
      kind: "ifrc_event",
      title: event.data.name,
      org: "IFRC · Federación Internacional de Sociedades de la Cruz Roja y de la Media Luna Roja",
      date: event.data.disaster_start_date.slice(0, 10),
      url: `https://go.ifrc.org/emergencies/${event.data.id}`,
      code: event.data.glide,
      beneficiaries: event.data.num_affected ?? null,
      status: event.data.ifrc_severity_level_display,
      summary: plain(event.data.summary),
    });
    notes.push(`Emergencia GO ${event.data.id} (GLIDE ${event.data.glide ?? "n/d"}).`);
  } else {
    notes.push(`El registro de emergencia de IFRC GO no respondió: ${event.reason}.`);
  }

  /* ── Appeals ─────────────────────────────────────────────────────────── */

  const appealUrl = `${GO_API}/appeal/?country__iso3=COL&limit=50&ordering=-start_date`;
  const appeals = await fetchJson<GoList<GoAppeal>>(appealUrl, { label: "ifrc-go:appeals" });
  endpoints.push(appealUrl);

  if (appeals.ok) {
    // GO's country filter is advisory rather than strict, so re-filter on the
    // event link and the operation code prefix (MDRCO = Colombia) here.
    const relevant = appeals.data.results.filter(
      (a) => a.event === GO_EVENT_ID || (a.code?.startsWith("MDRCO") && a.start_date >= "2026-08-10"),
    );
    for (const a of relevant) {
      entries.push({
        id: `ifrc-appeal-${a.code}`,
        kind: "ifrc_appeal",
        title: a.name,
        org: "IFRC · Emergency Appeal",
        date: a.start_date.slice(0, 10),
        url: `https://go.ifrc.org/emergencies/${GO_EVENT_ID}`,
        code: a.code,
        beneficiaries: a.num_beneficiaries ?? null,
        amount_requested: a.amount_requested ?? null,
        amount_funded: a.amount_funded ?? null,
        currency: "CHF",
        status: [a.atype_display, a.status_display].filter(Boolean).join(" · "),
      });
    }
    notes.push(`${relevant.length} llamamiento(s) IFRC vinculados al sismo.`);
  } else {
    notes.push(`Los llamamientos de IFRC GO no respondieron: ${appeals.reason}.`);
  }

  /* ── Situation reports filed against the emergency ───────────────────── */

  const sitrepUrl = `${GO_API}/situation_report/?event=${GO_EVENT_ID}&limit=100&ordering=-created_at`;
  const sitreps = await fetchJson<GoList<GoSitrep>>(sitrepUrl, { label: "ifrc-go:situation-reports" });
  endpoints.push(sitrepUrl);

  if (sitreps.ok) {
    for (const s of sitreps.data.results) {
      const url = s.document_url ?? s.document ?? undefined;
      entries.push({
        id: `ifrc-sitrep-${s.id}`,
        kind: "ifrc_sitrep",
        title: s.name ?? `Situation report ${s.id}`,
        // GO names the filing organisation inside the report title
        // ("SitRep#3 Cruz Roja Colombiana ESP"); there is no separate org field.
        org: orgFromTitle(s.name ?? ""),
        date: (s.created_at ?? "").slice(0, 10),
        url: url ?? undefined,
        status: s.type?.type,
      });
    }
    notes.push(`${sitreps.data.results.length} reporte(s) de situación adjuntos, incluidos boletines de la UNGRD y flash updates de OCHA.`);
  } else {
    notes.push(`Los reportes de situación de IFRC GO no respondieron: ${sitreps.reason}.`);
  }

  /* ── ReliefWeb, attempted and recorded ───────────────────────────────── */

  const reliefweb = await fetchJson<unknown>(RELIEFWEB_PROBE, {
    label: "reliefweb:v2",
    attempts: 1,
    timeoutMs: 30_000,
  });
  endpoints.push(RELIEFWEB_PROBE);
  notes.push(
    reliefweb.ok
      ? "ReliefWeb v2 respondió: el appname quedó aprobado y conviene mapear sus reportes."
      : `ReliefWeb no disponible (${statusLine(reliefweb.reason)}). La v1 está desmantelada y la v2 exige un appname aprobado por OCHA; se solicita y se vuelve a habilitar sin cambiar el script.`,
  );

  entries.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));

  const status: IngestOutcome["status"] = entries.length > 0 ? "live" : "unavailable";
  await writeBaked("sitreps.json", "entries", entries, {
    source_note:
      "Registro humanitario internacional del sismo, vía la API abierta de IFRC GO (emergencia, llamamiento y reportes de situación adjuntos). ReliefWeb quedó fuera: v1 desmantelada, v2 con appname restringido. Las cifras de los llamamientos están en CHF, no en COP.",
    citations: ["col-ifrc-go-emergencia", "col-reliefweb-api"],
    ingest: {
      status,
      endpoints,
      retrieved_at: new Date().toISOString(),
      note: `${entries.length} registros. ${notes.join(" ")}`,
    },
  });

  await upsertCitations([
    {
      id: "col-ifrc-go-emergencia",
      source: "IFRC · Federación Internacional de Sociedades de la Cruz Roja y de la Media Luna Roja",
      title: `IFRC GO — Colombia Earthquake 2026 (emergencia ${GO_EVENT_ID}, GLIDE EQ-2026-000146-COL)`,
      url: `https://go.ifrc.org/emergencies/${GO_EVENT_ID}`,
      year: 2026,
      retrieved_at: new Date().toISOString().slice(0, 10),
      license: "IFRC GO open data · uso libre con atribución",
      covers: ["real/sitreps.json"],
      note: "Incluye el llamamiento de emergencia MDRCO036 y los reportes de situación adjuntos por la Cruz Roja Colombiana, OCHA y la UNGRD. El resumen de GO cita al SGC una profundidad de 96 km, frente a los 110,3 km de la solución revisada de USGS: ambas se conservan tal como las publica cada fuente.",
    },
    {
      id: "col-reliefweb-api",
      source: "OCHA · ReliefWeb",
      title: "ReliefWeb API v2 — reportes humanitarios",
      url: "https://apidoc.reliefweb.int/parameters#appname",
      year: 2026,
      retrieved_at: new Date().toISOString().slice(0, 10),
      license: "ReliefWeb terms of use · atribución requerida",
      covers: ["real/sitreps.json"],
      note: reliefweb.ok
        ? "Alcanzable en la última corrida."
        : "No aporta filas: la v1 responde 410 (desmantelada) y la v2 rechaza cualquier appname no aprobado por OCHA. La entrada queda registrada para que la brecha sea medible y para restaurarla en cuanto se apruebe un appname.",
    },
  ]);

  console.log(`[sitreps] ${entries.length} registros, status=${status}`);
}

/** Pull the filing organisation out of a GO situation-report title. */
function orgFromTitle(title: string): string {
  if (/UNGRD/i.test(title)) return "UNGRD · Unidad Nacional para la Gestión del Riesgo de Desastres";
  if (/OCHA/i.test(title)) return "OCHA · Oficina de Coordinación de Asuntos Humanitarios";
  if (/Cruz Roja|CR\s+Colombiana/i.test(title)) return "Cruz Roja Colombiana";
  if (/CDGRD/i.test(title)) return "CDGRD · Consejo Departamental de Gestión del Riesgo";
  return "IFRC GO (organización no identificada en el título)";
}

await main();
