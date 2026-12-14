// Labeled retrieval cases for the semantic-index eval (scripts/eval-retrieval.ts).
//
// Every target is a real record present in public/data/search-index.json (sampled
// at authoring time), so a miss is a retrieval failure, not a bad label. A hit is
// "relevant" when it satisfies `expect` (all provided fields match). Cases are
// chosen to span datasets, languages (es/en plus a Portuguese cross-lingual
// block, since the corpus text is Spanish and PT→ES cosines run lower), and —
// deliberately — to include queries that
// name a COUNTRY the record's raw searchText never spells out (personas store
// "name · title · agency · affinity", no country). Those are where deterministic
// Contextual Retrieval (#184, prefixing "Familia · País · Pilar") should lift
// recall, so an A/B of the pre-#184 index vs the contextualized re-bake is
// measurable here rather than asserted.

export interface RetrievalExpect {
  dataset_id?: string;
  /** ISO3, matched case-insensitively against a hit's `country`. */
  country?: string;
  /** Parameter slug, exact match against a hit's `parameter`. */
  parameter?: string;
  /** Matches a hit's ref.id or ref.slug exactly. */
  refId?: string;
  /** Case-insensitive substring of a hit's title. */
  titleIncludes?: string;
}

export interface RetrievalCase {
  id: string;
  query: string;
  lang: "es" | "en" | "pt";
  /** Coarse bucket for per-category reporting. */
  category: string;
  /** Present for positive cases (a record that SHOULD be retrieved). */
  expect?: RetrievalExpect;
  /** True for out-of-corpus queries that SHOULD be rejected — the top cosine must
   *  stay below the runtime floor (search.ts), or the chat would surface noise on
   *  a question the corpus can't answer. This is the precision/abstention half of
   *  retrieval quality (the moat's "refuse when empty" behavior). */
  negative?: boolean;
  /** True when the country/topic is implied, not literal in the record text —
   *  i.e. a case where contextual prefixing is expected to help. */
  contextual?: boolean;
  note?: string;
}

/** The semantic-score floor the runtime applies (search.ts). The eval reports
 *  recall/abstention at this floor and sweeps around it to justify the value.
 *  Keep in sync with search.ts:semanticSearch. */
export const RUNTIME_FLOOR = 0.4;

