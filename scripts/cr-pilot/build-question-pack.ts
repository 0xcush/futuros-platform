#!/usr/bin/env bun
/**
 * build-question-pack.ts — el pack de preguntas de actores del piloto.
 *
 * 15 preguntas que una municipalidad, una ASADA o una cooperativa de Nosara
 * haría de verdad. Lo que hace útil al pack no es la lista: es que el estado
 * de cada pregunta (`live` / `partial` / `cant-answer`) **se calcula** a partir
 * de las celdas que este PR realmente cargó, no se escribe a mano.
 *
 * Cada pregunta declara `requires: [cell_id]`. El estado sale de ahí:
 *
 *   live        todas sus celdas existen y tienen valor
 *   partial     todas existen, pero alguna trae advertencia (confianza baja,
 *               unidad no declarada) — se puede responder con salvedad explícita
 *   cant-answer alguna celda es un hueco declarado, o no existe en el corte
 *
 * Si alguien borra una celda o una fuente deja de responder, el pack se vuelve
 * a generar y las preguntas afectadas caen solas a `cant-answer`. Es la
 * propiedad que impide que el pack prometa lo que el dato ya no sostiene.
 *
 *   bun run scripts/cr-pilot/build-question-pack.ts
 *
 * Salidas: public/data/cr-pilot/nosara/question-pack.json (consumible por chat
 * o por una superficie de pack) y docs/plataforma/cr-pilot-nosara-preguntas.md
 * (la versión legible para llevar a una reunión).
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../..", import.meta.url).pathname;
const SLICE = join(ROOT, "public", "data", "cr-pilot", "nosara");

type Audience = "municipalidad" | "asada" | "cooperativa" | "regulador";

interface QuestionDef {
  id: string;
  question_es: string;
  audience: Audience[];
  /** cell_id de public/data/cr-pilot/nosara/cells.json. */
  requires: string[];
  /** Por qué esta pregunta importa para una decisión real. */
  why_es: string;
  /** Cómo se responde con las celdas requeridas (o por qué no se puede). */
  answer_shape_es: string;
}

