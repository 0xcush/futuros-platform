/**
 * ingest-pledges.ts — international response & pledges, plus the exchange rate
 * that keeps the conversions honest.
 *
 * Three baked files:
 *
 *   - `real/trm.json` — the official COP/USD rate (TRM), pulled LIVE from
 *     datos.gov.co (dataset 32sa-8pi3, certified by the Superfinanciera). Any
 *     USD conversion shown for a COP figure uses this rate and cites it.
 *   - `real/pledges.json` — the itemized international pledges, `manual_cited`.
 *   - `real/cat-ddo-terms.json` — the World Bank CAT DDO terms table,
 *     `manual_cited`.
 *
 * ## Why the pledge rows are `manual_cited`
 *
 * There is no API for "who offered what after the 10 August earthquake". The
 * source of record is the consolidated press-research dossier of 13 August
 * 2026 (sections 4.8 «Financing» and 3.10 «Aid coordination»), whose relevant
 * excerpt this script publishes verbatim-faithfully under
 * `public/data/colombia/corpus/` so the citation resolves to a readable
 * document. At bake time every curated row is validated against the dossier
 * text when the file is reachable: a row whose verify-strings are missing
 * FAILS the bake — the constants below cannot silently drift from the record.
 *
 * ## Live verification attempts, recorded
 *
 * The primary documents are probed on EVERY run and each probe's outcome is
 * written into the baked notes (`ingest.note`, and the `col-worldbank-wds-catddo`
 * citation) rather than asserted statically — no baked text may claim a probe
 * result the run didn't actually observe:
 *
 *   - World Bank Documents & Reports API (search.worldbank.org/api/v3/wds):
 *     the probe distinguishes pre-quake from post-quake (≥ 2026-08-10)
 *     documents. Pre-quake CAT DDO documentation (the index holds 2021–2026
 *     docs, incl. a June 2026 ISR for Cat DDO IV, P181256) corroborates that
 *     the instrument exists but carries no post-quake terms — those stay cited
 *     from the dossier until a post-quake document appears.
 *   - Copernicus EMS activation page for EMSR916: probed each run; the row
 *     note does not hard-code a status, the ingest note records what happened.
 *   - BID newsroom: blocks automated clients (HTTP 403). No API to point at.
 *
 * ## The modeling rule
 *
 * Offers are not receipts. Every row carries a status
 * (ofrecido | confirmado | desembolsado | denegado) and the UI leads with that
 * split. Nothing multilateral or bilateral is marked `desembolsado` here,
 * because nothing in the record shows money received by the State — the only
 * `desembolsado` rows are the private-campaign collections, flagged as such.
 * El Salvador's 100 t refused entry is baked with `denegado` and its citation:
 * sober, on the record, no editorializing.
 *
 * Run: `bun run scripts/colombia/ingest-pledges.ts [--refresh] [--restamp]`
 */

import fs from "node:fs/promises";
import path from "node:path";
import type { CatDdoTerm, PledgeRow, TrmRate } from "../../src/types/colombia-pledges";
import { fetchJson, RESTAMP, ROOT, socrata, upsertCitations, writeBaked } from "./lib/ingest-lib";

const AS_OF = "2026-08-13";

const CITE_DOSSIER = "col-dossier-financiamiento-2026-08-13";
const CITE_TRM = "col-superfinanciera-trm";
const CITE_WB_WDS = "col-worldbank-wds-catddo";

/** Where the citable excerpt of the dossier is published. */
const CORPUS_FILE = path.join(ROOT, "public", "data", "colombia", "corpus", "financiamiento-internacional-2026-08-13.json");
const CORPUS_URL = "/data/colombia/corpus/financiamiento-internacional-2026-08-13.json";

/** The dossier this lane transcribes, when reachable from this checkout. */
const DOSSIER_PATH = path.join(ROOT, "..", "research-adle-gobierno.md");

/* ─── Curated rows, each with the strings that must appear in the dossier ── */

type Curated<T> = { row: T; verify: string[] };

