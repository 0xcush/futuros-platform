/**
 * CR pilot (Nosara) — the public-layer source registry.
 *
 * One record per Costa Rican public geospatial/statistical layer that the
 * Nosara + agri-coop slice either reads from or has *verified it cannot* read
 * from. The second case matters as much as the first: a layer whose node
 * publishes WMS only (a picture) cannot yield machine-readable attributes, and
 * saying so with the probe evidence is what keeps the slice honest.
 *
 * Every endpoint here was probe-verified on the `probed_at` date recorded in
 * public/data/cr-pilot/nosara/layers.json. Nothing in this file requires
 * credentials — that is the point: the pilot must stand up before any
 * counterpart access lands.
 *
 * Node/endpoint discovery path (reproducible): SNIT publishes its node
 * catalogue at https://www.snitcr.go.cr/ico_servicios_ogc, and per-node service
 * URLs come from POST https://www.snitcr.go.cr/Visor/detalle_nodo with
 * `nk=<base64("nodo::<id>")>`. The `snit_node` field below is that id.
 */

/** How a layer's attributes can (or cannot) be pulled without credentials. */
export type LayerAccess =
  /** WFS present: attributes are machine-readable, values land in cells.json. */
  | "wfs"
  /** WMS only: renderable as a map image, no attribute extraction. */
  | "wms-only"
  /** Endpoint published but not reachable from CI (TLS/bot gate/outage). */
  | "unreachable"
  /** No node/endpoint exists at all for this institution or theme. */
  | "not-published";

/** Whether this pilot actually read values out of the layer. */
export type LayerStatus = "ingested" | "catalogued";

export interface LicensePosture {
  kind: "open-gov-cr" | "unstated";
  /** May values be re-served in a Futuros export, or is it cite-only? */
  redistribute: boolean;
  note_es: string;
}

export interface SourceLayer {
  /** Stable slug used as the citation prefix for every cell read from it. */
  layer_id: string;
  theme: "administrative" | "census" | "cadastre" | "coastal-zmt" | "water" | "climate" | "agriculture" | "conservation";
  title_es: string;
  publisher: string;
  publisher_url: string;
  /** SNIT node id where the layer is catalogued (null for non-SNIT sources). */
  snit_node: string | null;
  /** Service endpoint. Null when nothing is published for this theme. */
  endpoint: string | null;
  protocol: "WFS 2.0.0" | "WMS 1.3.0" | "WMS 1.1.1" | "REST/JSON" | null;
  /** WFS typeName / WMS layer name as the service advertises it. */
  type_name: string | null;
  /** Finest grain the layer offers for the Nosara area. */
  grain: "district" | "canton" | "point" | "polygon" | "parcel" | "gridded";
  access: LayerAccess;
  status: LayerStatus;
  license: LicensePosture;
  /** Human landing page a reader can open to check the claim — the deep link. */
  source_url: string;
  /** Why this layer matters to a Nosara/agri-coop question. */
  relevance_es: string;
  /** When access is not "wfs": what exactly blocks a machine-readable read. */
  blocker_es: string | null;
  /** What would unblock it — the ask, stated so it can be actioned. */
  unblock_es: string | null;
}

const OPEN_GOV: LicensePosture = {
  kind: "open-gov-cr",
  redistribute: true,
  note_es:
    "Geoservicio público publicado por una institución del Estado costarricense en el SNIT/IDECORI sin registro ni credenciales. No declara una licencia explícita tipo CC; se trata como dato público reutilizable con atribución obligatoria a la institución productora.",
};

const UNSTATED: LicensePosture = {
  kind: "unstated",
  redistribute: false,
  note_es:
    "La fuente no declara licencia de reutilización. Se cita y se enlaza, no se re-sirve el valor.",
};

