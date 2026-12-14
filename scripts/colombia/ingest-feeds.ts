/**
 * ingest-feeds.ts — the unified situational-feed layer.
 *
 * Four sources, four baked files, one contract (`feeds.ts` in the fuentes
 * component lane):
 *
 *   - **ReliefWeb** (`source:"reliefweb"`) — attempted every run with the
 *     `futuros-colombia` appname. v1 answers HTTP 410 (decommissioned) and v2
 *     refuses unapproved appnames, so until OCHA approves one this contributes
 *     zero rows and the exact refusal goes into `ingest.note`. The query is
 *     already the real one (Colombia + earthquake + created ≥ 2026-08-10,
 *     latest 50), so approval restores coverage with no code change.
 *   - **IFRC GO** (`source:"ifrc"`) — the emergency located via the search
 *     endpoint (id 8055, GLIDE EQ-2026-000146-COL), its appeal records
 *     (`ifrc-appeal.json`: MDRCO036, amounts in CHF), and the situation
 *     reports filed against it.
 *   - **GDACS** (`source:"gdacs"`) — the alert record for the event
 *     (`gdacs.json`): alert level/score and the modelled exposed population.
 *   - **colombiatebusca.com** (`external-trackers.json`) — the volunteer
 *     missing-persons site's public counters, scraped from its landing page
 *     and labelled a citizen platform, never official data. If the site blocks
 *     the fetch, the snapshot recorded in the research file
 *     (5.259/4.211/1.044, 2026-08-13) is baked instead, marked as such.
 *
 * Everything real, nothing invented: an empty upstream is baked empty with the
 * reason recorded. Run: `bun run scripts/colombia/ingest-feeds.ts [--refresh] [--restamp]`
 */

import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type {
  ExternalTrackerRow,
  FeedEntry,
  GdacsEventRow,
  IfrcAppealRow,
} from "../../src/components/colombia/fuentes/feeds";
import { dedupeByUrl, feedEntryProblems, sortFeed } from "../../src/components/colombia/fuentes/feeds";
import {
  CACHE_DIR,
  EVENT_DATE,
  fetchJson,
  REFRESH,
  upsertCitations,
  writeBaked,
  type FetchResult,
  type IngestOutcome,
} from "./lib/ingest-lib";

const GO_API = "https://goadmin.ifrc.org/api/v2";
/** IFRC GO's emergency record for this earthquake. GLIDE EQ-2026-000146-COL. */
const GO_EVENT_ID = 8055;
const GO_EMERGENCY_URL = `https://go.ifrc.org/emergencies/${GO_EVENT_ID}`;

const GDACS_SEARCH =
  "https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=EQ&country=Colombia";
const GDACS_GLIDE = "EQ-2026-000146-COL";

/**
 * ReliefWeb, queried for real every run: country Colombia, disaster type
 * earthquake, created since the mainshock, latest 50, with the fields the feed
 * renders. The appname is the one this platform would register; OCHA has not
 * approved it, so the expected outcome today is HTTP 403, recorded verbatim.
 */
const RELIEFWEB_URL =
  "https://api.reliefweb.int/v2/reports?appname=futuros-colombia&limit=50" +
  "&filter[operator]=AND" +
  "&filter[conditions][0][field]=country&filter[conditions][0][value]=Colombia" +
  "&filter[conditions][1][field]=disaster_type&filter[conditions][1][value]=Earthquake" +
  `&filter[conditions][2][field]=date.created&filter[conditions][2][value][from]=${EVENT_DATE}T00:00:00%2B00:00` +
  "&fields[include][]=title&fields[include][]=source.name&fields[include][]=source.shortname" +
  "&fields[include][]=date.created&fields[include][]=url&fields[include][]=format.name" +
  "&sort[]=date.created:desc";
/** The v1 endpoint the brief named, probed so its decommissioning stays measured. */
const RELIEFWEB_V1_PROBE = "https://api.reliefweb.int/v1/reports?appname=futuros-colombia&limit=1";

const TRACKER_URL = "https://colombiatebusca.com";
/**
 * The counters recorded in `col/research-adle-gobierno.md` §3.2 on 2026-08-13.
 * Used ONLY when the live fetch fails, and marked `research_snapshot` when it is.
 */