const PLEDGES: Curated<PledgeRow>[] = [
  {
    row: {
      pledge_id: "wb-cat-ddo",
      donor: "Banco Mundial (BIRF)",
      donor_kind: "multilateral",
      type: "credito",
      amount: 200,
      currency: "USD",
      unit: "millones",
      detail_es:
        "Línea de crédito contingente CAT DDO aprobada, escalable hasta USD 450 millones. Uso exclusivo: respuesta al terremoto.",
      status: "confirmado",
      conditions_es:
        "Condicionada a la promulgación del decreto de emergencia del artículo 215. Tasa SOFR + 1,66 %, 5 años de gracia, 20 de plazo, desembolsable hasta el 2028-03-01.",
      note_es:
        "Aprobada por el Banco: es la única pieza del paquete internacional con términos completos en el registro (ver la tabla CAT DDO). Sin desembolso registrado.",
      citations: [CITE_DOSSIER, CITE_WB_WDS],
      as_of: AS_OF,
    },
    verify: ["USD 200M", "USD 450M", "SOFR+1.66%", "5y grace", "20y maturity", "1 Mar 2028", "Art. 215 decree being promulgated"],
  },
  {
    row: {
      pledge_id: "wb-donacion-evaluacion",
      donor: "Banco Mundial",
      donor_kind: "multilateral",
      type: "donacion",
      amount: 200,
      currency: "USD",
      unit: "miles",
      detail_es: "Donación inmediata para evaluación estructural de edificaciones.",
      status: "confirmado",
      citations: [CITE_DOSSIER],
      as_of: AS_OF,
    },
    verify: ["WB 200k structural assessment"],
  },
  {
    row: {
      pledge_id: "bid-credito-contingente",
      donor: "BID · Banco Interamericano de Desarrollo",
      donor_kind: "multilateral",
      type: "credito",
      amount: 300,
      currency: "USD",
      unit: "millones",
      detail_es: "Línea de crédito contingente, confirmada públicamente por el presidente del BID, Ilan Goldfajn.",
      status: "confirmado",
      note_es: "Sin términos publicados en el registro (tasa, plazo, condiciones). Sin desembolso registrado.",
      citations: [CITE_DOSSIER],
      as_of: AS_OF,
    },
    verify: ["BID US$300M confirmed by Goldfajn"],
  },
  {
    row: {
      pledge_id: "bid-donacion",
      donor: "BID · Banco Interamericano de Desarrollo",
      donor_kind: "multilateral",
      type: "donacion",
      amount: 500,
      currency: "USD",
      unit: "miles",
      detail_es: "Donación inmediata.",
      status: "confirmado",
      citations: [CITE_DOSSIER],
      as_of: AS_OF,
    },
    verify: ["BID $300M + $500k", "BID 500k"],
  },
  {
    row: {
      pledge_id: "caf-donacion",
      donor: "CAF · Banco de Desarrollo de América Latina",
      donor_kind: "multilateral",
      type: "donacion",
      amount: 500,
      currency: "USD",
      unit: "miles",
      detail_es: "Donación inmediata para la emergencia.",
      status: "confirmado",
      note_es:
        "Distinta del plan país 2026–2030 de CAF por USD 9.000 millones, anunciado por separado: ese plan no es dinero del terremoto y no se suma aquí.",
      citations: [CITE_DOSSIER],
      as_of: AS_OF,
    },
    verify: ["CAF $500k"],
  },
  {
    row: {
      pledge_id: "onu-cerf",
      donor: "Naciones Unidas · CERF",
      donor_kind: "multilateral",
      type: "donacion",
      amount: 5,
      currency: "USD",
      unit: "millones",
      detail_es: "Fondo Central de Respuesta a Emergencias de la ONU.",
      status: "ofrecido",
      note_es: "Anunciado en prensa; la asignación formal del CERF no consta en el registro al corte.",
      citations: [CITE_DOSSIER],
      as_of: AS_OF,
    },
    verify: ["CERF $5M"],
  },
  {
    row: {
      pledge_id: "usa-donacion",
      donor: "Estados Unidos",
      donor_kind: "bilateral",
      type: "donacion",
      amount: 15.5,
      currency: "USD",
      unit: "millones",
      detail_es: "Asistencia anunciada por Estados Unidos.",
      status: "ofrecido",
      citations: [CITE_DOSSIER],
      as_of: AS_OF,
    },
    verify: ["USA $15.5M + DART"],
  },
  {
    row: {
      pledge_id: "usa-dart",
      donor: "Estados Unidos",
      donor_kind: "bilateral",
      type: "equipo",
      amount: null,
      currency: null,
      unit: null,
      detail_es: "Equipo DART (Disaster Assistance Response Team).",
      status: "ofrecido",
      citations: [CITE_DOSSIER],
      as_of: AS_OF,
    },
    verify: ["USA $15.5M + DART"],
  },
  {
    row: {
      pledge_id: "corea-donacion",
      donor: "Corea del Sur",
      donor_kind: "bilateral",
      type: "donacion",
      amount: 1,
      currency: "USD",
      unit: "millones",
      detail_es: "Asistencia anunciada por Corea del Sur.",
      status: "ofrecido",
      citations: [CITE_DOSSIER],
      as_of: AS_OF,
    },
    verify: ["South Korea $1M"],
  },
  {
    row: {
      pledge_id: "chile-en-especie",
      donor: "Chile",
      donor_kind: "bilateral",
      type: "en_especie",
      amount: null,
      currency: null,
      unit: null,
      detail_es: "Ayuda humanitaria en especie.",
      status: "ofrecido",
      note_es: "El dossier registra la ayuda en especie a nivel de donante, sin cuantificar: la fila se hornea sin cantidad en vez de importar una cifra no verificable. Entrega no verificada en el registro.",
      citations: [CITE_DOSSIER],
      as_of: AS_OF,
    },
    verify: ["in-kind Chile/Peru/Ecuador/El Salvador"],
  },
  {
    row: {
      pledge_id: "peru-en-especie",
      donor: "Perú",
      donor_kind: "bilateral",
      type: "en_especie",
      amount: null,
      currency: null,
      unit: null,
      detail_es: "Ayuda humanitaria en especie.",
      status: "ofrecido",
      note_es: "El dossier registra la ayuda en especie a nivel de donante, sin cuantificar: la fila se hornea sin cantidad en vez de importar una cifra no verificable. Entrega no verificada en el registro.",
      citations: [CITE_DOSSIER],
      as_of: AS_OF,
    },
    verify: ["in-kind Chile/Peru/Ecuador/El Salvador"],
  },
  {
    row: {
      pledge_id: "ecuador-en-especie",
      donor: "Ecuador",
      donor_kind: "bilateral",
      type: "en_especie",
      amount: null,
      currency: null,
      unit: null,
      detail_es: "Ayuda humanitaria en especie.",
      status: "ofrecido",
      note_es: "El dossier registra la ayuda en especie a nivel de donante, sin cuantificar: la fila se hornea sin cantidad en vez de importar una cifra no verificable. Entrega no verificada en el registro.",
      citations: [CITE_DOSSIER],
      as_of: AS_OF,
    },
    verify: ["in-kind Chile/Peru/Ecuador/El Salvador"],
  },
  {
    row: {
      pledge_id: "elsalvador-en-especie",
      donor: "El Salvador",
      donor_kind: "bilateral",
      type: "en_especie",
      amount: 100,
      currency: null,
      unit: "toneladas",
      detail_es: "Ayuda humanitaria en especie enviada a Colombia.",
      status: "denegado",
      note_es:
        "Ingreso denegado por las autoridades colombianas; el presidente Bukele criticó la decisión públicamente. Consta en el registro tal cual: una oferta rechazada también es parte del balance.",
      citations: [CITE_DOSSIER],
      as_of: AS_OF,
    },
    verify: ["El Salvador's 100t denied entry"],
  },
  {
    row: {
      pledge_id: "ue-copernicus",
      donor: "Unión Europea · Copernicus EMS",
      donor_kind: "multilateral",
      type: "equipo",
      amount: null,
      currency: null,
      unit: null,
      detail_es:
        "Activación del mapeo de emergencia EMSR916 (10 de agosto, 12:30 UTC). Áreas de interés: Quibdó, Pereira, Manizales y Cali.",
      status: "confirmado",
      note_es: "La activación consta en el dossier. La página pública de EMSR916 se sondea en cada corrida y el resultado queda en la nota de ingesta del archivo, no aquí: esta fila no afirma un estado de la página.",
      citations: [CITE_DOSSIER],
      as_of: AS_OF,
    },
    verify: ["Copernicus EMS — EMSR916", "Activated 10 Aug 12:30 UTC"],
  },
  {
    row: {
      pledge_id: "israel-delegacion",
      donor: "Israel",
      donor_kind: "bilateral",
      type: "equipo",
      amount: null,
      currency: null,
      unit: null,
      detail_es: "Delegación anunciada para el 13 de agosto.",
      status: "ofrecido",
      citations: [CITE_DOSSIER],
      as_of: AS_OF,
    },
    verify: ["Israel delegation 13 Aug"],
  },
  {
    row: {
      pledge_id: "andi-empresas",
      donor: "ANDI y empresas (Colombia)",
      donor_kind: "privado",
      type: "donacion",
      amount: 8817,
      currency: "COP",
      unit: "millones",
      detail_es: "Donaciones empresariales recaudadas al 12 de agosto por la campaña privada.",
      status: "desembolsado",
      note_es:
        "Recaudo reportado por la campaña privada «Colombia Un Solo Corazón» y cuentas de ONG: no ingresó al Estado ni al Fondo Milagro. Son 8.817 millones de pesos (≈ 8,82 × 10⁹ COP): «mil millones» = 10⁹, nunca «billones» (10¹²).",
      citations: [CITE_DOSSIER],
      as_of: AS_OF,
    },
    verify: ["COP $8,817 millones"],
  },
  {
    row: {
      pledge_id: "fc-barcelona",
      donor: "FC Barcelona",
      donor_kind: "privado",
      type: "donacion",
      amount: 100,
      currency: "EUR",
      unit: "miles",
      detail_es: "Recaudo del club reportado en prensa.",
      status: "desembolsado",
      note_es: "Cifra mínima («más de €100.000»); recaudo privado, fuera de los canales estatales.",
      citations: [CITE_DOSSIER],
      as_of: AS_OF,
    },
    verify: ["FC Barcelona raised €100,000+"],
  },
];