const QUESTIONS: QuestionDef[] = [
  {
    id: "q01-asadas-operadores",
    question_es: "¿Cuántos acueductos comunales (ASADAS) operan en el distrito de Nosara y quiénes son?",
    audience: ["municipalidad", "asada", "regulador"],
    requires: ["nosara.asadas_operadores"],
    why_es:
      "En Nosara el agua potable no la presta la municipalidad. Saber cuántos operadores hay es el primer paso de cualquier conversación de inversión o de regulación hídrica.",
    answer_shape_es:
      "Conteo y listado nominal desde el padrón oficial de entes operadores delegados del AyA, con el código de cada uno.",
  },
  {
    id: "q02-poblacion-abastecida",
    question_es: "¿Cuánta población abastecen en conjunto las ASADAS del distrito?",
    audience: ["municipalidad", "asada", "regulador"],
    requires: ["nosara.poblacion_abastecida_asadas", "nosara.servicios_abastecidos_asadas"],
    why_es:
      "Es el único denominador poblacional disponible hoy para Nosara, y hay que decir en voz alta que mide población servida declarada al AyA, no población censal.",
    answer_shape_es:
      "Suma del campo Poblacion_Abastecida por operador, con la advertencia de que no sustituye al censo.",
  },
  {
    id: "q03-comunidades",
    question_es: "¿Qué comunidades del distrito están cubiertas por acueducto comunal y cuáles tienen hidrantes?",
    audience: ["municipalidad", "asada"],
    requires: ["nosara.comunidades_abastecidas"],
    why_es:
      "Da el grano sub-distrital (Playa Guiones, Playa Pelada, Santa Marta, Arenales…) que ninguna otra capa pública ofrece, y la presencia de hidrantes es un insumo directo de gestión de riesgo.",
    answer_shape_es:
      "Listado de comunidades del padrón AyA con su operador y el campo Tiene_Hidrantes.",
  },
  {
    id: "q04-fuentes-agua",
    question_es: "¿Cuántas fuentes de agua tienen registradas las ASADAS del distrito?",
    audience: ["asada", "regulador", "cooperativa"],
    requires: ["nosara.fuentes_agua_asadas"],
    why_es:
      "El número de fuentes acota cuánta redundancia tiene el sistema ante una sequía. Es la pregunta previa a cualquier discusión sobre nuevas perforaciones.",
    answer_shape_es:
      "Suma del campo Cantidad_Fuentes. El padrón no dice el tipo de fuente ni su expediente de concesión — eso hay que decirlo al responder.",
  },
  {
    id: "q05-caudal",
    question_es: "¿El caudal aprobado por MINAE a las ASADAS alcanza para la demanda actual del distrito?",
    audience: ["asada", "regulador"],
    requires: ["nosara.caudal_total_asadas"],
    why_es:
      "Es la pregunta de fondo de la gestión hídrica de Nosara y la que más presión tiene con el crecimiento turístico.",
    answer_shape_es:
      "Se pueden mostrar los campos Total_Caudal, Caudal_Requerido_lts y Aprobados_MINAE_lts del padrón, PERO el servicio no declara unidad. Responder con la comparación cruda y la salvedad de unidad, nunca convertir a l/s por cuenta propia.",
  },
  {
    id: "q06-superficie-distrito",
    question_es: "¿Cuál es la superficie oficial del distrito de Nosara?",
    audience: ["municipalidad", "cooperativa"],
    requires: ["nosara.area_oficial_km2", "nosara.codigo_dta"],
    why_es: "Denominador de toda densidad y base para cualquier cálculo de cobertura territorial.",
    answer_shape_es:
      "Atributo SDE de la capa DTA del IGN (133,65 km²), con el código de distrito 50206. Se puede ofrecer el recálculo geodésico como verificación.",
  },
  {
    id: "q07-marco-territorial",
    question_es: "¿A qué cantón, provincia y región de planificación pertenece Nosara, y con qué instrumento legal se creó el distrito?",
    audience: ["municipalidad", "regulador"],
    requires: ["nosara.canton", "nosara.provincia", "nosara.region", "nosara.legislacion"],
    why_es:
      "Determina qué municipalidad tiene competencia y a qué región de planificación se dirige una solicitud de inversión pública.",
    answer_shape_es: "Atributos oficiales de la capa DTA, con fecha de oficialización.",
  },
  {
    id: "q08-estacionalidad",
    question_es: "¿Cuándo empieza y cuánto dura la estación seca en Nosara?",
    audience: ["cooperativa", "asada", "municipalidad"],
    requires: ["nosara.precipitacion_estacion_seca", "nosara.precipitacion_media_anual"],
    why_es:
      "Define la ventana de estrés hídrico del acuífero y el calendario agrícola de una cooperativa.",
    answer_shape_es:
      "Climatología mensual MERRA-2 en el punto del distrito. Es reanálisis modelado, no una estación del IMN: sirve para estacionalidad, no para un dato puntual de finca.",
  },
  {
    id: "q09-temperatura",
    question_es: "¿Cuál es la temperatura media del distrito y cómo varía en el año?",
    audience: ["cooperativa"],
    requires: ["nosara.temperatura_media_anual"],
    why_es: "Insumo de selección de cultivo y de estimación de evapotranspiración.",
    answer_shape_es: "Serie mensual T2M de NASA POWER, marcada como modelada.",
  },
  {
    id: "q10-area-protegida",
    question_es: "¿Qué área silvestre protegida condiciona el uso del suelo en la franja costera del distrito?",
    audience: ["municipalidad", "cooperativa", "regulador"],
    requires: ["nosara.asp_ostional"],
    why_es:
      "El Refugio Ostional determina qué se puede sembrar, construir o concesionar en el litoral. Es el primer filtro de cualquier proyecto costero.",
    answer_shape_es:
      "Registro oficial del SINAC: nombre, categoría de manejo, ley de creación y área de conservación. NO se afirma qué porcentaje del distrito solapa: eso exige una intersección geométrica que este corte no hace.",
  },
  {
    id: "q11-valor-tierra",
    question_es: "¿Cuál es el valor fiscal de referencia de la tierra agropecuaria en la zona de Nosara?",
    audience: ["cooperativa", "municipalidad"],
    requires: [
      "nosara.zona_agropecuaria.502a09.valor",
      "nosara.zona_agropecuaria.502a10.valor",
    ],
    why_es:
      "Es la base del impuesto de bienes inmuebles y la referencia de cualquier valoración de finca cooperativa.",
    answer_shape_es:
      "Campo VALOR de las zonas 502A09 «Nosara Guiones Bote» y 502A10 «Esperanza Sur El Silencio» del ONT. El servicio no declara si la base es por hectárea o por m²: responder con el valor crudo y la salvedad, o no responder la cifra monetaria.",
  },
  {
    id: "q12-superficie-agropecuaria",
    question_es: "¿Cuánta superficie abarcan las zonas agropecuarias que cubren el área del piloto?",
    audience: ["cooperativa", "municipalidad"],
    requires: [
      "nosara.zona_agropecuaria.502a09.area_ha",
      "nosara.zona_agropecuaria.502a10.area_ha",
    ],
    why_es:
      "Acota el universo de tierra agropecuaria sobre el que una cooperativa podría crecer.",
    answer_shape_es:
      "Área de los polígonos del ONT convertida a hectáreas. Es extensión de la zona de valoración, NO superficie cultivada.",
  },
  {
    id: "q13-poblacion-censal",
    question_es: "¿Cuántas personas y cuántas viviendas hay en el distrito de Nosara según el censo?",
    audience: ["municipalidad", "regulador"],
    requires: ["nosara.poblacion_censal", "nosara.viviendas_censales"],
    why_es:
      "Es el denominador de casi toda pregunta municipal: cobertura de servicios, déficit habitacional, planificación de inversión.",
    answer_shape_es:
      "No se puede responder. El geoservicio del INEC no es alcanzable de forma automatizada y no se sustituye por la población abastecida por ASADAS, que mide otra cosa.",
  },
  {
    id: "q14-catastro",
    question_es: "¿Cuántos predios catastrales hay en el distrito y qué superficie registran?",
    audience: ["municipalidad", "cooperativa"],
    requires: ["nosara.predios_catastrales"],
    why_es:
      "Sin el predio no hay conciliación entre lo que una cooperativa declara como sus hectáreas y lo que el Estado registra.",
    answer_shape_es:
      "No se puede responder. El Registro Inmobiliario publica el mapa catastral solo como imagen (WMS), sin servicio de atributos.",
  },
  {
    id: "q15-zmt-plan-regulador",
    question_es: "¿Qué parte del distrito está en Zona Marítimo Terrestre y tiene plan regulador costero vigente?",
    audience: ["municipalidad", "regulador"],
    requires: ["nosara.zmt_superficie", "nosara.plan_regulador"],
    why_es:
      "La franja de 200 m de la Ley 6043 es donde se concentra el conflicto de uso del suelo en Nosara, y el plan regulador es el instrumento que lo resuelve.",
    answer_shape_es:
      "No se puede responder. El nodo del ICT es WMS-only y estaba caído en el sondeo; y ninguno de los 33 nodos municipales del SNIT corresponde a Nicoya.",
  },
  {
    id: "q16-concesiones-agua",
    question_es: "¿Qué concesiones de agua están vigentes en el distrito, a nombre de quién y por qué caudal?",
    audience: ["asada", "cooperativa", "regulador"],
    requires: ["nosara.concesiones_agua"],
    why_es:
      "Es el campo que conecta una finca cooperativa con su derecho de aprovechamiento — la columna water_right_id de la plantilla.",
    answer_shape_es:
      "No se puede responder. Las 37 capas de la Dirección de Agua se publican como WMS; el expediente de concesión no tiene lectura abierta.",
  },
  {
    id: "q17-acuifero",
    question_es: "¿Qué vulnerabilidad tiene el acuífero de Nosara y dónde se puede perforar sin comprometer el agua potable?",
    audience: ["asada", "cooperativa", "regulador"],
    requires: ["nosara.vulnerabilidad_acuifero"],
    why_es:
      "Es la pregunta que decide si una cooperativa puede expandir riego y si el distrito puede absorber más desarrollo.",
    answer_shape_es:
      "No se puede responder. SENARA publica 51 capas de vulnerabilidad y recarga y ninguna cubre Nosara. Las vecinas (Sámara-MalaNoche, Marbella, Nimboyores, río Ario) NO se extrapolan.",
  },
];