export const RETRIEVAL_CASES: RetrievalCase[] = [
  // ── parameter-data narratives (country + topic routing) ────────────────────
  { id: "pd-hti-salud", query: "¿Cuál es la situación del sistema de salud en Haití?", lang: "es", category: "parameter-data", expect: { dataset_id: "parameter-data", country: "HTI", parameter: "salud" } },
  { id: "pd-col-edu", query: "panorama de la educación en Colombia", lang: "es", category: "parameter-data", expect: { country: "COL", parameter: "educacion" } },
  { id: "pd-bra-seg", query: "How is Brazil doing on citizen security and violence?", lang: "en", category: "parameter-data", expect: { country: "BRA", parameter: "seguridad" } },
  { id: "pd-chl-clima", query: "indicadores de medio ambiente y cambio climático en Chile", lang: "es", category: "parameter-data", expect: { country: "CHL", parameter: "medio-ambiente-clima" } },
  { id: "pd-mex-trabajo", query: "mercado laboral y economía de México", lang: "es", category: "parameter-data", expect: { country: "MEX", parameter: "trabajo-economia" } },

  // ── signals (cited structured facts) ───────────────────────────────────────
  { id: "sig-col-desercion", query: "¿cuántos estudiantes abandonaron el sistema educativo en Colombia?", lang: "es", category: "signals", expect: { country: "COL", parameter: "educacion" } },

  // ── case studies (distinctive named precedents) ────────────────────────────
  { id: "case-ar-converti", query: "el régimen de convertibilidad argentino de los años noventa y su colapso", lang: "es", category: "cases", expect: { dataset_id: "cases", country: "ARG", titleIncludes: "Convertibilidad" } },
  { id: "case-br-pix", query: "Pix, el sistema brasileño de pagos instantáneos", lang: "es", category: "cases", expect: { dataset_id: "cases", country: "BRA", titleIncludes: "Pix" } },
  { id: "case-ken-mpesa", query: "M-Pesa mobile money wallet in Kenya", lang: "en", category: "cases", expect: { dataset_id: "cases", country: "KEN", titleIncludes: "M-Pesa" } },
  { id: "case-uy-ceibal", query: "una laptop por niño, el plan educativo de Uruguay", lang: "es", category: "cases", contextual: true, expect: { dataset_id: "cases", country: "URY", titleIncludes: "Ceibal" } },
  { id: "case-est-xroad", query: "the digital-state data backbone of Estonia", lang: "en", category: "cases", expect: { dataset_id: "cases", country: "EST", titleIncludes: "X-Road" } },
  { id: "case-twn-tsmc", query: "el clúster de semiconductores y TSMC en Taiwán", lang: "es", category: "cases", expect: { dataset_id: "cases", country: "TWN", titleIncludes: "TSMC" } },
  { id: "case-co-metrocable", query: "teleférico urbano y urbanismo social en Medellín", lang: "es", category: "cases", contextual: true, expect: { dataset_id: "cases", country: "COL", titleIncludes: "Metrocable" } },
  { id: "case-rwa-zipline", query: "drones de entrega médica en Ruanda", lang: "es", category: "cases", expect: { dataset_id: "cases", country: "RWA", titleIncludes: "Zipline" } },
  { id: "case-cr-renovable", query: "matriz eléctrica casi totalmente renovable de Costa Rica", lang: "es", category: "cases", expect: { dataset_id: "cases", country: "CRI", titleIncludes: "renovable" } },

  // ── policy positions (debate framings) ─────────────────────────────────────
  { id: "pos-pagos", query: "¿debería el banco central operar la infraestructura de pagos minoristas?", lang: "es", category: "positions", expect: { dataset_id: "positions", titleIncludes: "pagos retail" } },
  { id: "pos-dolar", query: "dolarización frente a un régimen cambiario flexible", lang: "es", category: "positions", expect: { dataset_id: "positions", titleIncludes: "Dolarización" } },
  { id: "pos-rbu", query: "renta básica universal versus transferencias condicionadas", lang: "es", category: "positions", expect: { dataset_id: "positions", titleIncludes: "renta básica" } },
  { id: "pos-computo", query: "soberanía de cómputo regional anclada en energía renovable", lang: "es", category: "positions", expect: { dataset_id: "positions", titleIncludes: "cómputo" } },

  // ── financing instruments ──────────────────────────────────────────────────
  { id: "fin-bid-inv", query: "préstamo de inversión del Banco Interamericano de Desarrollo", lang: "es", category: "financing", expect: { dataset_id: "financing", titleIncludes: "BID — Préstamo de Inversión" } },
  { id: "fin-gcf", query: "Green Climate Fund funding proposal for climate projects", lang: "en", category: "financing", expect: { dataset_id: "financing", titleIncludes: "GCF" } },
  { id: "fin-amazonia", query: "fondo para la conservación de la Amazonía del BNDES", lang: "es", category: "financing", expect: { dataset_id: "financing", titleIncludes: "Amazônia" } },
  { id: "fin-corfo-ia", query: "programa de supercómputo para IA de CORFO en Chile", lang: "es", category: "financing", expect: { dataset_id: "financing", titleIncludes: "CORFO" } },
  { id: "fin-fip-ia", query: "fondo de capital para startups de inteligencia artificial", lang: "es", category: "financing", expect: { dataset_id: "financing", titleIncludes: "FIP-IA" } },

  // ── pilots ─────────────────────────────────────────────────────────────────
  { id: "pilot-bol-cds", query: "IA de apoyo clínico para hospitales rurales en Bolivia", lang: "es", category: "pilots", expect: { dataset_id: "pilots", country: "BOL", titleIncludes: "rural" } },
  { id: "pilot-chl-cancer", query: "detección temprana de cáncer con inteligencia artificial en Chile", lang: "es", category: "pilots", expect: { dataset_id: "pilots", country: "CHL", titleIncludes: "cáncer" } },

  // ── AI governance ──────────────────────────────────────────────────────────
  { id: "aig-bra", query: "estado de la ley de inteligencia artificial en Brasil", lang: "es", category: "ai-governance", expect: { dataset_id: "ai-governance", country: "BRA" } },
  { id: "aig-arg", query: "AI regulation and law status in Argentina", lang: "en", category: "ai-governance", expect: { dataset_id: "ai-governance", country: "ARG" } },

  // ── personas (country IMPLIED, not in raw text → contextual lift expected) ──
  { id: "per-bra-moraes", query: "el ministro del Supremo Tribunal Federal de Brasil central en los casos de desinformación", lang: "es", category: "personas", contextual: true, expect: { dataset_id: "personas", country: "BRA", titleIncludes: "Moraes" } },
  { id: "per-brb-mottley", query: "the prime minister of Barbados, a leading voice on climate finance", lang: "en", category: "personas", contextual: true, expect: { dataset_id: "personas", country: "BRB", titleIncludes: "Mottley" } },
  { id: "per-jam-holness", query: "el primer ministro de Jamaica", lang: "es", category: "personas", contextual: true, expect: { dataset_id: "personas", country: "JAM", titleIncludes: "Holness" } },
  { id: "per-cepal-salazar", query: "secretario ejecutivo de la CEPAL", lang: "es", category: "personas", expect: { dataset_id: "personas", titleIncludes: "Salazar" } },
  { id: "per-slv-dada", query: "periodista de investigación salvadoreño, fundador de El Faro", lang: "es", category: "personas", expect: { dataset_id: "personas", country: "SLV", titleIncludes: "Dada" } },
  { id: "per-ven-romero", query: "defensor de derechos humanos que dirige el Foro Penal en Venezuela", lang: "es", category: "personas", expect: { dataset_id: "personas", country: "VEN", titleIncludes: "Foro Penal" } },
  { id: "per-ury-anii", query: "la agencia nacional de investigación e innovación de Uruguay", lang: "es", category: "personas", contextual: true, expect: { dataset_id: "personas", country: "URY", titleIncludes: "ANII" } },

  // ── Portuguese (cross-lingual PT→ES) ────────────────────────────────────
  // The corpus text is overwhelmingly Spanish, so a Portuguese question is a
  // CROSS-LINGUAL retrieval: the embedding has to bridge languages, and those
  // cosines run systematically lower than same-language ones. That is precisely
  // why the abstention floor in search.ts must not be tightened against an
  // all-Spanish sample — doing so would start answering "não temos esse dado" to
  // Brazilian users about records the corpus plainly holds. Brazil, not Portugal,
  // is the constituency, so these are Brazilian phrasings, and every target is a
  // record present in the index at authoring time.
  { id: "pt-pd-bra-clima", query: "qual é a situação do meio ambiente e das mudanças climáticas no Brasil?", lang: "pt", category: "parameter-data", expect: { dataset_id: "parameter-data", country: "BRA", parameter: "medio-ambiente-clima" } },
  { id: "pt-pd-bra-seg", query: "como está a segurança pública e a violência no Brasil", lang: "pt", category: "parameter-data", expect: { dataset_id: "parameter-data", country: "BRA", parameter: "seguridad" } },
  { id: "pt-pd-bra-inov", query: "panorama da inovação e soberania tecnológica brasileira", lang: "pt", category: "parameter-data", expect: { country: "BRA", parameter: "innovacion-soberania-tecnologica" } },
  { id: "pt-pd-bra-coesao", query: "desigualdade e inclusão social no Brasil", lang: "pt", category: "parameter-data", expect: { country: "BRA", parameter: "cohesion-social-inclusion" } },
  // Named entities spelled the same in both languages are the EASIEST possible
  // cross-lingual hits, so a miss here means the PT gap is severe, not marginal.
  { id: "pt-case-bolsa", query: "o que aconteceu com o programa Bolsa Família", lang: "pt", category: "cases", expect: { titleIncludes: "Bolsa Família" } },
  { id: "pt-case-embrapa", query: "como a Embrapa transformou o Cerrado brasileiro", lang: "pt", category: "cases", expect: { titleIncludes: "Embrapa" } },
  { id: "pt-case-curitiba", query: "o sistema de ônibus rápido de Curitiba", lang: "pt", category: "cases", expect: { titleIncludes: "Curitiba" } },
  // Described rather than named: the pilot's title is Spanish and never contains
  // "desmatamento", so this leans on the embedding instead of on shared tokens.
  { id: "pt-pilot-amazonia", query: "projeto de radar com IA para detectar desmatamento na Amazônia", lang: "pt", category: "pilots", contextual: true, expect: { titleIncludes: "deforestación" } },
  // A Portuguese out-of-corpus query: abstention must hold in PT too, or the
  // lower cross-lingual cosines would be "fixed" by simply admitting noise.
  { id: "neg-pt-futebol", query: "quem ganhou a última Copa do Mundo de futebol", lang: "pt", category: "out-of-corpus", negative: true },

  // ── regulation ─────────────────────────────────────────────────
  // The legal observatory holds 2,257 instruments and, until the
  // `regulation-instruments` registry entry landed, had ZERO entries in the
  // semantic index and was unreachable from search_corpus: the chat could only
  // fetch a cell whose address it already knew, which is why answers said
  // "51 instrumentos" instead of naming a law. These cases are the recall
  // measurement for that corpus. They MISS until the index is re-baked
  // (VOYAGE_API_KEY=... bun run build:search-index); the lexical/BM25 arm covers
  // the same records at runtime meanwhile, so the miss is a bake backlog item,
  // not a runtime outage. Every target is a real row in _instruments.json.
  { id: "reg-arg-genero", query: "ley de identidad de género en Argentina", lang: "es", category: "regulation", expect: { dataset_id: "regulation-instruments", country: "ARG", titleIncludes: "Identidad de Género" } },
  { id: "reg-col-electrica", query: "qué norma regula el sector eléctrico en Colombia", lang: "es", category: "regulation", expect: { dataset_id: "regulation-instruments", country: "COL", titleIncludes: "Eléctrica" } },
  { id: "reg-chl-mining-climate", query: "mining sector climate mitigation and adaptation plan Chile", lang: "en", category: "regulation", expect: { dataset_id: "regulation-instruments", country: "CHL", titleIncludes: "Mining" } },
  { id: "reg-dom-educacion", query: "ley general de educación de República Dominicana", lang: "es", category: "regulation", expect: { dataset_id: "regulation-instruments", country: "DOM", titleIncludes: "Educación" } },
  // Constitutions are the one source publishing machine-readable article text,
  // so this case has to hit for "cita el artículo" to work at all.
  { id: "reg-mex-constitucion", query: "constitución de México texto vigente", lang: "es", category: "regulation", expect: { dataset_id: "regulation-instruments", country: "MEX", titleIncludes: "Constitución" } },
  // The retrieval half of the smoke suite's regulation case: "dime la norma y el
  // artículo" only works if the constitution row is reachable by description.
  // Same bake backlog as the block above — it misses until the index is re-baked.
  { id: "reg-ecu-constitucion", query: "qué norma reconoce el derecho humano al agua en Ecuador", lang: "es", category: "regulation", contextual: true, expect: { dataset_id: "regulation-instruments", country: "ECU", titleIncludes: "Constitución" } },
  { id: "reg-col-conpes-ia", query: "política nacional de inteligencia artificial de Colombia", lang: "es", category: "regulation", expect: { dataset_id: "regulation-instruments", country: "COL", titleIncludes: "CONPES 4144" } },

  // ── the binding-constraint case ───────────────────────
  // The Mexico question the competitor won by reasoning to the real bottleneck
  // (the electrical grid) instead of dumping the innovation cell. Retrieval has
  // to reach the ENERGY / frontier evidence, not the developer counts, or no
  // amount of prompt discipline can produce the right answer.
  { id: "bind-mex-grid", query: "capacidad de generación eléctrica y energía firme para centros de datos en México", lang: "es", category: "frontier", contextual: true, expect: { country: "MEX" } },
  { id: "bind-bra-compute", query: "how much compute capacity and renewable power does Brazil have for AI", lang: "en", category: "frontier", contextual: true, expect: { country: "BRA" } },

  // ── decision-maker smoke suite ─────────────────────────────────
  // The retrieval half of scripts/chat-smoke-cases.md: before grading an answer,
  // check the retriever can even reach the right cell for the question as a
  // minister phrases it. Every target below is a real record in the committed
  // index (parameter-data and ai-governance are baked; the regulation targets
  // above are not yet — see that block's note).
  { id: "smoke-arg-seguros-salud", query: "cuánta cobertura tienen los seguros de salud en Argentina", lang: "es", category: "smoke", contextual: true, expect: { dataset_id: "parameter-data", country: "ARG", parameter: "salud" }, note: "The corpus has the UHC service-coverage index, not an insurance-affiliation rate; the salud cell is the honest anchor and the answer must say what it is." },
  { id: "smoke-mex-gobernar-ia", query: "cómo gobierno la inteligencia artificial en México, qué marco existe", lang: "es", category: "smoke", contextual: true, expect: { dataset_id: "ai-governance", country: "MEX" } },
  { id: "smoke-col-ia-educacion", query: "incorporar inteligencia artificial a la educación pública colombiana de manera segura", lang: "es", category: "smoke", contextual: true, expect: { dataset_id: "parameter-data", country: "COL", parameter: "educacion" } },
  // No illegal-mining record exists anywhere in the corpus — that is the gap the
  // ticket records. This case asserts the retriever still lands on the Ecuador
  // environment cell, which is what lets the answer state precisely what IS and
  // ISN'T covered instead of returning nothing and guessing.
  { id: "smoke-ecu-mineria", query: "dónde hay minería ilegal en Ecuador y qué provincias afecta", lang: "es", category: "smoke", contextual: true, expect: { dataset_id: "parameter-data", country: "ECU", parameter: "medio-ambiente-clima" }, note: "Nearest legitimate anchor for a question the corpus cannot answer; the gap itself is graded in chat-eval." },

  // ── out-of-corpus (SHOULD be rejected — top cosine must stay below the floor) ─
  // Deliberately far from a LATAM development/governance corpus: cooking, sports,
  // pop culture, consumer tech, physics trivia. If any clears the floor, the chat
  // would fabricate grounding on a question it has no data for.
  { id: "neg-cookies", query: "recipe for chewy chocolate chip cookies", lang: "en", category: "out-of-corpus", negative: true },
  { id: "neg-faucet", query: "how do I fix a leaking kitchen faucet", lang: "en", category: "out-of-corpus", negative: true },
  { id: "neg-cricket", query: "explain the lbw rule in cricket", lang: "en", category: "out-of-corpus", negative: true },
  { id: "neg-queen", query: "letra de la canción Bohemian Rhapsody de Queen", lang: "es", category: "out-of-corpus", negative: true },
  { id: "neg-iphone", query: "when does the next iPhone come out and what is the price", lang: "en", category: "out-of-corpus", negative: true },
  { id: "neg-quantum", query: "explica el entrelazamiento cuántico de forma sencilla", lang: "es", category: "out-of-corpus", negative: true },
  { id: "neg-rome-pizza", query: "best pizza restaurants near the Colosseum in Rome", lang: "en", category: "out-of-corpus", negative: true },
  { id: "neg-marvel", query: "en qué orden ver las películas de Marvel del universo cinematográfico", lang: "es", category: "out-of-corpus", negative: true },
];