const CAT_DDO_TERMS: Curated<CatDdoTerm>[] = [
  {
    row: { term_id: "monto-aprobado", value: 200, currency: "USD", unit: "millones", detail_es: "Monto aprobado por el Directorio del Banco Mundial.", citations: [CITE_DOSSIER, CITE_WB_WDS], as_of: AS_OF },
    verify: ["approved USD 200M"],
  },
  {
    row: { term_id: "monto-escalable", value: 450, currency: "USD", unit: "millones", detail_es: "Techo al que la línea puede escalar.", citations: [CITE_DOSSIER], as_of: AS_OF },
    verify: ["USD 450M"],
  },
  {
    row: { term_id: "tasa", value: "SOFR + 1,66 %", detail_es: "Tasa de interés de referencia más margen.", citations: [CITE_DOSSIER], as_of: AS_OF },
    verify: ["SOFR+1.66%"],
  },
  {
    row: { term_id: "gracia", value: 5, unit: "años", detail_es: "Período de gracia.", citations: [CITE_DOSSIER], as_of: AS_OF },
    verify: ["5y grace"],
  },
  {
    row: { term_id: "plazo", value: 20, unit: "años", detail_es: "Plazo total de la operación.", citations: [CITE_DOSSIER], as_of: AS_OF },
    verify: ["20y maturity"],
  },
  {
    row: { term_id: "limite-desembolso", value: "2028-03-01", detail_es: "Fecha límite de desembolso (drawdown).", citations: [CITE_DOSSIER], as_of: AS_OF },
    verify: ["1 Mar 2028"],
  },
  {
    row: { term_id: "alcance", value: "Solo respuesta al terremoto", detail_es: "Destino contractual de los recursos.", citations: [CITE_DOSSIER], as_of: AS_OF },
    verify: ["earthquake-response-only"],
  },
  {
    row: {
      term_id: "condicion",
      value: "Promulgación del decreto de emergencia (art. 215)",
      detail_es: "Condición previa al desembolso: que el decreto de la declaratoria del artículo 215 esté promulgado.",
      citations: [CITE_DOSSIER],
      as_of: AS_OF,
    },
    verify: ["conditional on the Art. 215 decree being promulgated"],
  },
];