const TRACKER_RESEARCH_SNAPSHOT = { registered: 5259, missing: 4211, located: 1044 } as const;

const TODAY = () => new Date().toISOString().slice(0, 10);

/* ─── Upstream shapes ────────────────────────────────────────────────────── */

interface GoList<T> {
  count: number;
  results: T[];
}

interface GoEvent {
  id: number;
  name: string;
  disaster_start_date: string;
  glide?: string;
  ifrc_severity_level_display?: string;
  summary?: string;
}

interface GoAppeal {
  code: string;
  name: string;
  atype_display?: string;
  status_display?: string;
  start_date: string;
  end_date?: string | null;
  num_beneficiaries?: number | null;
  amount_requested?: number | null;
  amount_funded?: number | null;
  event?: number | null;
}

interface GoSitrep {
  id: number;
  name?: string;
  created_at?: string;
  document?: string | null;
  document_url?: string | null;
}

interface RwReport {
  id: string | number;
  fields?: {
    title?: string;
    url?: string;
    date?: { created?: string };
    source?: Array<{ name?: string; shortname?: string }>;
    format?: Array<{ name?: string }>;
  };
}

interface GdacsFeature {
  properties?: {
    eventtype?: string;
    eventid?: number;
    episodeid?: number;
    glide?: string;
    name?: string;
    fromdate?: string;
    iso3?: string;
    alertlevel?: string;
    alertscore?: number;
    episodealertscore?: number;
    severitydata?: { severity?: number };
    url?: { report?: string; details?: string };
  };
  geometry?: { coordinates?: number[] };
}

interface GdacsDetail {
  properties?: {
    earthquakedetails?: {
      magnitude?: string | number;
      depth?: string | number;
      shakepop?: string | number;
      rapidpop?: string | number;
      shakepopdescription?: string;
    };
  };
}

/* ─── Small local helpers ────────────────────────────────────────────────── */

/** Keep the stable part of an upstream failure (bodies embed per-request noise). */
function statusLine(reason: string): string {
  return reason.split(" — ")[0];
}

/** Strip HTML down to prose, for GO summaries. */
function plain(html: string | undefined): string | undefined {
  if (!html) return undefined;
  const text = html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text || undefined;
}

/** "5.281" / "5,281" → 5281, or null when it is not a number. */
function counterToInt(raw: string | undefined): number | null {
  if (!raw) return null;
  const n = Number(raw.replace(/[.,\s ]/g, ""));
  return Number.isInteger(n) && n >= 0 ? n : null;
}

function toNum(v: string | number | undefined): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * GET an HTML page through the same disk cache the JSON fetches use.
 *
 * `ingest-lib`'s fetchJson insists on JSON bodies; the citizen tracker is a
 * server-rendered page, so this is the one place the lane fetches text. Same
 * cache keying, same bounded retries, same honest failure shape.
 */
async function fetchText(url: string, label: string): Promise<FetchResult<string>> {
  const cacheFile = path.join(CACHE_DIR, `${createHash("sha1").update(url).digest("hex").slice(0, 20)}.html`);
  if (!REFRESH) {
    try {
      const cached = await fs.readFile(cacheFile, "utf8");
      console.log(`  [cache] ${label}`);
      return { ok: true, data: cached, fromCache: true, url };
    } catch {
      /* miss — go to the network */
    }
  }
  let lastReason = "unknown";
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          accept: "text/html",
          "user-agent": "futuros-odisea/1.5 (colombia crisis suite)",
        },
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) {
        lastReason = `HTTP ${res.status} ${res.statusText}`;
        if (res.status >= 400 && res.status < 500 && res.status !== 429) break;
      } else {
        const body = await res.text();
        await fs.mkdir(CACHE_DIR, { recursive: true });
        await fs.writeFile(cacheFile, body, "utf8");
        console.log(`  [live]  ${label}`);
        return { ok: true, data: body, fromCache: false, url };
      }
    } catch (err) {
      lastReason = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    }
    if (attempt < 3) await new Promise((r) => setTimeout(r, 1500 * attempt));
  }
  console.warn(`  [DOWN]  ${label} → ${lastReason}`);
  return { ok: false, reason: lastReason, url };
}

/* ─── 1 · ReliefWeb ──────────────────────────────────────────────────────── */

