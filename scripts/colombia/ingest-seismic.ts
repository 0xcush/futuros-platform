/**
 * ingest-seismic.ts — the ground truth under every other Colombia surface.
 *
 * Everything else in this suite is a consequence of one hypocentre. This script
 * fetches it from the USGS FDSN event service, which is the authoritative
 * teleseismic catalogue for an event of this size and needs no key.
 *
 * Two source-shaped facts drive the design:
 *
 *   1. **USGS cannot see the small aftershocks.** Its Colombian detection
 *      threshold is roughly M4.5 teleseismically, so a query that returns three
 *      events is not a quiet sequence — it is a sparse *catalogue*. The
 *      national network (SGC) is what records the M2–M4 swarm. We attempt SGC
 *      and record the outcome; when it is unreachable the file says so rather
 *      than implying the sequence was small.
 *   2. **Magnitude types are not comparable.** The mainshock is `mww` (moment
 *      tensor); the aftershocks are `mb`, which saturates and reads low. Both
 *      are carried with their type so nothing downstream subtracts them.
 *
 * Run: `bun run scripts/colombia/ingest-seismic.ts [--refresh] [--restamp]`
 */

import type { SeismicEvent } from "../../src/lib/colombia-real-data";
import {
  EVENT_WINDOW_END,
  EVENT_WINDOW_START,
  fetchJson,
  haversineKm,
  upsertCitations,
  writeBaked,
  type IngestOutcome,
} from "./lib/ingest-lib";

/** Colombia's land + offshore bounding box, generous enough to catch the Pacific margin. */
const BBOX = { minlat: -4.5, maxlat: 13.5, minlng: -82, maxlng: -66 };

/**
 * Catalogue floor for the query.
 *
 * M3.5 rather than the M4.5 the brief suggested: USGS will not return much
 * below its detection threshold anyway, and asking lower costs nothing while
 * capturing anything it *did* resolve. Raising the floor could only hide events.
 */
const MIN_MAGNITUDE = 3.5;

/**
 * Radius around the epicenter within which a foreign-attributed event is still
 * this sequence. Wide enough to cover the Chocó–Risaralda–Valle corridor,
 * narrow enough to exclude unrelated Venezuelan and Peruvian seismicity that
 * the bounding box unavoidably catches.
 */
const NEARBY_KM = 300;

const USGS_QUERY =
  "https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson" +
  `&starttime=${EVENT_WINDOW_START}&endtime=${EVENT_WINDOW_END}` +
  `&minlatitude=${BBOX.minlat}&maxlatitude=${BBOX.maxlat}` +
  `&minlongitude=${BBOX.minlng}&maxlongitude=${BBOX.maxlng}` +
  `&minmagnitude=${MIN_MAGNITUDE}&orderby=time`;

/**
 * SGC endpoints, tried in order.
 *
 * The Servicio Geológico Colombiano publishes the national catalogue but does
 * not document a stable open API; these are the three host/paths its public
 * seismicity viewer has used. All are attempted, the first success wins, and a
 * total failure is recorded as a gap — not silently dropped.
 */
const SGC_ENDPOINTS = [
  "https://sismo.sgc.gov.co:8080/fdsnws/event/1/query?format=geojson&starttime=2026-08-01&endtime=2026-09-01&minmagnitude=2",
  "https://sismicidad.sgc.gov.co/api/eventos?fechaInicio=2026-08-01&fechaFin=2026-09-01",
  "https://sismologia.sgc.gov.co/api/v1/eventos?desde=2026-08-01&hasta=2026-09-01",
];

interface UsgsFeature {
  id: string;
  properties: {
    mag: number | null;
    magType: string | null;
    place: string | null;
    time: number;
    felt: number | null;
    cdi: number | null;
    mmi: number | null;
    alert: string | null;
    tsunami: number;
    sig: number | null;
    status: string;
    url: string;
    net: string;
  };
  geometry: { coordinates: [number, number, number] };
}

interface UsgsResponse {
  metadata: { count: number };
  features: UsgsFeature[];
}