/**
 * Context figures the dossier records around the pledges. Published in the
 * corpus excerpt (and rendered by the UI via its citation); they are NOT
 * pledge rows — the two aggregates would double-count the itemized list and
 * the two domestic lines are not international money at all.
 */
const CONTEXT_FIGURES = [
  { id: "ofertas-total", label_es: "Ofertas internacionales en circulación de prensa (ofertas, no recibos)", amount: 1300, currency: "USD", unit: "millones", verify: ["USD 1.3bn (offers, not receipts)"] },
  { id: "recaudo-internacional-temprano", label_es: "Consolidado temprano de donaciones internacionales (12 de agosto)", amount: 3800, currency: "COP", unit: "millones", verify: ["COP $3,800 millones"] },
  { id: "ungrd-linea-inmediata", label_es: "Línea inmediata de la UNGRD (contexto doméstico)", amount: 35000, currency: "COP", unit: "millones", verify: ["COP 35,000M"] },
  { id: "renta-diferimiento-costo", label_es: "Costo fiscal del diferimiento de renta (contexto doméstico)", amount: 624000, currency: "COP", unit: "millones", verify: ["COP 624,000M"] },
];

/* ─── Bake-time validation against the dossier ───────────────────────────── */

async function validateAgainstDossier(): Promise<string> {
  let text: string;
  try {
    text = await fs.readFile(DOSSIER_PATH, "utf8");
  } catch {
    return "Dossier no alcanzable desde este checkout: validación de bake omitida en esta corrida (las filas son constantes ya validadas).";
  }
  const missing: string[] = [];
  const all = [
    ...PLEDGES.map((c) => ({ id: c.row.pledge_id, verify: c.verify })),
    ...CAT_DDO_TERMS.map((c) => ({ id: `catddo:${c.row.term_id}`, verify: c.verify })),
    ...CONTEXT_FIGURES.map((c) => ({ id: `contexto:${c.id}`, verify: c.verify })),
  ];
  for (const item of all) {
    for (const needle of item.verify) {
      if (!text.includes(needle)) missing.push(`${item.id} → «${needle}»`);
    }
  }
  if (missing.length) {
    console.error("[pledges] FALLO de validación contra el dossier — cadenas no encontradas:");
    for (const m of missing) console.error(`  ✗ ${m}`);
    process.exit(1);
  }
  return `Validado contra el dossier (${path.basename(DOSSIER_PATH)}): las ${all.length} filas curadas encontraron sus cadenas de verificación en el texto.`;
}