async function ingestReliefweb(
  endpoints: string[],
  notes: string[],
): Promise<FeedEntry[]> {
  const entries: FeedEntry[] = [];

  const v1 = await fetchJson<unknown>(RELIEFWEB_V1_PROBE, { label: "reliefweb:v1", attempts: 1, timeoutMs: 30_000 });
  endpoints.push(RELIEFWEB_V1_PROBE);

  const v2 = await fetchJson<{ data?: RwReport[] }>(RELIEFWEB_URL, {
    label: "reliefweb:v2",
    attempts: 1,
    timeoutMs: 30_000,
  });
  endpoints.push(RELIEFWEB_URL);

  if (v2.ok) {
    for (const report of v2.data.data ?? []) {
      const f = report.fields ?? {};
      const org = f.source?.map((s) => s.shortname ?? s.name).filter(Boolean).join(", ") || "ReliefWeb";
      entries.push({
        id: `reliefweb-${report.id}`,
        source: "reliefweb",
        kind: "report",
        title: f.title ?? `ReliefWeb report ${report.id}`,
        org,
        date: (f.date?.created ?? "").slice(0, 10),
        url: f.url ?? `https://reliefweb.int/node/${report.id}`,
        format: f.format?.[0]?.name,
      });
    }
    notes.push(`ReliefWeb v2 respondió: ${entries.length} reportes (appname aprobado).`);
  } else {
    notes.push(
      `ReliefWeb sin filas: v1 ${statusLine(v1.ok ? "OK" : v1.reason)}, v2 ${statusLine(v2.reason)} con appname «futuros-colombia». ` +
        "La v2 exige un appname aprobado por OCHA (trámite humano); la consulta ya es la definitiva y la cobertura se restaura sin tocar código.",
    );
  }
  return entries;
}

/* ─── 2 · IFRC GO ────────────────────────────────────────────────────────── */