// ------------------------------------------------------------------ resolución

interface Cell {
  cell_id: string;
  value: unknown;
  coverage: string;
  confidence: string;
  unit: string | null;
  notes_es: string;
  citation_id: string;
  source_url: string;
  layer_id: string;
}

const cellsDoc = JSON.parse(readFileSync(join(SLICE, "cells.json"), "utf8"));
const byId = new Map<string, Cell>(cellsDoc.cells.map((c: Cell) => [c.cell_id, c]));

type Status = "live" | "partial" | "cant-answer";

/** Una celda con confianza baja o unidad no declarada sostiene una respuesta
 *  solo con salvedad — la pregunta baja a `partial`, no a `live`. */
function isCaveated(c: Cell): boolean {
  return c.confidence === "low" || (c.unit?.includes("n/d") ?? false) || /ADVERTENCIA/.test(c.notes_es);
}

const resolved = QUESTIONS.map((q) => {
  const cells = q.requires.map((id) => byId.get(id));
  const missing = q.requires.filter((id) => !byId.has(id));
  const found = cells.filter((c): c is Cell => Boolean(c));
  const gaps = found.filter((c) => c.coverage === "gap" || c.value === null);

  let status: Status;
  if (missing.length > 0 || gaps.length > 0) status = "cant-answer";
  else if (found.some(isCaveated)) status = "partial";
  else status = "live";

  return {
    ...q,
    status,
    /** Celdas que sostienen (o deberían sostener) la respuesta. */
    cells: q.requires.map((id) => {
      const c = byId.get(id);
      return {
        cell_id: id,
        present: Boolean(c),
        coverage: c?.coverage ?? "missing",
        value: c?.value ?? null,
        unit: c?.unit ?? null,
        citation_id: c?.citation_id ?? null,
        source_url: c?.source_url ?? null,
        layer_id: c?.layer_id ?? null,
      };
    }),
    /** Solo en cant-answer: qué desbloquearía la pregunta. */
    blocked_by: gaps.map((c) => c.layer_id).concat(missing.map((m) => `celda ausente: ${m}`)),
  };
});