export const SOURCE_LAYERS: SourceLayer[] = [
  {
    layer_id: "ign-dta-distrito",
    theme: "administrative",
    title_es: "División Territorial Administrativa — Límite Distrital 1:5.000",
    publisher: "Instituto Geográfico Nacional (IGN) — Registro Nacional",
    publisher_url: "https://www.snitcr.go.cr/",
    snit_node: "93",
    endpoint: "https://geos.snitcr.go.cr/be/IGN_5_CO/wfs",
    protocol: "WFS 2.0.0",
    type_name: "IGN_5_CO:limitedistrital_5k",
    grain: "district",
    access: "wfs",
    status: "ingested",
    license: OPEN_GOV,
    source_url: "https://www.snitcr.go.cr/ico_servicios_ogc",
    relevance_es:
      "Define el perímetro oficial del distrito de Nosara (cantón Nicoya, Guanacaste). Es la unidad territorial a la que se ancla todo el resto del corte.",
    blocker_es: null,
    unblock_es: null,
  },
  {
    layer_id: "aya-asadas-entes",
    theme: "water",
    title_es: "Entes Operadores de acueductos delegados (ASADAS)",
    publisher: "Instituto Costarricense de Acueductos y Alcantarillados (AyA)",
    publisher_url: "https://www.aya.go.cr/",
    snit_node: "109",
    endpoint: "https://gis.aya.go.cr/server/services/Web/AyA_SNIT_ASADAS/MapServer/WFSServer",
    protocol: "WFS 2.0.0",
    type_name: "AyA_SNIT_ASADAS:EntesOperadores",
    grain: "point",
    access: "wfs",
    status: "ingested",
    license: OPEN_GOV,
    source_url: "https://www.snitcr.go.cr/ico_servicios_ogc",
    relevance_es:
      "En Nosara el agua potable no la presta la municipalidad sino ASADAS comunitarias. Esta capa es la única fuente pública que da población abastecida, servicios, fuentes y caudal por ente operador — el dato de gobernanza hídrica central del piloto.",
    blocker_es: null,
    unblock_es: null,
  },
  {
    layer_id: "aya-asadas-comunidades",
    theme: "water",
    title_es: "Comunidades abastecidas por acueductos delegados",
    publisher: "Instituto Costarricense de Acueductos y Alcantarillados (AyA)",
    publisher_url: "https://www.aya.go.cr/",
    snit_node: "109",
    endpoint: "https://gis.aya.go.cr/server/services/Web/AyA_SNIT_ASADAS/MapServer/WFSServer",
    protocol: "WFS 2.0.0",
    type_name: "AyA_SNIT_ASADAS:Comunidades",
    grain: "point",
    access: "wfs",
    status: "ingested",
    license: OPEN_GOV,
    source_url: "https://www.snitcr.go.cr/ico_servicios_ogc",
    relevance_es:
      "Desagrega cada ASADA en las comunidades que abastece (Playa Guiones, Playa Pelada, Santa Marta, Arenales…), con presencia de hidrantes y tipo de sistema. Da el grano sub-distrital que ninguna otra capa pública ofrece para Nosara.",
    blocker_es: null,
    unblock_es: null,
  },
  {
    layer_id: "ont-zonas-agropecuarias",
    theme: "agriculture",
    title_es: "Zonas Agropecuarias — Plataformas de Valores Agropecuarios (PVA)",
    publisher: "Ministerio de Hacienda — Órgano de Normalización Técnica (ONT)",
    publisher_url: "https://www.hacienda.go.cr/",
    snit_node: "95",
    endpoint: "https://sig.hacienda.go.cr/server/services/Zonas_Agropecuarias_ONT/MapServer/WFSServer",
    protocol: "WFS 2.0.0",
    type_name: "Zonas_Agropecuarias_ONT:ZONAS_AGROPECUARIAS_ONT",
    grain: "polygon",
    access: "wfs",
    status: "ingested",
    license: OPEN_GOV,
    source_url:
      "https://www.arcgis.com/apps/webappviewer/index.html?id=eef4319f7b6e49229711243714f95805",
    relevance_es:
      "Zonificación agropecuaria oficial usada para valoración fiscal de fincas. Dos zonas cubren el área del piloto (502A09 «Nosara Guiones Bote» y 502A10 «Esperanza Sur El Silencio»); es el ancla pública más cercana a la economía agrícola de una cooperativa local.",
    blocker_es: null,
    unblock_es: null,
  },
  {
    layer_id: "sinac-asp",
    theme: "conservation",
    title_es: "Áreas Silvestres Protegidas",
    publisher: "Sistema Nacional de Áreas de Conservación (SINAC) — MINAE",
    publisher_url: "https://www.sinac.go.cr",
    snit_node: "40",
    endpoint: "https://geos1pne.sirefor.go.cr/wfs",
    protocol: "WFS 2.0.0",
    type_name: "PNE:areas_silvestres_protegidas",
    grain: "polygon",
    access: "wfs",
    status: "ingested",
    license: OPEN_GOV,
    source_url: "https://www.snitcr.go.cr/ico_servicios_ogc",
    relevance_es:
      "El Refugio Nacional de Vida Silvestre Ostional (Ley 6919, 1983) solapa el litoral del distrito y condiciona qué se puede sembrar, construir o concesionar en la franja costera de Nosara.",
    blocker_es: null,
    unblock_es: null,
  },
  {
    layer_id: "nasa-power-climatology",
    theme: "climate",
    title_es: "Climatología mensual 2001–2020 (MERRA-2) en el punto de Nosara",
    publisher: "NASA POWER (Prediction Of Worldwide Energy Resources)",
    publisher_url: "https://power.larc.nasa.gov/",
    snit_node: null,
    endpoint: "https://power.larc.nasa.gov/api/temporal/climatology/point",
    protocol: "REST/JSON",
    type_name: "PRECTOTCORR,T2M",
    grain: "gridded",
    access: "wfs",
    status: "ingested",
    license: {
      kind: "open-gov-cr",
      redistribute: true,
      note_es:
        "NASA POWER es de dominio público y ya es una fuente cableada en el pipeline de Futuros (hf-observations). Reanálisis modelado, no observación de estación.",
    },
    source_url:
      "https://power.larc.nasa.gov/api/temporal/climatology/point?parameters=PRECTOTCORR,T2M&community=AG&longitude=-85.65&latitude=9.98&format=JSON",
    relevance_es:
      "Da estacionalidad de lluvia y temperatura en el punto de Nosara sin depender de una estación del IMN. Marca la estación seca (dic–abr) que define la ventana de estrés hídrico del acuífero y del calendario agrícola.",
    blocker_es: null,
    unblock_es: null,
  },
  {
    layer_id: "inec-mgn-uged",
    theme: "census",
    title_es: "Marco Geoestadístico Nacional — Unidad Geoestadística Distrital (UGED)",
    publisher: "Instituto Nacional de Estadística y Censos (INEC)",
    publisher_url: "https://inec.cr/",
    snit_node: "37",
    endpoint: "https://gestorgeo.inec.go.cr/geoserver/SNIT_INEC_MGN/wfs",
    protocol: "WFS 2.0.0",
    type_name: "SNIT_INEC_MGN:unidad_geoestadistica_distrital_uged_snit",
    grain: "district",
    access: "unreachable",
    status: "catalogued",
    license: OPEN_GOV,
    source_url: "https://geoportal.inec.go.cr/",
    relevance_es:
      "Población, viviendas y hogares del distrito de Nosara según el Censo — el denominador de casi toda pregunta municipal. Sin esta capa el corte no puede expresar nada per cápita a partir de fuente censal.",
    blocker_es:
      "El geoservidor del INEC (gestorgeo.inec.go.cr) corta el handshake TLS desde este entorno («unexpected eof while reading»), y inec.cr responde 403 a clientes no-navegador. No es un problema de permisos sino de accesibilidad automatizada.",
    unblock_es:
      "Descarga manual desde geoportal.inec.go.cr, o solicitar al INEC un endpoint estable/JWT para el Marco Geoestadístico. Mientras tanto ninguna celda de población se publica: el hueco queda declarado, no rellenado.",
  },
  {
    layer_id: "ri-catastro",
    theme: "cadastre",
    title_es: "Mapa Catastral (Zona 1 / Zona 2) y Vías Públicas",
    publisher: "Registro Inmobiliario — Registro Nacional",
    publisher_url: "https://www.rnpdigital.com/",
    snit_node: "29",
    endpoint: "https://siri.snitcr.go.cr/Geoservicios/wms",
    protocol: "WMS 1.3.0",
    type_name: "catastro, catastro_aldia, vias_publicas",
    grain: "parcel",
    access: "wms-only",
    status: "catalogued",
    license: UNSTATED,
    source_url: "https://siri.snitcr.go.cr/Geoservicios/wms?request=GetCapabilities&service=WMS",
    relevance_es:
      "El predio (finca) es la unidad sobre la que una cooperativa declara hectáreas y sobre la que la municipalidad cobra el impuesto de bienes inmuebles. Sin él no hay conciliación entre lo que declara la coop y lo que registra el Estado.",
    blocker_es:
      "El nodo del Registro Inmobiliario publica WMS únicamente — imagen de mapa, sin WFS. No se pueden extraer atributos de predio (número de finca, área registral, titular) por servicio abierto.",
    unblock_es:
      "Consulta predio a predio en el SIRI/RNP Digital (servicio pagado y autenticado), o convenio con el Registro Inmobiliario para acceso masivo. Fuera del alcance de un piloto sin credenciales.",
  },
  {
    layer_id: "ict-zmt",
    theme: "coastal-zmt",
    title_es: "Declaratoria de Zona Marítimo Terrestre y planes reguladores costeros",
    publisher: "Instituto Costarricense de Turismo (ICT)",
    publisher_url: "https://www.ict.go.cr/",
    snit_node: "54",
    endpoint: "http://gms.invu.go.cr/geoserver/ict/wms",
    protocol: "WMS 1.1.1",
    type_name: "declaratorias_zmt, ubicacion_pr_zmt",
    grain: "polygon",
    access: "wms-only",
    status: "catalogued",
    license: UNSTATED,
    source_url: "https://www.snitcr.go.cr/ico_servicios_ogc",
    relevance_es:
      "La franja de 200 m de ZMT (Ley 6043) es donde se concentra el conflicto de uso del suelo en Nosara: concesiones, plan regulador costero y el traslape con el Refugio Ostional.",
    blocker_es:
      "El nodo del ICT publica WMS únicamente (sin WFS) y en la fecha de sondeo el endpoint devolvió HTTP 502 — ni siquiera la imagen estaba disponible. Doble bloqueo: sin atributos y, en ese momento, sin servicio.",
    unblock_es:
      "Reintentar el sondeo del WMS del ICT (puede ser una caída puntual) y pedir a la Municipalidad de Nicoya el shapefile del plan regulador costero de Nosara, que es el instrumento vinculante real.",
  },
  {
    layer_id: "da-concesiones",
    theme: "water",
    title_es: "Concesiones de agua, aforos y monitoreo de aguas subterráneas",
    publisher: "Dirección de Agua — MINAE",
    publisher_url: "http://www.da.go.cr/",
    snit_node: "10",
    endpoint: "https://mapas.da.go.cr/geopc.php",
    protocol: "WMS 1.1.1",
    type_name: "Aguas:DA_Concesiones, Aguas:DA_AFOROS, Aguas:DA_Monitoreo_Aguas_Subterraneas",
    grain: "point",
    access: "wms-only",
    status: "catalogued",
    license: UNSTATED,
    source_url:
      "https://mapas.da.go.cr/geopc.php?request=GetCapabilities&version=1.1.1&service=WMS",
    relevance_es:
      "El identificador de concesión de agua es el campo que conecta una finca cooperativa con su derecho de aprovechamiento — la columna `water_right_id` de la plantilla de coop.",
    blocker_es:
      "Las 37 capas del nodo Dirección de Agua se publican como WMS; el catálogo SNIT marca wfs=false en todas. No hay lectura abierta del expediente de concesión (titular, caudal otorgado, vigencia).",
    unblock_es:
      "Solicitud de información pública a la Dirección de Agua por las concesiones del distrito de Nosara, o consulta expediente por expediente. La plantilla de coop deja el campo listo para cuando llegue.",
  },
  {
    layer_id: "senara-acuifero-nosara",
    theme: "water",
    title_es: "Vulnerabilidad y recarga del acuífero de Nosara",
    publisher: "Servicio Nacional de Aguas Subterráneas, Riego y Avenamiento (SENARA)",
    publisher_url: "http://www.senara.go.cr",
    snit_node: "87",
    endpoint: "https://mapas.senara.go.cr/wfs",
    protocol: "WFS 2.0.0",
    type_name: null,
    grain: "polygon",
    access: "not-published",
    status: "catalogued",
    license: OPEN_GOV,
    source_url: "https://www.snitcr.go.cr/ico_servicios_ogc",
    relevance_es:
      "Un mapa de vulnerabilidad del acuífero es lo que permite responder «¿dónde se puede perforar o expandir riego sin comprometer el agua potable?».",
    blocker_es:
      "SENARA publica 36 capas de vulnerabilidad y 15 de recarga, pero **ninguna cubre Nosara**. Las delimitaciones más cercanas son Sámara-MalaNoche, Marbella, Nimboyores y río Ario — acuíferos vecinos, no el de Nosara. La Dirección de Agua tampoco tiene un polígono CTI-AGUA para Nosara.",
    unblock_es:
      "Consultar a SENARA si existe un estudio de Nosara no publicado en el SNIT. Hasta entonces la respuesta honesta a una pregunta de vulnerabilidad del acuífero de Nosara es «no hay capa oficial», no una interpolación desde Sámara.",
  },
  {
    layer_id: "muni-nicoya-node",
    theme: "administrative",
    title_es: "Nodo geoespacial de la Municipalidad de Nicoya",
    publisher: "Municipalidad de Nicoya",
    publisher_url: "https://nicoya.go.cr/",
    snit_node: null,
    endpoint: null,
    protocol: null,
    type_name: null,
    grain: "district",
    access: "not-published",
    status: "catalogued",
    license: UNSTATED,
    source_url: "https://www.snitcr.go.cr/ico_servicios_ogc",
    relevance_es:
      "El plan regulador, el padrón de bienes inmuebles y las patentes de Nosara viven en la municipalidad de Nicoya, no en una institución nacional.",
    blocker_es:
      "De los 33 nodos municipales del SNIT, **ninguno es Nicoya**. No existe geoservicio municipal publicado para el cantón que contiene Nosara. Es el hueco estructural del piloto: todo lo municipal requiere trato directo.",
    unblock_es:
      "Contacto institucional con la Municipalidad de Nicoya. Es exactamente la puerta que el contraparte del piloto (Fede) puede abrir y que ninguna fuente pública sustituye.",
  },
];