async function ingestIfrc(
  endpoints: string[],
  notes: string[],
): Promise<{ entries: FeedEntry[]; appeals: IfrcAppealRow[] }> {
  const entries: FeedEntry[] = [];
  const appeals: IfrcAppealRow[] = [];

  /* Locate the emergency through the search endpoint rather than trusting the
   * hardcoded id blindly: the id is asserted against what the search returns. */
  const searchUrl = `${GO_API}/event/?search=colombia&limit=20&ordering=-disaster_start_date`;
  const search = await fetchJson<GoList<GoEvent>>(searchUrl, { label: "ifrc-go:event-search" });
  endpoints.push(searchUrl);

  let event: GoEvent | undefined;
  if (search.ok) {
    event = search.data.results.find(
      (e) => e.id === GO_EVENT_ID || e.glide === GDACS_GLIDE,
    );
    if (event && event.id !== GO_EVENT_ID) {
      notes.push(`Atención: la búsqueda de GO devolvió la emergencia ${event.id}, no la ${GO_EVENT_ID} esperada.`);
    }
  }

  if (event) {
    entries.push({
      id: `ifrc-event-${event.id}`,
      source: "ifrc",
      kind: "event",
      title: event.name,
      org: "IFRC · Federación Internacional de Sociedades de la Cruz Roja y de la Media Luna Roja",
      date: event.disaster_start_date.slice(0, 10),
      url: GO_EMERGENCY_URL,
      code: event.glide,
      summary: plain(event.summary)?.slice(0, 280),
    });
    notes.push(`Emergencia GO ${event.id} localizada vía búsqueda (GLIDE ${event.glide ?? "n/d"}).`);
  } else {
    notes.push(
      search.ok
        ? `La búsqueda de GO no devolvió la emergencia del sismo (id ${GO_EVENT_ID}).`
        : `La búsqueda de emergencias de GO no respondió: ${statusLine(search.reason)}.`,
    );
  }

  /* Appeals. GO's ?event= filter is advisory, so re-filter on the event link. */
  const appealUrl = `${GO_API}/appeal/?event=${GO_EVENT_ID}&limit=100&ordering=-start_date`;
  const appealRes = await fetchJson<GoList<GoAppeal>>(appealUrl, { label: "ifrc-go:appeals" });
  endpoints.push(appealUrl);

  if (appealRes.ok) {
    const linked = appealRes.data.results.filter((a) => a.event === GO_EVENT_ID);
    for (const a of linked) {
      appeals.push({
        code: a.code,
        name: a.name,
        appeal_type: a.atype_display,
        status: a.status_display,
        start_date: a.start_date.slice(0, 10),
        end_date: a.end_date ? a.end_date.slice(0, 10) : null,
        amount_requested: a.amount_requested ?? null,
        amount_funded: a.amount_funded ?? null,
        currency: "CHF",
        people_targeted: a.num_beneficiaries ?? null,
        event_id: GO_EVENT_ID,
        // Fragment keeps the URL unique per appeal while landing on the emergency page.
        url: `${GO_EMERGENCY_URL}#appeal-${a.code}`,
      });
      entries.push({
        id: `ifrc-appeal-${a.code}`,
        source: "ifrc",
        kind: "appeal",
        title: `${a.name} — ${a.atype_display ?? "Appeal"} ${a.code}`,
        org: "IFRC · Emergency Appeal",
        date: a.start_date.slice(0, 10),
        url: `${GO_EMERGENCY_URL}#appeal-${a.code}`,
        code: a.code,
      });
    }
    notes.push(`${linked.length} llamamiento(s) vinculados a la emergencia ${GO_EVENT_ID}.`);
  } else {
    notes.push(`Los llamamientos de GO no respondieron: ${statusLine(appealRes.reason)}.`);
  }

  /* Situation reports filed against the emergency. */
  const sitrepUrl = `${GO_API}/situation_report/?event=${GO_EVENT_ID}&limit=100&ordering=-created_at`;
  const sitreps = await fetchJson<GoList<GoSitrep>>(sitrepUrl, { label: "ifrc-go:situation-reports" });
  endpoints.push(sitrepUrl);

  if (sitreps.ok) {
    for (const s of sitreps.data.results) {
      entries.push({
        id: `ifrc-sitrep-${s.id}`,
        source: "ifrc",
        kind: "sitrep",
        title: s.name ?? `Situation report ${s.id}`,
        org: orgFromTitle(s.name ?? ""),
        date: (s.created_at ?? "").slice(0, 10),
        // Some attachments carry no (or an empty/relative) document URL; the
        // fragment link to the emergency page keeps those valid and unique.
        url: pickHttpUrl(s.document_url, s.document) ?? `${GO_EMERGENCY_URL}#sitrep-${s.id}`,
      });
    }
    notes.push(`${sitreps.data.results.length} reporte(s) de situación adjuntos.`);
  } else {
    notes.push(`Los reportes de situación de GO no respondieron: ${statusLine(sitreps.reason)}.`);
  }

  return { entries, appeals };
}