const counts = {
  total: resolved.length,
  live: resolved.filter((q) => q.status === "live").length,
  partial: resolved.filter((q) => q.status === "partial").length,
  cant_answer: resolved.filter((q) => q.status === "cant-answer").length,
};

const pack = {
  pack_id: "cr-nosara-stakeholder-v1",
  pilot_id: cellsDoc.pilot_id,
  generated_at: new Date().toISOString(),
  generator: "scripts/cr-pilot/build-question-pack.ts",
  slice_probed_at: cellsDoc.generated_at,
  note_es:
    "El estado de cada pregunta se calcula desde public/data/cr-pilot/nosara/cells.json — no se escribe a mano. `live` = todas sus celdas tienen valor; `partial` = se puede responder con salvedad explícita (confianza baja o unidad no declarada); `cant-answer` = alguna celda es un hueco declarado.",
  counts,
  questions: resolved,
};

writeFileSync(join(SLICE, "question-pack.json"), `${JSON.stringify(pack, null, 2)}\n`);
console.log(`  → public/data/cr-pilot/nosara/question-pack.json`);

// ------------------------------------------------------------------- markdown

const badge: Record<Status, string> = {
  live: "🟢 responde hoy",
  partial: "🟡 responde con salvedad",
  "cant-answer": "🔴 no se puede responder",
};

const md = [
  "# Pack de preguntas — piloto Nosara (Costa Rica)",
  "",
  "> Generado por `scripts/cr-pilot/build-question-pack.ts` desde el corte de datos",
  "> real. **No editar a mano**: el estado de cada pregunta se recalcula desde",
  "> `public/data/cr-pilot/nosara/cells.json`, así que si una fuente deja de",
  "> responder, la pregunta cae sola a «no se puede responder».",
  "",
  `**${counts.live}** responden hoy · **${counts.partial}** con salvedad · **${counts.cant_answer}** no se pueden responder con fuente pública.`,
  "",
  "La tercera columna es la que importa en una reunión: es la lista de lo que el",
  "Estado costarricense no publica, con la razón exacta. Esa lista es el pedido.",
  "",
  "| # | Pregunta | Estado | Público | Se responde con |",
  "|---|---|---|---|---|",
  ...resolved.map(
    (q, i) =>
      `| ${i + 1} | ${q.question_es} | ${badge[q.status]} | ${q.audience.join(", ")} | ${q.cells
        .map((c) => `\`${c.cell_id}\``)
        .join("<br>")} |`,
  ),
  "",
  "## Detalle",
  "",
  ...resolved.flatMap((q) => [
    `### ${q.id} — ${badge[q.status]}`,
    "",
    `**${q.question_es}**`,
    "",
    `*Por qué importa:* ${q.why_es}`,
    "",
    `*Cómo se responde:* ${q.answer_shape_es}`,
    ...(q.status === "cant-answer"
      ? ["", `*Bloqueado por:* ${q.blocked_by.join(", ") || "—"}`]
      : []),
    "",
  ]),
].join("\n");

const mdPath = join(ROOT, "docs", "plataforma", "cr-pilot-nosara-preguntas.md");
writeFileSync(mdPath, `${md}\n`);
console.log(`  → docs/plataforma/cr-pilot-nosara-preguntas.md`);
console.log(
  `\n✓ pack — ${counts.live} live · ${counts.partial} partial · ${counts.cant_answer} cant-answer`,
);