async function main(): Promise<void> {
  console.log("[seismic] USGS FDSN event catalogue");

  const usgs = await fetchJson<UsgsResponse>(USGS_QUERY, { label: "usgs:fdsn-event" });
  const endpoints: string[] = [USGS_QUERY];

  if (!usgs.ok) {
    // No catalogue, no file content. Record the failure and stop — a seismic
    // file with zero rows and a stated reason is honest; a placeholder is not.
    const outcome: IngestOutcome = {
      status: "unavailable",
      endpoints,
      retrieved_at: new Date().toISOString(),
      note: `USGS FDSN no respondió: ${usgs.reason}. Sin catálogo sísmico en esta corrida.`,
    };
    await writeBaked("seismic-events.json", "events", [], {
      source_note: "Catálogo sísmico USGS. La consulta falló en la última corrida; el archivo queda vacío a propósito.",
      citations: ["col-usgs-fdsn-2026"],
      ingest: outcome,
    });
    await registerCitations(false);
    return;
  }

  const inWindow = usgs.data.features.filter((f) => f.properties.mag !== null);

  // The mainshock is the largest event in the window, not the first — a
  // foreshock ordering would otherwise silently reassign the epicenter.
  const mainshock = inWindow.reduce((a, b) => ((b.properties.mag ?? 0) > (a.properties.mag ?? 0) ? b : a));
  const epicenter = {
    lat: mainshock.geometry.coordinates[1],
    lng: mainshock.geometry.coordinates[0],
  };
  const mainshockTime = mainshock.properties.time;

  // A lat/lng box cannot follow a border, so the bbox also catches Venezuelan
  // and Peruvian events that have nothing to do with this sequence. Keep what
  // USGS attributes to Colombia, plus anything close enough to the epicenter
  // that it shook the affected region regardless of which country it sits in.
  const features = inWindow.filter((f) => {
    const [lng, lat] = f.geometry.coordinates;
    const isColombian = /,\s*Colombia$/i.test(f.properties.place ?? "");
    return isColombian || haversineKm(epicenter, { lat, lng }) <= NEARBY_KM;
  });

  const events: SeismicEvent[] = features
    .map((f): SeismicEvent => {
      const [lng, lat, depth] = f.geometry.coordinates;
      const p = f.properties;
      return {
        event_id: f.id,
        network: p.net,
        time: new Date(p.time).toISOString(),
        magnitude: p.mag as number,
        magnitude_type: p.magType ?? "unknown",
        depth_km: Math.round(depth * 10) / 10,
        lat,
        lng,
        place: p.place ?? "",
        felt: p.felt,
        cdi: p.cdi,
        mmi: p.mmi,
        alert: p.alert,
        tsunami: p.tsunami === 1,
        significance: p.sig,
        review_status: p.status,
        url: p.url,
        is_mainshock: f.id === mainshock.id,
        epicenter_distance_km: haversineKm(epicenter, { lat, lng }),
        hours_after_mainshock: Math.round(((p.time - mainshockTime) / 3_600_000) * 100) / 100,
      };
    })
    .sort((a, b) => a.time.localeCompare(b.time));

  // Try the national network for the dense part of the sequence USGS misses.
  let sgcNote = "";
  for (const endpoint of SGC_ENDPOINTS) {
    const sgc = await fetchJson<unknown>(endpoint, { label: "sgc:catalogo", attempts: 1, timeoutMs: 25_000 });
    endpoints.push(endpoint);
    if (sgc.ok) {
      // Reaching SGC is not the same as parsing it: its schema is undocumented
      // and unversioned. Record the reachability honestly and leave the rows to
      // USGS rather than guessing at field names.
      sgcNote =
        ` SGC respondió en ${endpoint} — su esquema no está documentado, así que las filas siguen siendo de USGS; mapear SGC es la mejora pendiente.`;
      break;
    }
    sgcNote = ` SGC no alcanzable (${sgc.reason.split(":")[0]}); sin réplicas por debajo del umbral de detección telesísmica de USGS (~M4,5).`;
  }

  const aftershocks = events.filter((e) => !e.is_mainshock && e.hours_after_mainshock > 0).length;
  const outcome: IngestOutcome = {
    status: "live",
    endpoints,
    retrieved_at: new Date().toISOString(),
    note:
      `${events.length} eventos M${MIN_MAGNITUDE}+ atribuidos a Colombia (o a menos de ${NEARBY_KM} km del epicentro) ` +
      `en la ventana ${EVENT_WINDOW_START}/${EVENT_WINDOW_END}, de ${inWindow.length} en el bbox regional: ` +
      `sismo principal M${mainshock.properties.mag} (${mainshock.properties.magType}) y ${aftershocks} réplica(s) catalogadas.` +
      sgcNote,
  };

  await writeBaked("seismic-events.json", "events", events, {
    source_note:
      `Catálogo de eventos del USGS FDSN (dominio público), filtrado a Colombia o a ${NEARBY_KM} km del epicentro — el bbox por sí solo arrastra sismicidad venezolana y peruana ajena a esta secuencia. Magnitudes con su tipo: mww del tensor de momento para el sismo principal, mb para las réplicas — no son intercambiables ni restables entre sí.`,
    citations: ["col-usgs-fdsn-2026"],
    ingest: outcome,
  });

  await registerCitations(true);

  console.log(
    `[seismic] principal M${mainshock.properties.mag} ${new Date(mainshockTime).toISOString()} ` +
      `prof ${Math.round(mainshock.geometry.coordinates[2])} km @ ${epicenter.lat}, ${epicenter.lng}`,
  );
}

async function registerCitations(reachedUsgs: boolean): Promise<void> {
  await upsertCitations([
    {
      id: "col-usgs-fdsn-2026",
      source: "USGS · United States Geological Survey",
      title: "FDSN Event Web Service · catálogo de sismos, Colombia, agosto 2026",
      url: "https://earthquake.usgs.gov/earthquakes/eventpage/us6000tjl2",
      year: 2026,
      retrieved_at: new Date().toISOString().slice(0, 10),
      license: "Dominio público (U.S. Government work, 17 U.S.C. §105)",
      covers: ["real/seismic-events.json"],
      note: reachedUsgs
        ? "Consulta FDSN sobre el bbox de Colombia. Es un catálogo telesísmico: por debajo de ~M4,5 no detecta, de modo que el número de réplicas listadas es un piso, no el total ocurrido."
        : "El servicio no respondió en la última corrida; el archivo asociado quedó vacío.",
    },
  ]);
}

await main();