/** First value that is a real absolute http(s) URL — GO stores empty strings, not nulls. */
function pickHttpUrl(...candidates: Array<string | null | undefined>): string | undefined {
  for (const c of candidates) {
    if (typeof c === "string" && /^https?:\/\//.test(c.trim())) return c.trim();
  }
  return undefined;
}

/** Pull the filing organisation out of a GO situation-report title. */
function orgFromTitle(title: string): string {
  if (/UNGRD/i.test(title)) return "UNGRD · Unidad Nacional para la Gestión del Riesgo de Desastres";
  if (/OCHA/i.test(title)) return "OCHA · Oficina de Coordinación de Asuntos Humanitarios";
  if (/Cruz Roja|CR\s+Colombiana/i.test(title)) return "Cruz Roja Colombiana";
  if (/CDGRD/i.test(title)) return "CDGRD · Consejo Departamental de Gestión del Riesgo";
  return "IFRC GO (organización no identificada en el título)";
}

/* ─── 3 · GDACS ──────────────────────────────────────────────────────────── */

async function ingestGdacs(
  endpoints: string[],
  notes: string[],
): Promise<{ entries: FeedEntry[]; events: GdacsEventRow[] }> {
  const entries: FeedEntry[] = [];
  const events: GdacsEventRow[] = [];

  const list = await fetchJson<{ features?: GdacsFeature[] }>(GDACS_SEARCH, { label: "gdacs:search" });
  endpoints.push(GDACS_SEARCH);

  if (!list.ok) {
    notes.push(`GDACS no respondió: ${statusLine(list.reason)}.`);
    return { entries, events };
  }

  const features = (list.data.features ?? []).filter((f) => {
    const p = f.properties ?? {};
    return (
      p.eventtype === "EQ" &&
      p.iso3 === "COL" &&
      typeof p.fromdate === "string" &&
      p.fromdate >= "2026-08-01"
    );
  });

  if (features.length === 0) {
    notes.push("GDACS respondió pero sin eventos EQ de Colombia desde 2026-08-01: se hornea vacío.");
    return { entries, events };
  }

  for (const f of features) {
    const p = f.properties ?? {};
    const eventId = p.eventid ?? 0;
    const reportUrl =
      p.url?.report ?? `https://www.gdacs.org/report.aspx?eventid=${eventId}&eventtype=EQ`;

    /* Exposure lives in the per-event detail, not the list. */
    const detailUrl = `https://www.gdacs.org/gdacsapi/api/events/geteventdata?eventtype=EQ&eventid=${eventId}`;
    const detail = await fetchJson<GdacsDetail>(detailUrl, { label: `gdacs:event-${eventId}` });
    endpoints.push(detailUrl);
    const eq = detail.ok ? detail.data.properties?.earthquakedetails : undefined;
    if (!detail.ok) notes.push(`El detalle GDACS del evento ${eventId} no respondió: ${statusLine(detail.reason)}.`);

    events.push({
      event_id: eventId,
      episode_id: p.episodeid ?? 0,
      event_type: "EQ",
      glide: p.glide || undefined,
      name: p.name ?? "Earthquake in Colombia",
      alert_level: p.alertlevel ?? "?",
      alert_score: toNum(p.alertscore),
      episode_alert_score: toNum(p.episodealertscore),
      magnitude: toNum(eq?.magnitude) ?? toNum(p.severitydata?.severity),
      depth_km: toNum(eq?.depth),
      from_date: p.fromdate ?? "",
      exposed_population_shakemap: toNum(eq?.shakepop),
      exposed_population_rapid: toNum(eq?.rapidpop),
      exposure_note: eq?.shakepopdescription,
      lat: f.geometry?.coordinates?.[1] ?? null,
      lng: f.geometry?.coordinates?.[0] ?? null,
      url: reportUrl,
    });

    entries.push({
      id: `gdacs-${eventId}`,
      source: "gdacs",
      kind: "alert",
      title: `${p.name ?? "Earthquake in Colombia"} — alerta ${p.alertlevel ?? "?"}`,
      org: "GDACS · Global Disaster Alert and Coordination System (CE/ONU)",
      date: (p.fromdate ?? "").slice(0, 10),
      url: reportUrl,
      code: p.glide || undefined,
    });
  }

  notes.push(`GDACS: ${events.length} evento(s) EQ de Colombia, alerta ${features[0]?.properties?.alertlevel ?? "?"}.`);
  return { entries, events };
}

/* ─── 4 · Citizen tracker ────────────────────────────────────────────────── */

async function ingestTracker(
  endpoints: string[],
  notes: string[],
): Promise<{ trackers: ExternalTrackerRow[]; status: IngestOutcome["status"] }> {
  const page = await fetchText(TRACKER_URL, "colombiatebusca:home");
  endpoints.push(TRACKER_URL);

  const base: Omit<ExternalTrackerRow, "registered" | "missing" | "located" | "method"> = {
    id: "colombiatebusca",
    name: "Colombia te busca",
    url: TRACKER_URL,
    label_es: "plataforma ciudadana, no oficial",
    official: false,
  };

  if (page.ok) {
    const grab = (cls: string): number | null =>
      counterToInt(
        new RegExp(`${cls}[^>]*>\\s*<strong>([\\d.,\\u00A0]+)</strong>`, "i").exec(page.data)?.[1],
      );
    const registered = grab("stat-total");
    const missing = grab("stat-missing");
    const located = grab("stat-found");
    const updated = /Última actualización\s+([\d/]{8,10}\s+\d{1,2}:\d{2}\s*[AP]M)/i.exec(page.data)?.[1];

    if (registered !== null && missing !== null && located !== null) {
      const sums = missing + located === registered;
      notes.push(
        `Contadores leídos del HTML del sitio: ${registered} registradas, ${missing} por localizar, ${located} localizadas` +
          (updated ? ` (el sitio declara «Última actualización ${updated}»)` : "") +
          (sums ? "." : ` — los contadores del sitio no suman exactamente (${missing}+${located}≠${registered}); se transcriben tal cual.`),
      );
      return {
        trackers: [{ ...base, registered, missing, located, site_updated_text: updated, method: "html_scrape" }],
        status: "live",
      };
    }
    notes.push("El sitio respondió pero los contadores no se encontraron en el HTML; se usa la foto del registro de investigación.");
  } else {
    notes.push(`colombiatebusca.com no respondió (${statusLine(page.reason)}); se usa la foto del registro de investigación.`);
  }

  /* Fallback: the snapshot recorded by the research file on 2026-08-13. */
  notes.push(
    `Foto de investigación del 2026-08-13: ${TRACKER_RESEARCH_SNAPSHOT.registered} registradas, ` +
      `${TRACKER_RESEARCH_SNAPSHOT.missing} por localizar, ${TRACKER_RESEARCH_SNAPSHOT.located} localizadas (col/research-adle-gobierno.md §3.2).`,
  );
  return {
    trackers: [{ ...base, ...TRACKER_RESEARCH_SNAPSHOT, method: "research_snapshot" }],
    status: "manual_cited",
  };
}

/* ─── Main ───────────────────────────────────────────────────────────────── */

async function main(): Promise<void> {
  console.log("[feeds] capa de fuentes situacionales · ReliefWeb + IFRC GO + GDACS + rastreadores ciudadanos");

  const feedEndpoints: string[] = [];
  const feedNotes: string[] = [];

  const reliefweb = await ingestReliefweb(feedEndpoints, feedNotes);
  const ifrc = await ingestIfrc(feedEndpoints, feedNotes);
  const gdacsEndpoints: string[] = [];
  const gdacsNotes: string[] = [];
  const gdacs = await ingestGdacs(gdacsEndpoints, gdacsNotes);
  const trackerEndpoints: string[] = [];
  const trackerNotes: string[] = [];
  const tracker = await ingestTracker(trackerEndpoints, trackerNotes);

  /* ── feeds.json — the unified layer ──────────────────────────────────── */

  const merged = dedupeByUrl(sortFeed([...reliefweb, ...ifrc.entries, ...gdacs.entries]));
  const invalid = merged.filter((e) => feedEntryProblems(e).length > 0);
  if (invalid.length > 0) {
    // A malformed entry is a bug in this script, not a finding about the world.
    throw new Error(
      `[feeds] ${invalid.length} entrada(s) no cumplen el contrato: ${invalid
        .map((e) => `${e.id}(${feedEntryProblems(e).join(",")})`)
        .join("; ")}`,
    );
  }

  const feedStatus: IngestOutcome["status"] = merged.length > 0 ? "live" : "unavailable";
  await writeBaked("feeds.json", "entries", merged, {
    source_note:
      "Feed situacional unificado del sismo: registros de IFRC GO (emergencia 8055, llamamientos y reportes de situación), la alerta GDACS y — cuando OCHA apruebe el appname — los reportes de ReliefWeb. Cada entrada conserva su fuente en «source»; deduplicado por URL.",
    citations: ["col-ifrc-go-emergencia", "col-reliefweb-api", "col-gdacs-eq-2026"],
    ingest: {
      status: feedStatus,
      endpoints: [...feedEndpoints, ...gdacsEndpoints],
      retrieved_at: new Date().toISOString(),
      note: `${merged.length} entradas (reliefweb ${reliefweb.length}, ifrc ${ifrc.entries.length}, gdacs ${gdacs.entries.length}). ${[...feedNotes, ...gdacsNotes].join(" ")}`,
    },
  });

  /* ── ifrc-appeal.json ────────────────────────────────────────────────── */

  const appealStatus: IngestOutcome["status"] = ifrc.appeals.length > 0 ? "live" : "live_empty";
  await writeBaked("ifrc-appeal.json", "appeals", ifrc.appeals, {
    source_note:
      "Llamamientos de emergencia de la IFRC vinculados a la emergencia GO 8055 (Colombia · sismo 2026). Montos en CHF, nunca en COP ni USD; «people_targeted» es población objetivo de la operación, no afectación.",
    citations: ["col-ifrc-go-emergencia"],
    ingest: {
      status: appealStatus,
      endpoints: [`${GO_API}/appeal/?event=${GO_EVENT_ID}&limit=100&ordering=-start_date`],
      retrieved_at: new Date().toISOString(),
      note:
        ifrc.appeals.length > 0
          ? `${ifrc.appeals.length} llamamiento(s): ${ifrc.appeals.map((a) => `${a.code} (${a.currency} ${a.amount_requested ?? "?"} solicitados, ${a.amount_funded ?? "?"} financiados, ${a.people_targeted ?? "?"} personas objetivo)`).join("; ")}.`
          : "La consulta corrió y no devolvió llamamientos vinculados a la emergencia — es un dato, no un error.",
    },
  });

  /* ── gdacs.json ──────────────────────────────────────────────────────── */

  const gdacsStatus: IngestOutcome["status"] = gdacs.events.length > 0 ? "live" : "unavailable";
  await writeBaked("gdacs.json", "events", gdacs.events, {
    source_note:
      "Alerta GDACS del sismo: nivel y puntaje de alerta más la población expuesta modelada (ShakeMap, MMI≥VII). Son salidas de modelo para respuesta temprana, no conteos de afectación observada — la afectación oficial vive en situation-reports.json.",
    citations: ["col-gdacs-eq-2026"],
    ingest: {
      status: gdacsStatus,
      endpoints: gdacsEndpoints,
      retrieved_at: new Date().toISOString(),
      note: gdacsNotes.join(" "),
    },
  });

  /* ── external-trackers.json ──────────────────────────────────────────── */

  await writeBaked("external-trackers.json", "trackers", tracker.trackers, {
    source_note:
      "Contadores públicos de plataformas ciudadanas de búsqueda de personas. colombiatebusca.com es un sitio voluntario, «ciudadana, voluntaria y sin fines de lucro» — NO es un registro oficial y ninguna superficie puede presentarlo como tal. Sus expedientes abiertos multiplican por ~15 la cifra oficial de desaparecidos, y esa brecha es el hallazgo.",
    citations: ["col-colombiatebusca"],
    ingest: {
      status: tracker.status,
      endpoints: trackerEndpoints,
      retrieved_at: new Date().toISOString(),
      note: trackerNotes.join(" "),
    },
  });

  /* ── Citations (append-only upsert into citations-real.json) ─────────── */

  await upsertCitations([
    {
      id: "col-gdacs-eq-2026",
      source: "GDACS · Global Disaster Alert and Coordination System (Comisión Europea / ONU)",
      title: "GDACS — Earthquake in Colombia, alerta roja (evento 1557236, GLIDE EQ-2026-000146-COL)",
      url: gdacs.events[0]?.url ?? "https://www.gdacs.org/report.aspx?eventid=1557236&eventtype=EQ",
      year: 2026,
      retrieved_at: TODAY(),
      license: "GDACS open data · uso libre con atribución",
      covers: ["real/gdacs.json", "real/feeds.json"],
      note: "El puntaje de alerta y la población expuesta (MMI≥VII) son estimaciones de modelo para respuesta temprana, no afectación observada. La magnitud/profundidad de GDACS proviene de NEIC (USGS) y coincide con seismic-events.json.",
    },
    {
      id: "col-colombiatebusca",
      source: "colombiatebusca.com — plataforma ciudadana de búsqueda de personas",
      title: "Colombia te busca — contadores públicos del registro ciudadano (no oficial)",
      url: TRACKER_URL,
      year: 2026,
      retrieved_at: TODAY(),
      license: "Contadores públicos del sitio · plataforma voluntaria sin fines de lucro",
      covers: ["real/external-trackers.json"],
      note: "Plataforma ciudadana, no oficial: registro voluntario construido tras el sismo, que la ciudadanía usa en lugar de la ruta estatal. Se transcriben solo los contadores agregados de su portada — nunca expedientes individuales (PII).",
    },
  ]);

  console.log(
    `[feeds] feeds=${merged.length} appeals=${ifrc.appeals.length} gdacs=${gdacs.events.length} trackers=${tracker.trackers.length}`,
  );
}

await main();