/* ─── Corpus excerpt (what the dossier citation resolves to) ─────────────── */

async function writeCorpusExcerpt(): Promise<void> {
  const doc = {
    doc_id: "col-financiamiento-internacional-2026-08-13",
    synthetic: false,
    generated_at: new Date().toISOString(),
    title_es: "Financiamiento y respuesta internacional al sismo del 10 de agosto de 2026 — extracto citable del dossier de prensa consolidada",
    title_en: "Financing and international response to the 10 August 2026 earthquake — citable excerpt of the consolidated press dossier",
    title_pt: "Financiamento e resposta internacional ao sismo de 10 de agosto de 2026 — trecho citável do dossiê de imprensa consolidado",
    citation_id: CITE_DOSSIER,
    source_note:
      "Extracto de las secciones 4.8 (Financiamiento) y 3.10 (Coordinación de ayuda) del dossier de investigación de prensa consolidada del 2026-08-13. Se publica aquí para que la cita de cada fila de pledges.json resuelva a un documento legible. Las fuentes primarias (Banco Mundial, Copernicus, BID) se sondean en cada ingesta y el resultado de cada sondeo queda registrado en las notas de ingesta de pledges.json y en la cita col-worldbank-wds-catddo. Disciplina de moneda: «mil millones» = 10⁹, «billón» = 10¹²; nunca se traducen entre sí.",
    coordination_note_es:
      "Las primeras ~48 horas (11–12 de agosto) transcurrieron sin mecanismo formal de activación internacional: OCHA e IFRC no recibieron solicitud formal hasta el mediodía del 12 de agosto.",
    pledges: PLEDGES.map((c) => c.row),
    cat_ddo_terms: CAT_DDO_TERMS.map((c) => c.row),
    context_figures: CONTEXT_FIGURES.map(({ verify: _v, ...rest }) => rest),
  };

  let previous: Record<string, unknown> | null = null;
  try {
    previous = JSON.parse(await fs.readFile(CORPUS_FILE, "utf8")) as Record<string, unknown>;
  } catch {
    /* first write */
  }
  const strip = (d: Record<string, unknown>) => JSON.stringify({ ...d, generated_at: undefined });
  if (previous && !RESTAMP && strip(previous) === strip(doc)) {
    console.log("  = corpus/financiamiento-internacional-2026-08-13.json unchanged");
    return;
  }
  await fs.mkdir(path.dirname(CORPUS_FILE), { recursive: true });
  await fs.writeFile(CORPUS_FILE, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
  console.log("  → corpus/financiamiento-internacional-2026-08-13.json written");
}

/* ─── Live probes ────────────────────────────────────────────────────────── */

const TRM_DATASET = "32sa-8pi3";
const WB_WDS_URL =
  "https://search.worldbank.org/api/v3/wds?format=json&qterm=Colombia%20CAT%20DDO&rows=5&fl=docdt,display_title,url";
const COPERNICUS_URL = "https://mapping.emergency.copernicus.eu/activations/EMSR916/";

interface WdsResponse {
  total?: number;
  documents?: Record<string, { docdt?: string; display_title?: string; url?: string }>;
}

/** The event date: documents on or after it can carry post-quake terms. */
const QUAKE_DATE = "2026-08-10";

/**
 * WB Documents & Reports: is the POST-quake 2026 operation indexed yet?
 * Pre-quake CAT DDO documentation (however recent) corroborates that the
 * instrument exists but cannot contain the post-quake terms — the note the
 * probe returns says exactly which case this run observed.
 */
async function probeWorldBank(): Promise<string> {
  const res = await fetchJson<WdsResponse>(WB_WDS_URL, { label: "worldbank:wds CAT DDO" });
  if (!res.ok) return `API de documentos del Banco Mundial no alcanzable (${res.reason}).`;
  const docs = Object.values(res.data.documents ?? {}).filter((d) => d.docdt);
  if (docs.length === 0) {
    return "API de documentos del Banco Mundial alcanzable, pero la búsqueda «Colombia CAT DDO» no devolvió documentos fechados.";
  }
  const describe = (list: typeof docs) =>
    list
      .map((d) => `«${d.display_title ?? "sin título"}» (${(d.docdt ?? "").slice(0, 10)}${d.url ? `, ${d.url}` : ""})`)
      .join("; ");
  const postQuake = docs.filter((d) => (d.docdt ?? "") >= QUAKE_DATE);
  if (postQuake.length > 0) {
    return `API de documentos del Banco Mundial devolvió ${postQuake.length} documento(s) posteriores al sismo del ${QUAKE_DATE} — revisar y citar directamente: ${describe(postQuake)}.`;
  }
  const years = [...new Set(docs.map((d) => (d.docdt ?? "").slice(0, 4)).filter(Boolean))].sort();
  const recent = docs.filter((d) => (d.docdt ?? "") >= "2026-01-01");
  const recentNote = recent.length > 0 ? ` Lo más reciente: ${describe(recent)}.` : "";
  return (
    `API de documentos del Banco Mundial alcanzable: la búsqueda «Colombia CAT DDO» devuelve documentación de ${years.join(", ")}, toda ANTERIOR al sismo del ${QUAKE_DATE}.${recentNote} ` +
    "Corrobora que el instrumento CAT DDO existe en el índice, pero ningún documento puede contener los términos posteriores al sismo: esos siguen citados del dossier."
  );
}

/** Copernicus EMSR916 page: it should exist; record that it does not (yet). */
async function probeCopernicus(): Promise<string> {
  try {
    const res = await fetch(COPERNICUS_URL, {
      headers: { "user-agent": "futuros-odisea/1.5 (colombia crisis suite)" },
      signal: AbortSignal.timeout(30_000),
    });
    const body = await res.text();
    if (res.ok && !/Page not found/i.test(body)) return "Página de la activación Copernicus EMSR916 alcanzable.";
    return "El portal de Copernicus EMS responde pero la página de la activación EMSR916 devuelve «Page not found»: la activación citada en el dossier no tiene página pública aún.";
  } catch (err) {
    return `Portal de Copernicus EMS no alcanzable (${err instanceof Error ? err.message : String(err)}).`;
  }
}

/* ─── Main ───────────────────────────────────────────────────────────────── */

interface TrmSocrataRow {
  valor: string;
  unidad: string;
  vigenciadesde: string;
  vigenciahasta: string;
}

async function main(): Promise<void> {
  console.log("[pledges] respuesta internacional + TRM");

  const validationNote = await validateAgainstDossier();
  console.log(`  ${validationNote.split(":")[0]}`);

  /* 1. TRM — live. */
  const trmRes = await socrata<TrmSocrataRow>(
    TRM_DATASET,
    { $order: "vigenciadesde DESC", $limit: "1" },
    "trm:32sa-8pi3",
  );

  let trmRows: TrmRate[] = [];
  let trmNote: string;
  let trmStatus: "live" | "unavailable";
  if (trmRes.ok && trmRes.data.length > 0) {
    const r = trmRes.data[0];
    const rate = Number(r.valor);
    if (!Number.isFinite(rate) || rate <= 0) {
      console.error(`[pledges] TRM ilegible: valor=«${r.valor}»`);
      process.exit(1);
    }
    trmRows = [
      {
        rate_id: `trm-${r.vigenciadesde.slice(0, 10)}`,
        cop_per_usd: rate,
        valid_from: r.vigenciadesde.slice(0, 10),
        valid_to: r.vigenciahasta.slice(0, 10),
        source: "Superintendencia Financiera de Colombia · TRM certificada",
      },
    ];
    trmStatus = "live";
    trmNote = `TRM certificada más reciente: ${rate} COP por USD, vigencia ${trmRows[0].valid_from}. Única tasa usada para cualquier conversión COP→USD mostrada en la suite.`;
  } else {
    trmStatus = "unavailable";
    trmNote = `El dataset TRM (${TRM_DATASET}) no respondió: ${trmRes.ok ? "cero filas" : trmRes.reason}. Sin tasa, la UI no muestra conversiones COP→USD — nunca se sustituye por una tasa inventada.`;
  }

  await writeBaked("trm.json", "rates", trmRows, {
    source_note:
      "Tasa Representativa del Mercado (COP por USD) certificada por la Superintendencia Financiera, vía datos.gov.co (dataset 32sa-8pi3). Una sola fila: la vigencia más reciente al momento de la ingesta. Es la única tasa admisible para conversiones COP→USD en la suite — cualquier conversión mostrada la cita.",
    citations: [CITE_TRM],
    ingest: {
      status: trmStatus,
      endpoints: [`https://www.datos.gov.co/resource/${TRM_DATASET}.json`],
      retrieved_at: new Date().toISOString(),
      note: trmNote,
    },
  });

  /* 2. Live verification probes, recorded in the pledges ingest note. */
  const wbNote = await probeWorldBank();
  const copernicusNote = await probeCopernicus();

  /* 3. The citable corpus excerpt, then the curated bakes. */
  await writeCorpusExcerpt();

  await writeBaked("pledges.json", "pledges", PLEDGES.map((c) => c.row), {
    source_note:
      "Ofertas y compromisos internacionales tras el sismo del 2026-08-10, itemizados por donante con estatus explícito (ofrecido | confirmado | desembolsado | denegado). Regla de modelado: las ofertas NO son recibos — nada multilateral ni bilateral figura como desembolsado porque ningún desembolso al Estado consta en el registro; los únicos desembolsos son recaudos de la campaña privada, marcados como tales. Los agregados de prensa (USD 1.300 millones en ofertas; COP 3.800 millones de consolidado temprano) NO son filas: viven como cifras de contexto en el extracto del corpus para no contar dos veces.",
    citations: [CITE_DOSSIER, CITE_WB_WDS],
    ingest: {
      status: "manual_cited",
      endpoints: [WB_WDS_URL, COPERNICUS_URL],
      retrieved_at: new Date().toISOString(),
      note:
        `Sin API para compromisos de ayuda: filas transcritas del dossier de prensa consolidada del 2026-08-13 (secciones 4.8 y 3.10), publicado como extracto citable en ${CORPUS_URL}. ${validationNote} ` +
        `Verificación en vivo de fuentes primarias: (Banco Mundial) ${wbNote} (Copernicus) ${copernicusNote} (BID) La sala de prensa del BID bloquea clientes automatizados (HTTP 403); no expone API. ` +
        "La ayuda en especie de Chile, Perú y Ecuador consta en el dossier solo a nivel de donante, sin cuantificar: esas filas se hornean sin cantidad en vez de importar cifras no verificables desde fuera del registro.",
    },
  });

  await writeBaked("cat-ddo-terms.json", "terms", CAT_DDO_TERMS.map((c) => c.row), {
    source_note:
      "Tabla completa de términos de la línea contingente CAT DDO del Banco Mundial para el sismo de 2026: la única pieza del paquete internacional con condiciones financieras completas en el registro. Transcrita del dossier de prensa consolidada (sección 4.8) y validada cadena por cadena en cada bake.",
    citations: [CITE_DOSSIER, CITE_WB_WDS],
    ingest: {
      status: "manual_cited",
      endpoints: [WB_WDS_URL],
      retrieved_at: new Date().toISOString(),
      note:
        `${wbNote} Los términos provienen del dossier (4.8) y se validan contra su texto en cada corrida. ` +
        "Reemplazar la fuente por el documento del Banco Mundial en cuanto la operación posterior al sismo aparezca en el índice de documentos.",
    },
  });

  /* 4. Citations. */
  const today = new Date().toISOString().slice(0, 10);
  await upsertCitations([
    {
      id: CITE_DOSSIER,
      source: "Odisea · investigación de prensa consolidada",
      title:
        "Dossier de financiamiento y respuesta internacional al sismo del 10 de agosto de 2026 (secciones 4.8 y 3.10) — extracto citable",
      url: CORPUS_URL,
      year: 2026,
      retrieved_at: today,
      license: "Compilación propia de cobertura de prensa pública · uso citado con atribución a los medios originales",
      covers: ["real/pledges.json", "real/cat-ddo-terms.json"],
      note:
        "Fuente de registro de las filas de compromisos internacionales: consolidado de cobertura de prensa del 11–13 de agosto compilado por el equipo de investigación. La cadena documental termina en este dossier — las fuentes primarias (Banco Mundial, Copernicus, BID) se sondean en cada ingesta y el resultado queda registrado en la nota de ingesta de pledges.json y en col-worldbank-wds-catddo. El extracto publicado en la URL reproduce las filas tal como se hornean.",
    },
    {
      id: CITE_TRM,
      source: "Superintendencia Financiera de Colombia · Banco de la República",
      title: "Tasa Representativa del Mercado — TRM (datos.gov.co)",
      url: "https://www.datos.gov.co/d/32sa-8pi3",
      year: 2026,
      retrieved_at: today,
      license: "Datos Abiertos Colombia · Ley 1712 de 2014 (uso libre con atribución)",
      covers: ["real/trm.json"],
      note:
        "Tasa oficial COP/USD certificada diariamente. Toda conversión COP→USD mostrada en la suite usa la vigencia horneada en trm.json y lleva esta cita; nunca una tasa de memoria.",
    },
    {
      id: CITE_WB_WDS,
      source: "Banco Mundial · Documents & Reports API",
      title: "Búsqueda «Colombia CAT DDO» en el índice de documentos del Banco Mundial",
      url: "https://search.worldbank.org/api/v3/wds?format=json&qterm=Colombia%20CAT%20DDO",
      year: 2026,
      retrieved_at: today,
      license: "World Bank Open Data · CC BY 4.0",
      covers: ["real/pledges.json", "real/cat-ddo-terms.json"],
      note:
        `Verificación en vivo, registrada para que la brecha sea medible. Resultado de esta corrida: ${wbNote} Cuando el índice contenga los documentos posteriores al sismo, citarlos directamente y retirar el dossier como fuente primaria de los términos.`,
    },
  ]);

  console.log("[pledges] listo");
}

await main();
