/**
 * Frontier-technology indicators per country — derived, never written by hand.
 *
 * WHY THIS WAS REWRITTEN (2026-08-23)
 * ---------------------------------------------------------------------------
 * The previous version of this file carried a `REGIONAL_PROFILE` table: eight
 * indicators × 25 countries of numbers typed by a human. Four of the eight were
 * `provenance: "synthesised"` outright (`compute_pflops`, `dc_announcements_12mo`,
 * `ai_talent_stock`, `pub_ai_deployments`); two more claimed `provenance: "cited"`
 * (`semi_imports_musd`, `cable_tbps`) while coming from the same hand-written
 * table. Those values were served live to the chat (`frontier-ranking`,
 * `frontier-country`) and rendered in `PillarExtras`. The platform was citing
 * fabricated frontier numbers to stakeholders.
 *
 * `state/FRONTIER_SOURCES_2026-08.md` §4 is the replacement map and this file
 * implements it literally:
 *
 *   - `compute_pflops` RETIRED. No source publishes installed FLOPs per country.
 *     Replaced by Epoch AI's catalogued clusters and H100-equivalents, which
 *     exist for BRA and MEX and are a *fetched zero* for the rest.
 *   - `dc_announcements_12mo` RETIRED. Announcement counting has no source and
 *     no defensible method.
 *   - `ai_talent_stock` RETIRED. arXiv has no affiliation field and LinkedIn has
 *     no API, so the "arXiv + LinkedIn proxy" was unreproducible. Replaced by
 *     GitHub Innovation Graph active developers (CC0, all 25) — labelled a proxy.
 *   - `semi_imports_musd` REPLACED with the real CEPII BACI HS6 chip-trade table.
 *   - `pub_ai_deployments` RETIRED. No registry of public-sector AI deployments
 *     exists anywhere on earth.
 *   - `renewable_mw` KEPT as a source series (Ember, plus IRENA in native MW);
 *     Trinidad & Tobago's fabricated cell is GONE, not re-estimated.
 *   - `cable_tbps` RETIRED. The free TeleGeography tier has no capacity field at
 *     all — every Tbps number in circulation for these countries is invented.
 *   - `cloud_regions` has no baked value: all three probed sources (AWS, Azure,
 *     GCP) are `redistribute:false`, so their values may only ever be a citation
 *     reference. The old table also counted Oracle, which none of the three
 *     sources covers at all.
 *
 * THE RULE THIS FILE NOW OBEYS
 * ---------------------------------------------------------------------------
 * Every number emitted here is READ OUT of `public/data/parameter-cache/`, where
 * `scripts/ingest-multisource.ts` wrote it together with the citation id, the
 * deep link and the vintage of the payload it came from. There is no literal
 * value table left in this file and no arithmetic on a fetched number.
 *
 * Three states, and they are not interchangeable:
 *   `status: "sourced"`       value present, cited.
 *   `status: "sourced-zero"`  the source reports zero. A published finding —
 *                             22 countries with no power reactor, 25 with no
 *                             named quantum computer — not a gap.
 *   `status: "no-source"`     `value: null`. The country is absent from the
 *                             payload. Never a zero, never an estimate.
 *
 * Licence gate: a prefix whose `state/frontier-sources.json` record says
 * `license.redistribute === false` THROWS here. Cite-only sources may only ever
 * be a citation reference; their values must never reach a baked surface.
 *
 * Output: public/data/frontier-indicators/<ISO>.json (25 countries)
 *         public/data/frontier-indicators/_index.json (regional roll-up)
 * Guard:  scripts/check-frontier-provenance.ts (wired into `prebuild`).
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deepLinkFor } from "../src/lib/source-registry";
import { FRONTIER_INDICATOR_IDS } from "./sources/frontier/roster";
import { ISO3_COUNTRIES, ISO3_TO_ISO2 } from "./sources/lib";

/** Registry deep-link is the single source of truth for frontier citation URLs.
 *  Parameter-cache cells may still carry a stale adapter URL from an earlier
 *  ingest; never republish that over what `deepLinkFor` resolves today. */
function frontierDeepLink(citationId: string, fallback?: string | null): string | null {
  try {
    const url = deepLinkFor(citationId);
    if (url) return url;
  } catch {
    /* fall through */
  }
  return fallback ?? null;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PCACHE = path.join(ROOT, "public", "data", "parameter-cache");
const OUT_DIR = path.join(ROOT, "public", "data", "frontier-indicators");
const FRONTIER_SOURCES = path.join(ROOT, "state", "frontier-sources.json");

export const SCHEMA_VERSION = 2;

// ─── Domains ────────────────────────────────────────────────────────────────

type DomainId =
  | "ai-compute" | "semiconductors" | "nuclear" | "biotech" | "quantum"
  | "space" | "patents" | "research-talent" | "energy-datacenter" | "industry";

const DOMAIN_ORDER: DomainId[] = [
  "ai-compute", "semiconductors", "nuclear", "biotech", "quantum",
  "space", "patents", "research-talent", "energy-datacenter", "industry",
];

/** `domain` as spelled in state/frontier-sources.json → the id used here. */
const DOMAIN_FROM_RECORD: Record<string, DomainId> = {
  "ai-compute": "ai-compute",
  semiconductors: "semiconductors",
  nuclear: "nuclear",
  biotech: "biotech",
  quantum: "quantum",
  space: "space",
  "patents-ip": "patents",
  "research-talent": "research-talent",
  "energy-compute": "energy-datacenter",
  "industry-deployment": "industry",
};

interface DomainMeta {
  label_es: string; label_en: string; label_pt: string;
  /** What the domain can and cannot measure — spec §3, applied verbatim. */
  note_es: string; note_en: string; note_pt: string;
}

const DOMAINS: Record<DomainId, DomainMeta> = {
  "ai-compute": {
    label_es: "IA y cómputo", label_en: "AI and compute", label_pt: "IA e computação",
    note_es:
      "Ninguna fuente publica FLOPs instalados por país. Lo medible es el catálogo de clústeres de Epoch AI, que registra sistemas en Brasil y México y un cero obtenido de la fuente en el resto. Las instalaciones de centros de datos mapeadas en OpenStreetMap no entraron en esta cosecha: el endpoint Overpass rechaza la conexión desde el host de ingesta, y una consulta que falla no es un cero.",
    note_en:
      "No source publishes installed FLOPs per country. What is measurable is Epoch AI's cluster catalogue, which records systems in Brazil and Mexico and a fetched zero everywhere else. OpenStreetMap-mapped data-centre facilities are not in this harvest: the Overpass endpoint refuses the connection from the ingest host, and a failed query is not a zero.",
    note_pt:
      "Nenhuma fonte publica FLOPs instalados por país. O que é mensurável é o catálogo de clusters da Epoch AI, que registra sistemas no Brasil e no México e um zero obtido da fonte no restante. As instalações de data centers mapeadas no OpenStreetMap não entraram nesta colheita: o endpoint Overpass recusa a conexão a partir do host de ingestão, e uma consulta que falha não é um zero.",
  },
  semiconductors: {
    label_es: "Semiconductores", label_en: "Semiconductors", label_pt: "Semicondutores",
    note_es:
      "El comercio de chips es lo único que existe para los 25 países, y existe porque CEPII reconcilia Comtrade e incluye a los once países que no reportan. La región no aparece en ninguno de los 403 proveedores de la cadena de suministro de ETO: es 100 % importadora, sin presencia aguas arriba.",
    note_en:
      "Chip trade is the one thing that exists for all 25 countries, and it exists because CEPII reconciles Comtrade and covers the eleven non-reporters. The region appears in none of ETO's 403 supply-chain providers: a 100% importer with no upstream presence.",
    note_pt:
      "O comércio de chips é a única coisa que existe para os 25 países, e existe porque o CEPII reconcilia o Comtrade e cobre os onze não declarantes. A região não aparece em nenhum dos 403 fornecedores da cadeia de suprimentos da ETO: 100 % importadora, sem presença a montante.",
  },
  nuclear: {
    label_es: "Nuclear", label_en: "Nuclear", label_pt: "Nuclear",
    note_es:
      "El OIEA publica el cero: 22 países registran cero reactores de potencia operables como dato obtenido, no como celda vacía. Los factores de carga de PRIS y los depósitos de uranio de UDEPO no son recuperables por HTTP y quedan sin fuente.",
    note_en:
      "The IAEA publishes the zero: 22 countries record zero operable power reactors as a fetched value, not an empty cell. PRIS load factors and UDEPO uranium deposits are not retrievable over HTTP and remain unsourced.",
    note_pt:
      "A AIEA publica o zero: 22 países registram zero reatores de potência operáveis como valor obtido, não como célula vazia. Os fatores de carga do PRIS e os depósitos de urânio do UDEPO não são recuperáveis por HTTP e ficam sem fonte.",
  },
  biotech: {
    label_es: "Biotecnología", label_en: "Biotech", label_pt: "Biotecnologia",
    note_es:
      "Los ensayos clínicos, las muestras genómicas y el financiamiento externo cubren los 25 países. Los conteos de ClinicalTrials.gov son pisos: ReBEC, RPCEC y REPEC no tienen API accesible y no son visibles aquí.",
    note_en:
      "Clinical trials, genomic samples and foreign funding cover all 25 countries. ClinicalTrials.gov counts are floors: ReBEC, RPCEC and REPEC have no reachable API and are invisible here.",
    note_pt:
      "Ensaios clínicos, amostras genômicas e financiamento externo cobrem os 25 países. As contagens do ClinicalTrials.gov são pisos: ReBEC, RPCEC e REPEC não têm API acessível e são invisíveis aqui.",
  },
  quantum: {
    label_es: "Cuántica", label_en: "Quantum", label_pt: "Quântica",
    note_es:
      "Presencia en investigación, ausencia en ingeniería. La región publica trabajos cuánticos, no registra una sola máquina nombrada y no supera el umbral de reporte de GitHub en el tema quantum-computing en ninguna de las 25 economías.",
    note_en:
      "Research presence, engineering absence. The region publishes quantum work, holds not one named machine, and never rises above GitHub's reporting threshold on the quantum-computing topic in any of the 25 economies.",
    note_pt:
      "Presença em pesquisa, ausência em engenharia. A região publica trabalhos quânticos, não registra uma única máquina nomeada e não supera o limiar de reporte do GitHub no tema quantum-computing em nenhuma das 25 economias.",
  },
  space: {
    label_es: "Espacio", label_en: "Space", label_pt: "Espaço",
    note_es:
      "Los catálogos de objetos y las escenas de observación terrestre son públicos; las posiciones orbitales y las notificaciones de espectro no lo son (la UIT las cobra por suscripción). La oferta de observación europea y estadounidense sobre la geometría de cada país mide subsidio extranjero, no capacidad propia.",
    note_en:
      "Object catalogues and Earth-observation scenes are public; orbital slots and spectrum filings are not (the ITU charges for them). European and American observation supply over each country's geometry measures a foreign subsidy, not domestic capability.",
    note_pt:
      "Os catálogos de objetos e as cenas de observação da Terra são públicos; as posições orbitais e as notificações de espectro não são (a UIT as cobra por assinatura). A oferta de observação europeia e norte-americana sobre a geometria de cada país mede subsídio estrangeiro, não capacidade própria.",
  },
  patents: {
    label_es: "Patentes y propiedad intelectual", label_en: "Patents and IP", label_pt: "Patentes e propriedade intelectual",
    note_es:
      "Solo Chile y Colombia llevan valores. No es un fallo de cobertura: la OMPI, la OCDE y RICYT publican conteos por campo tecnológico para los 25 países bajo términos que prohíben republicar los valores. Únicamente los registros nacionales de Chile (CC0) y Colombia (CC BY-SA) permiten hornear el número.",
    note_en:
      "Only Chile and Colombia carry values. That is not a coverage failure: WIPO, the OECD and RICYT publish technology-field counts for all 25 countries under terms that forbid republishing the values. Only Chile's national register (CC0) and Colombia's (CC BY-SA) allow the number to be baked.",
    note_pt:
      "Somente Chile e Colômbia trazem valores. Não é uma falha de cobertura: OMPI, OCDE e RICYT publicam contagens por campo tecnológico para os 25 países sob termos que proíbem republicar os valores. Apenas os registros nacionais do Chile (CC0) e da Colômbia (CC BY-SA) permitem assar o número.",
  },
  "research-talent": {
    label_es: "Investigación y talento", label_en: "Research and talent", label_pt: "Pesquisa e talento",
    note_es:
      "La medida de talento más cercana que existe con licencia abierta es el conteo trimestral de desarrolladores activos de GitHub, disponible para los 25 países sin un solo nulo. Es un proxy de cuentas geolocalizadas, no un censo de residentes.",
    note_en:
      "The closest openly licensed talent measure that exists is GitHub's quarterly active-developer count, available for all 25 countries with no nulls. It is a proxy over geolocated accounts, not a census of residents.",
    note_pt:
      "A medida de talento mais próxima que existe com licença aberta é a contagem trimestral de desenvolvedores ativos do GitHub, disponível para os 25 países sem um único nulo. É um proxy sobre contas geolocalizadas, não um censo de residentes.",
  },
  "energy-datacenter": {
    label_es: "Energía y centros de datos", label_en: "Energy and data centres", label_pt: "Energia e data centers",
    note_es:
      "El sobre de emplazamiento es computable: capacidad firme limpia georreferenciada, estrés hídrico con ponderación industrial y rendimiento fotovoltaico en el sitio. Lo que no existe en abierto son los MW y la superficie de los centros de datos comerciales.",
    note_en:
      "The siting envelope is computable: geolocated clean-firm capacity, industrially weighted water stress and on-site PV yield. What does not exist openly is commercial data-centre MW and floor area.",
    note_pt:
      "O envelope de localização é computável: capacidade firme limpa georreferenciada, estresse hídrico com ponderação industrial e rendimento fotovoltaico no local. O que não existe em aberto são os MW e a área dos data centers comerciais.",
  },
  industry: {
    label_es: "Industria y despliegue", label_en: "Industry and deployment", label_pt: "Indústria e implantação",
    note_es:
      "Sin valores horneados. No existe registro alguno de despliegues de IA en el sector público, ni fuente abierta y estructurada de capital de riesgo deep-tech por país. Las fuentes de compra pública (SECOP, PNCP, ChileCompra) miden CONTRATACIÓN, no despliegue, y todavía no están ingeridas. La serie de densidad de robots de la IFR cubre 21 economías y ninguna es de esta región: no es que la región vaya atrasada en automatización, es que no está medida.",
    note_en:
      "No baked values. No registry of public-sector AI deployments exists anywhere, and there is no free structured source of deep-tech venture funding per country. Procurement sources (SECOP, PNCP, ChileCompra) measure CONTRACTING, not deployment, and are not yet ingested. IFR's robot-density series covers 21 economies and not one of ours: the region is not merely behind on automation, it is not measured at all.",
    note_pt:
      "Sem valores assados. Não existe nenhum registro de implantações de IA no setor público, nem fonte aberta e estruturada de capital de risco deep-tech por país. As fontes de compras públicas (SECOP, PNCP, ChileCompra) medem CONTRATAÇÃO, não implantação, e ainda não foram ingeridas. A série de densidade de robôs da IFR cobre 21 economias e nenhuma é desta região: a região não está apenas atrasada em automação, ela não é medida.",
  },
};

// ─── The prefix → source map ────────────────────────────────────────────────

/**
 * Citation-id prefix → the source key that minted it, per
 * `state/FRONTIER_CITATION_PREFIXES.md` (the authority for the adapter phase).
 * This is the ONLY hand-written mapping left in this file: it maps identifiers
 * to identifiers, never a country to a number. Domain, licence, name and deep
 * link all come from `state/frontier-sources.json`.
 *
 * Prefixes are matched LONGEST-FIRST, exactly as `inferSourceKey` does, so
 * `openaire-quantum-` resolves before `openaire-`.
 *
 * `domain_override` is set only for the two sources that have no frontier
 * record because they predate this ingest (Ember and IRENA). The Ember renewable-capacity series is kept as the
 * one surviving indicator of the eight,
 * and IRENA is the same physical quantity published natively in MW.
 */
interface PrefixSource {
  prefix: string;
  source_key: string;
  domain_override?: DomainId;
  /** Licence of a source with no frontier record. Both are already-baked platform sources. */
  license_override?: string;
}

const PREFIX_SOURCES: PrefixSource[] = [
  // AI & compute
  { prefix: "epochgpu-", source_key: "EPOCH_GPU_CLUSTERS" },
  { prefix: "epochdc-", source_key: "EPOCH_AI_DATA_CENTERS" },
  { prefix: "osmdc-", source_key: "OSM_OVERPASS_DC" },
  // Semiconductors
  { prefix: "baci-", source_key: "CEPII_BACI_HS6" },
  { prefix: "oa-semi-", source_key: "OPENALEX_SEMI" },
  // Narrow only — bare `usgs-` is the platform USGS built-in (earthquakes etc.).
  { prefix: "usgs-silicon-", source_key: "USGS_MCS_SEMI_MINERALS" },
  { prefix: "usgs-ferrosilicon-", source_key: "USGS_MCS_SEMI_MINERALS" },
  // Nuclear
  { prefix: "iaea-cnpp-", source_key: "IAEA_CNPP" },
  { prefix: "iaea-rrdb-", source_key: "IAEA_RRDB" },
  { prefix: "iaea-dirac-", source_key: "IAEA_DIRAC" },
  { prefix: "iaea-inis-", source_key: "IAEA_INIS" },
  { prefix: "oa-nuclear-", source_key: "OPENALEX_NUCLEAR_FRONTIER" },
  { prefix: "onsbr-", source_key: "ONS_BR_NUCLEAR" },
  // Biotech
  { prefix: "ctgov-", source_key: "CTGOV_V2" },
  { prefix: "ena-", source_key: "ENA_INSDC_GEO" },
  { prefix: "gwas-", source_key: "GWAS_CATALOG_ANCESTRY" },
  { prefix: "nihrpt-", source_key: "NIH_REPORTER" },
  { prefix: "pathoplexus-", source_key: "PATHOPLEXUS_LAPIS" },
  { prefix: "anvisa-", source_key: "ANVISA_MEDICAMENTOS" },
  // Quantum
  { prefix: "oa-quantum-", source_key: "OPENALEX_QUANTUM_WORKS" },
  { prefix: "openaire-quantum-", source_key: "OPENAIRE_QUANTUM" },
  { prefix: "ghigq-", source_key: "GITHUB_INNOVATION_GRAPH_QUANTUM" },
  { prefix: "wdquantum-", source_key: "WIKIDATA_QUANTUM_HARDWARE" },
  // Space
  { prefix: "gcat-satcat-", source_key: "GCAT_SATCAT" },
  { prefix: "bdcstac-", source_key: "INPE_BDC_STAC" },
  { prefix: "cdse-", source_key: "COPERNICUS_CDSE" },
  { prefix: "landsat-", source_key: "USGS_LANDSATLOOK_STAC" },
  { prefix: "nasacmr-", source_key: "NASA_CMR" },
  { prefix: "satnogs-", source_key: "SATNOGS_NETWORK" },
  { prefix: "igs-", source_key: "IGS_NETWORK" },
  // Patents & IP
  { prefix: "inapi-", source_key: "INAPI_CL_PATENTS" },
  { prefix: "sicco-", source_key: "SIC_CO_PATENTS_IPC" },
  // Research & talent
  { prefix: "doaj-", source_key: "DOAJ" },
  { prefix: "github-", source_key: "GITHUB_INNOVATION_GRAPH" },
  { prefix: "openaire-", source_key: "OPENAIRE_GRAPH" },
  { prefix: "oa-frontier-", source_key: "OPENALEX_FRONTIER_TOPICS" },
  { prefix: "orcid-", source_key: "ORCID_PUBLIC" },
  { prefix: "ror-", source_key: "ROR" },
  { prefix: "re3data-", source_key: "RE3DATA" },
  // Energy & data centres
  { prefix: "aqueduct-", source_key: "WRI_AQUEDUCT40" },
  { prefix: "gppd-", source_key: "WRI_GPPD" },
  { prefix: "gsa-", source_key: "GLOBAL_SOLAR_ATLAS" },
  { prefix: "gemnuc-", source_key: "GEM_NUCLEAR_TRACKER" },
  { prefix: "pdbfac-", source_key: "PEERINGDB_FAC" },
  { prefix: "lacnic-", source_key: "LACNIC_DELEGATED" },
  { prefix: "ember-re-capacity-gw-", source_key: "EMBER", domain_override: "energy-datacenter", license_override: "cc-by" },
  { prefix: "irena-re-capacity-", source_key: "IRENA", domain_override: "energy-datacenter", license_override: "open" },
  // Industry & deployment
  { prefix: "secopfr-", source_key: "SECOP_FRONTIER_SLICE" },
  { prefix: "gleif-", source_key: "GLEIF_LEI" },
];

/**
 * What the number actually counts, per source. Spec §7.5 ("framing rules that
 * are not optional") is applied here and nowhere else, so a reader who follows
 * the citation and a reader who only sees the tile get the same caveat.
 */
const SOURCE_FRAMING: Record<string, { es: string; en: string; pt: string }> = {
  EPOCH_GPU_CLUSTERS: {
    es: "Clústeres de cómputo de IA catalogados por Epoch AI y su capacidad expresada en equivalentes H100. Cuenta sistemas catalogados, no cómputo instalado: ninguna fuente publica FLOPs instalados por país. Un cero es un cero de catálogo verificado, no un dato faltante.",
    en: "AI compute clusters catalogued by Epoch AI and their capacity expressed in H100-equivalents. Counts catalogued systems, not installed compute: no source publishes installed FLOPs per country. A zero is a verified catalogue zero, not a missing value.",
    pt: "Clusters de computação de IA catalogados pela Epoch AI e sua capacidade expressa em equivalentes H100. Conta sistemas catalogados, não computação instalada: nenhuma fonte publica FLOPs instalados por país. Um zero é um zero de catálogo verificado, não um valor ausente.",
  },
  EPOCH_AI_DATA_CENTERS: {
    es: "Centros de datos de IA frontera en el rastreador de Epoch AI. Cero de 83 en todo el mundo está en alguno de los 25 países: el cero es el hallazgo.",
    en: "Frontier AI data centres in Epoch AI's tracker. Zero of 83 worldwide sit in any of the 25 countries: the zero is the finding.",
    pt: "Data centers de IA de fronteira no rastreador da Epoch AI. Zero de 83 no mundo estão em algum dos 25 países: o zero é o achado.",
  },
  OSM_OVERPASS_DC: {
    es: "Instalaciones de centros de datos MAPEADAS en OpenStreetMap: una cota inferior dependiente del esfuerzo de mapeo, nunca un censo de instalaciones.",
    en: "Data-centre facilities MAPPED in OpenStreetMap: a lower bound that depends on mapping effort, never a census of facilities.",
    pt: "Instalações de data centers MAPEADAS no OpenStreetMap: um limite inferior dependente do esforço de mapeamento, nunca um censo de instalações.",
  },
  CEPII_BACI_HS6: {
    es: "Comercio de bienes a seis dígitos del Sistema Armonizado, reconciliado por CEPII a partir de Comtrade; incluye a los once países de la región que no reportan a Comtrade. Valores FOB convertidos a millones de USD en la ingesta (la fuente publica miles).",
    en: "Six-digit Harmonized System goods trade, reconciled by CEPII from Comtrade; covers the eleven countries in the region that do not report to Comtrade. FOB values converted to millions of USD at ingest (the source publishes thousands).",
    pt: "Comércio de bens a seis dígitos do Sistema Harmonizado, reconciliado pelo CEPII a partir do Comtrade; cobre os onze países da região que não reportam ao Comtrade. Valores FOB convertidos para milhões de USD na ingestão (a fonte publica milhares).",
  },
  OPENALEX_SEMI: {
    es: "Publicaciones indexadas en OpenAlex con al menos una afiliación en el país. Mide producción de investigación, no capacidad de fabricación.",
    en: "Publications indexed in OpenAlex with at least one affiliation in the country. Measures research output, not fabrication capability.",
    pt: "Publicações indexadas na OpenAlex com pelo menos uma afiliação no país. Mede produção de pesquisa, não capacidade de fabricação.",
  },
  USGS_MCS_SEMI_MINERALS: {
    es: "Producción minera estimada por el USGS en los Mineral Commodity Summaries. Brasil es el único país de la región nombrado en la serie de silicio.",
    en: "Mine production estimated by the USGS in the Mineral Commodity Summaries. Brazil is the only country in the region named in the silicon series.",
    pt: "Produção mineral estimada pelo USGS nos Mineral Commodity Summaries. O Brasil é o único país da região nomeado na série do silício.",
  },
  IAEA_CNPP: {
    es: "Reactores de potencia operables, en construcción y capacidad instalada según el perfil país del OIEA. Veintidós países registran un cero OBTENIDO de la fuente, no una celda vacía.",
    en: "Operable and under-construction power reactors and installed capacity, from the IAEA country profile. Twenty-two countries carry a zero FETCHED from the source, not an empty cell.",
    pt: "Reatores de potência operáveis e em construção e capacidade instalada, do perfil de país da AIEA. Vinte e dois países registram um zero OBTIDO da fonte, não uma célula vazia.",
  },
  IAEA_RRDB: {
    es: "Reactores de investigación en la base del OIEA, con su potencia térmica. Cuenta reactores registrados; la utilización efectiva es una columna aparte de esa base.",
    en: "Research reactors in the IAEA database, with their thermal power. Counts registered reactors; effective utilisation is a separate column of that database.",
    pt: "Reatores de pesquisa na base da AIEA, com sua potência térmica. Conta reatores registrados; a utilização efetiva é uma coluna separada dessa base.",
  },
  IAEA_DIRAC: {
    es: "Centros de radioterapia registrados en DIRAC. Las columnas de equipamiento están SUPRIMIDAS en el nivel público del directorio: la ausencia de aceleradores lineales en DIRAC nunca significa que un país tenga cero. Belice y Haití no figuran en el directorio, así que quedan sin fuente y no en cero.",
    en: "Radiotherapy centres on record in DIRAC. Equipment columns are SUPPRESSED in the public tier of the directory: an absent linear-accelerator figure in DIRAC never means a country has zero. Belize and Haiti are not in the directory at all, so they are no-source, not zero.",
    pt: "Centros de radioterapia registrados no DIRAC. As colunas de equipamento são SUPRIMIDAS no nível público do diretório: a ausência de aceleradores lineares no DIRAC nunca significa que um país tenha zero. Belize e Haiti não constam do diretório, portanto ficam sem fonte e não em zero.",
  },
  IAEA_INIS: {
    es: "Registros bibliográficos nucleares indexados en INIS con país de afiliación: literatura gris y memoria institucional, no capacidad instalada.",
    en: "Nuclear bibliographic records indexed in INIS by country of affiliation: grey literature and institutional memory, not installed capability.",
    pt: "Registros bibliográficos nucleares indexados no INIS por país de afiliação: literatura cinzenta e memória institucional, não capacidade instalada.",
  },
  OPENALEX_NUCLEAR_FRONTIER: {
    es: "Trabajos de ingeniería nuclear y de fusión indexados en OpenAlex con afiliación en el país. Producción científica, no capacidad industrial.",
    en: "Nuclear-engineering and fusion works indexed in OpenAlex with an affiliation in the country. Scientific output, not industrial capability.",
    pt: "Trabalhos de engenharia nuclear e de fusão indexados na OpenAlex com afiliação no país. Produção científica, não capacidade industrial.",
  },
  ONS_BR_NUCLEAR: {
    es: "Generación horaria medida por el Operador Nacional do Sistema para Angra 1 y Angra 2. Solo Brasil publica esta serie; es salida medida, no capacidad declarada.",
    en: "Hourly generation measured by Brazil's Operador Nacional do Sistema for Angra 1 and Angra 2. Only Brazil publishes this series; it is measured output, not declared capacity.",
    pt: "Geração horária medida pelo Operador Nacional do Sistema para Angra 1 e Angra 2. Somente o Brasil publica esta série; é saída medida, não capacidade declarada.",
  },
  GEM_NUCLEAR_TRACKER: {
    es: "Capacidad nuclear AÑADIDA en el rastreador de Global Energy Monitor, no capacidad en operación. Argentina figura con 1.763 MW añadidos frente a 1.631 MWe operables en el perfil del OIEA: son dos magnitudes distintas.",
    en: "Nuclear capacity ADDED in Global Energy Monitor's tracker, not operating capacity. Argentina shows 1,763 MW added against 1,631 MWe operable in the IAEA profile: two different quantities.",
    pt: "Capacidade nuclear ADICIONADA no rastreador do Global Energy Monitor, não capacidade em operação. A Argentina aparece com 1.763 MW adicionados contra 1.631 MWe operáveis no perfil da AIEA: são duas grandezas distintas.",
  },
  CTGOV_V2: {
    es: "Ensayos clínicos registrados en ClinicalTrials.gov con sede en el país. Son un PISO: los registros nacionales ReBEC (Brasil), RPCEC (Cuba) y REPEC (Perú) no tienen API accesible y no están contados aquí; el caso cubano especialmente.",
    en: "Clinical trials registered on ClinicalTrials.gov with a site in the country. These are FLOORS: the national registries ReBEC (Brazil), RPCEC (Cuba) and REPEC (Peru) have no reachable API and are not counted here; Cuba's especially.",
    pt: "Ensaios clínicos registrados no ClinicalTrials.gov com sede no país. São um PISO: os registros nacionais ReBEC (Brasil), RPCEC (Cuba) e REPEC (Peru) não têm API acessível e não estão contados aqui; o caso cubano especialmente.",
  },
  ENA_INSDC_GEO: {
    es: "Muestras genómicas depositadas en el archivo INSDC con país de origen declarado. Mide material genético que salió hacia bases globales, no capacidad de secuenciación nacional.",
    en: "Genomic samples deposited in the INSDC archive with a declared country of origin. Measures genetic material that flowed into global databases, not national sequencing capacity.",
    pt: "Amostras genômicas depositadas no arquivo INSDC com país de origem declarado. Mede material genético que fluiu para bases globais, não capacidade nacional de sequenciamento.",
  },
  GWAS_CATALOG_ANCESTRY: {
    es: "Estudios y registros de participantes en el catálogo GWAS por país de reclutamiento. Un cero significa que la medicina genómica entrenada en cualquier parte del mundo nunca ha visto a esa población.",
    en: "Studies and participant records in the GWAS Catalog by country of recruitment. A zero means genomic medicine trained anywhere on earth has never seen that population.",
    pt: "Estudos e registros de participantes no GWAS Catalog por país de recrutamento. Um zero significa que a medicina genômica treinada em qualquer lugar do mundo nunca viu aquela população.",
  },
  NIH_REPORTER: {
    es: "Proyectos y montos financiados por los Institutos Nacionales de Salud de EE. UU. con institución ejecutora en el país. Mide dependencia de financiamiento externo, no inversión nacional.",
    en: "Projects and amounts funded by the US National Institutes of Health with a performing institution in the country. Measures foreign-funding dependency, not domestic investment.",
    pt: "Projetos e montantes financiados pelos Institutos Nacionais de Saúde dos EUA com instituição executora no país. Mede dependência de financiamento externo, não investimento nacional.",
  },
  PATHOPLEXUS_LAPIS: {
    es: "Genomas de patógenos publicados con licencia abierta en Pathoplexus. Es la alternativa abierta a GISAID y cubre solo los organismos que Pathoplexus aloja.",
    en: "Pathogen genomes published under an open licence on Pathoplexus. It is the open alternative to GISAID and covers only the organisms Pathoplexus hosts.",
    pt: "Genomas de patógenos publicados sob licença aberta no Pathoplexus. É a alternativa aberta ao GISAID e cobre apenas os organismos que o Pathoplexus hospeda.",
  },
  ANVISA_MEDICAMENTOS: {
    es: "Registros sanitarios vigentes en el padrón de ANVISA. Solo Brasil publica el registro completo de medicamentos con licencia abierta.",
    en: "Active marketing authorisations in ANVISA's register. Only Brazil publishes its full medicines register under an open licence.",
    pt: "Registros sanitários vigentes no cadastro da ANVISA. Somente o Brasil publica o registro completo de medicamentos sob licença aberta.",
  },
  OPENALEX_QUANTUM_WORKS: {
    es: "Trabajos de computación cuántica indexados en OpenAlex con afiliación en el país. Producción científica; no implica hardware ni programa nacional.",
    en: "Quantum-computing works indexed in OpenAlex with an affiliation in the country. Scientific output; implies neither hardware nor a national programme.",
    pt: "Trabalhos de computação quântica indexados na OpenAlex com afiliação no país. Produção científica; não implica hardware nem programa nacional.",
  },
  OPENAIRE_QUANTUM: {
    es: "Publicaciones cuánticas en el grafo de OpenAIRE, la única fuente cuántica con una fila para los 25 países. Seis de esas filas son un cero obtenido de la fuente.",
    en: "Quantum publications in the OpenAIRE graph, the one quantum source with a row for all 25 countries. Six of those rows are a fetched zero.",
    pt: "Publicações quânticas no grafo da OpenAIRE, a única fonte quântica com uma linha para os 25 países. Seis dessas linhas são um zero obtido da fonte.",
  },
  GITHUB_INNOVATION_GRAPH_QUANTUM: {
    es: "Personas que empujaron código al tema quantum-computing en un trimestre. El tema NUNCA supera el umbral de reporte de GitHub en ninguna de las 25 economías: es un cero de umbral, no una afirmación de que no haya desarrolladores.",
    en: "People pushing code to the quantum-computing topic in a quarter. The topic NEVER rises above GitHub's reporting threshold in any of the 25 economies: a threshold zero, not a claim that there are no developers.",
    pt: "Pessoas que enviaram código ao tema quantum-computing em um trimestre. O tema NUNCA supera o limiar de reporte do GitHub em nenhuma das 25 economias: é um zero de limiar, não uma afirmação de que não há desenvolvedores.",
  },
  WIKIDATA_QUANTUM_HARDWARE: {
    es: "Computadoras cuánticas nombradas en Wikidata con país de sede. Ninguna de las nueve máquinas nombradas está en la región; la consulta es re-ejecutable y el cero es citable.",
    en: "Named quantum computers in Wikidata with a host country. None of the nine named machines is in the region; the query is re-runnable and the zero is citable.",
    pt: "Computadores quânticos nomeados na Wikidata com país-sede. Nenhuma das nove máquinas nomeadas está na região; a consulta é reexecutável e o zero é citável.",
  },
  GCAT_SATCAT: {
    es: "Objetos espaciales del catálogo GCAT atribuidos al país por código de propietario. Uruguay encabeza la región por el domicilio corporativo de Satellogic, no por un programa estatal.",
    en: "Space objects in the GCAT catalogue attributed to the country by owner code. Uruguay leads the region through Satellogic's corporate domicile, not through a state programme.",
    pt: "Objetos espaciais do catálogo GCAT atribuídos ao país por código de proprietário. O Uruguai lidera a região pelo domicílio corporativo da Satellogic, não por um programa estatal.",
  },
  INPE_BDC_STAC: {
    es: "Escenas del Brazil Data Cube (Amazonia-1 y CBERS) que cubren la geometría del país: la única oferta de observación terrestre soberana de la región.",
    en: "Brazil Data Cube scenes (Amazonia-1 and CBERS) covering the country's geometry: the region's only sovereign Earth-observation supply.",
    pt: "Cenas do Brazil Data Cube (Amazonia-1 e CBERS) que cobrem a geometria do país: a única oferta de observação da Terra soberana da região.",
  },
  COPERNICUS_CDSE: {
    es: "Productos Sentinel-2 disponibles sobre la geometría del país. Mide el subsidio europeo de observación recibido, no capacidad propia.",
    en: "Sentinel-2 products available over the country's geometry. Measures the European observation subsidy received, not domestic capability.",
    pt: "Produtos Sentinel-2 disponíveis sobre a geometria do país. Mede o subsídio europeu de observação recebido, não capacidade própria.",
  },
  USGS_LANDSATLOOK_STAC: {
    es: "Escenas Landsat Collection 2 disponibles sobre la geometría del país. Mide el subsidio estadounidense de observación recibido, no capacidad propia.",
    en: "Landsat Collection 2 scenes available over the country's geometry. Measures the American observation subsidy received, not domestic capability.",
    pt: "Cenas Landsat Collection 2 disponíveis sobre a geometria do país. Mede o subsídio norte-americano de observação recebido, não capacidade própria.",
  },
  NASA_CMR: {
    es: "Colecciones de datos de observación terrestre del catálogo de la NASA que cubren el país: oferta de datos disponible, no capacidad de adquisición.",
    en: "Earth-observation data collections in NASA's catalogue covering the country: available data supply, not acquisition capability.",
    pt: "Coleções de dados de observação da Terra no catálogo da NASA que cobrem o país: oferta de dados disponível, não capacidade de aquisição.",
  },
  SATNOGS_NETWORK: {
    es: "Estaciones terrenas REGISTRADAS en la red SatNOGS. Es infraestructura voluntaria registrada en el país y, en parte, un artefacto de participación en la comunidad.",
    en: "Ground stations REGISTERED in the SatNOGS network. Volunteer infrastructure registered in the country and, in part, an artefact of community engagement.",
    pt: "Estações terrestres REGISTRADAS na rede SatNOGS. Infraestrutura voluntária registrada no país e, em parte, um artefato de participação na comunidade.",
  },
  IGS_NETWORK: {
    es: "Estaciones de referencia GNSS del IGS alojadas en el país, con agencia operadora: infraestructura geodésica estatal.",
    en: "IGS GNSS reference stations hosted in the country, with the operating agency: state geodetic infrastructure.",
    pt: "Estações de referência GNSS do IGS hospedadas no país, com agência operadora: infraestrutura geodésica estatal.",
  },
  INAPI_CL_PATENTS: {
    es: "Solicitudes de patente de invención en el registro nacional chileno, clasificadas por código CIP. INAPI publica el registro completo en CC0: es el registro nacional más permisivo de la región.",
    en: "Invention patent applications in Chile's national register, classified by IPC code. INAPI publishes the full register under CC0: the most permissive national register in the region.",
    pt: "Pedidos de patente de invenção no registro nacional chileno, classificados por código CIP. O INAPI publica o registro completo em CC0: o registro nacional mais permissivo da região.",
  },
  SIC_CO_PATENTS_IPC: {
    es: "Solicitudes de patente en el registro de la Superintendencia de Industria y Comercio de Colombia, con código CIP y marca de residencia. Publicadas y presentadas son conteos distintos y no deben sumarse.",
    en: "Patent applications in the register of Colombia's Superintendencia de Industria y Comercio, with IPC code and a residency flag. Published and filed are different counts and must not be added together.",
    pt: "Pedidos de patente no registro da Superintendencia de Industria y Comercio da Colômbia, com código CIP e marca de residência. Publicados e apresentados são contagens distintas e não devem ser somados.",
  },
  DOAJ: {
    es: "Revistas de acceso abierto registradas en DOAJ con editorial en el país. Es infraestructura de publicación REGISTRADA, en parte un artefacto de participación en el directorio.",
    en: "Open-access journals registered in DOAJ with a publisher in the country. REGISTERED publishing infrastructure, in part an artefact of engagement with the directory.",
    pt: "Revistas de acesso aberto registradas no DOAJ com editora no país. Infraestrutura de publicação REGISTRADA, em parte um artefato de participação no diretório.",
  },
  GITHUB_INNOVATION_GRAPH: {
    es: "Desarrolladores activos, repositorios y actividad por economía en el Innovation Graph de GitHub. Son CUENTAS GEOLOCALIZADAS, no residentes: un piso para Cuba y Venezuela. Es la medida de talento abierta más cercana que existe y sigue siendo un proxy, no un censo.",
    en: "Active developers, repositories and activity per economy in GitHub's Innovation Graph. These are GEOLOCATED ACCOUNTS, not residents: a floor for Cuba and Venezuela. The closest open talent measure that exists, and still a proxy, not a census.",
    pt: "Desenvolvedores ativos, repositórios e atividade por economia no Innovation Graph do GitHub. São CONTAS GEOLOCALIZADAS, não residentes: um piso para Cuba e Venezuela. É a medida de talento aberta mais próxima que existe e continua sendo um proxy, não um censo.",
  },
  OPENAIRE_GRAPH: {
    es: "Publicaciones del grafo de OpenAIRE con afiliación en el país filtradas por palabra clave de frontera. Depende de la cobertura de repositorios nacionales en OpenAIRE.",
    en: "OpenAIRE graph publications with an affiliation in the country, filtered by frontier keyword. Depends on how well national repositories are covered in OpenAIRE.",
    pt: "Publicações do grafo da OpenAIRE com afiliação no país, filtradas por palavra-chave de fronteira. Depende da cobertura de repositórios nacionais na OpenAIRE.",
  },
  OPENALEX_FRONTIER_TOPICS: {
    es: "Trabajos en temas de frontera indexados en OpenAlex con afiliación en el país. Un trabajo con coautoría extranjera cuenta para ambos países.",
    en: "Frontier-topic works indexed in OpenAlex with an affiliation in the country. A work with a foreign co-author counts for both countries.",
    pt: "Trabalhos em temas de fronteira indexados na OpenAlex com afiliação no país. Um trabalho com coautoria estrangeira conta para ambos os países.",
  },
  ORCID_PUBLIC: {
    es: "Registros ORCID con afiliación declarada a instituciones de educación superior del país. Es la única ruta abierta que existe a la movilidad de investigadores, y depende de que la persona haya llenado su historial.",
    en: "ORCID records with a declared affiliation to higher-education institutions in the country. The only open route to researcher mobility that exists, and it depends on the person having filled in their history.",
    pt: "Registros ORCID com afiliação declarada a instituições de ensino superior do país. É a única rota aberta à mobilidade de pesquisadores que existe, e depende de a pessoa ter preenchido seu histórico.",
  },
  ROR: {
    es: "Organizaciones de investigación REGISTRADAS en ROR con sede en el país. \"Registradas en\" es una medida de participación en el registro tanto como de densidad institucional.",
    en: "Research organisations REGISTERED in ROR with a location in the country. \"Registered in\" measures engagement with the registry as much as institutional density.",
    pt: "Organizações de pesquisa REGISTRADAS no ROR com sede no país. \"Registradas em\" mede participação no registro tanto quanto densidade institucional.",
  },
  RE3DATA: {
    es: "Repositorios de datos de investigación registrados en re3data con país declarado. El filtro por país solo funciona en el endpoint beta; el estable devuelve el registro global entero.",
    en: "Research-data repositories registered in re3data with a declared country. The country filter only works on the beta endpoint; the stable one returns the entire global registry.",
    pt: "Repositórios de dados de pesquisa registrados no re3data com país declarado. O filtro por país só funciona no endpoint beta; o estável devolve todo o registro global.",
  },
  WRI_AQUEDUCT40: {
    es: "Estrés hídrico de Aqueduct 4.0 con ponderación INDUSTRIAL, que es la relevante para la refrigeración de centros de datos. No es la ponderación de riego, que da valores más altos para el mismo país.",
    en: "Aqueduct 4.0 water stress on the INDUSTRIAL weighting, which is the one relevant to data-centre cooling. It is not the irrigation weighting, which gives higher values for the same country.",
    pt: "Estresse hídrico do Aqueduct 4.0 com ponderação INDUSTRIAL, que é a relevante para o resfriamento de data centers. Não é a ponderação de irrigação, que dá valores mais altos para o mesmo país.",
  },
  WRI_GPPD: {
    es: "Capacidad de plantas de energía georreferenciadas en la Global Power Plant Database v1.3.0. Es un vintage de 2021 SIN SUCESOR: sirve para estructura y localización, nunca como capacidad instalada actual.",
    en: "Capacity of geolocated power plants in the Global Power Plant Database v1.3.0. A 2021 vintage with NO SUCCESSOR: use it for structure and location, never as current installed capacity.",
    pt: "Capacidade de usinas georreferenciadas na Global Power Plant Database v1.3.0. É um vintage de 2021 SEM SUCESSOR: serve para estrutura e localização, nunca como capacidade instalada atual.",
  },
  GLOBAL_SOLAR_ATLAS: {
    es: "Rendimiento fotovoltaico y temperatura del aire en el emplazamiento de la mayor planta firme limpia del país. Es un punto medido, no un promedio nacional.",
    en: "PV yield and air temperature at the site of the country's largest clean-firm plant. A measured point, not a national average.",
    pt: "Rendimento fotovoltaico e temperatura do ar no local da maior usina firme limpa do país. É um ponto medido, não uma média nacional.",
  },
  PEERINGDB_FAC: {
    es: "Instalaciones de interconexión registradas en PeeringDB. Registro voluntario de operadores: una cota inferior de la densidad de colocación.",
    en: "Interconnection facilities registered in PeeringDB. A voluntary operator registry: a lower bound on colocation density.",
    pt: "Instalações de interconexão registradas no PeeringDB. Registro voluntário de operadores: um limite inferior da densidade de colocation.",
  },
  LACNIC_DELEGATED: {
    es: "Recursos de numeración delegados por LACNIC. Jamaica no aparece porque es atendida por ARIN, no porque tenga cero: esa fila queda sin fuente.",
    en: "Number resources delegated by LACNIC. Jamaica is absent because it is served by ARIN, not because it has zero: that row is no-source.",
    pt: "Recursos de numeração delegados pelo LACNIC. A Jamaica não aparece porque é atendida pelo ARIN, não porque tenha zero: essa linha fica sem fonte.",
  },
  EMBER: {
    es: "Capacidad renovable instalada, incluida la hidroeléctrica, en Yearly Electricity Data de Ember. Trinidad y Tobago no tiene serie de capacidad en Ember: esa celda queda SIN VALOR, no con una estimación.",
    en: "Installed renewable capacity including hydro, from Ember's Yearly Electricity Data. Trinidad and Tobago has no capacity series in Ember: that cell carries NO VALUE, not an estimate.",
    pt: "Capacidade renovável instalada, incluindo hidrelétrica, no Yearly Electricity Data da Ember. Trinidad e Tobago não tem série de capacidade na Ember: essa célula fica SEM VALOR, não com uma estimativa.",
  },
  IRENA: {
    es: "Capacidad renovable instalada en MW según Renewable Capacity Statistics de IRENA: la misma magnitud física que Ember publica en GW, con definición y vintage propios. Las dos series difieren y ambas se publican aquí sin conciliarlas.",
    en: "Installed renewable capacity in MW from IRENA's Renewable Capacity Statistics: the same physical quantity Ember publishes in GW, on its own definition and vintage. The two series differ and both are published here without reconciling them.",
    pt: "Capacidade renovável instalada em MW segundo o Renewable Capacity Statistics da IRENA: a mesma grandeza física que a Ember publica em GW, com definição e vintage próprios. As duas séries diferem e ambas são publicadas aqui sem conciliá-las.",
  },
  SECOP_FRONTIER_SLICE: {
    es: "Contratos publicados en SECOP II cuyo objeto menciona inteligencia artificial. Mide CONTRATACIÓN, no despliegue: la primera fila de la sonda es un contrato de servicios de apoyo por COP 8,4 millones.",
    en: "Contracts published on SECOP II whose object mentions artificial intelligence. Measures CONTRACTING, not deployment: the first probe row is a COP 8.4M support-services contract.",
    pt: "Contratos publicados no SECOP II cujo objeto menciona inteligência artificial. Mede CONTRATAÇÃO, não implantação: a primeira linha da sondagem é um contrato de serviços de apoio de COP 8,4 milhões.",
  },
  GLEIF_LEI: {
    es: "Identificadores de entidad jurídica emitidos por GLEIF. Rastrean obligaciones de reporte financiero (EMIR/MiFID) y NUNCA deben leerse como \"empresas por país\".",
    en: "Legal Entity Identifiers issued by GLEIF. They track financial-reporting obligations (EMIR/MiFID) and must NEVER be read as \"companies per country\".",
    pt: "Identificadores de entidade jurídica emitidos pelo GLEIF. Rastreiam obrigações de reporte financeiro (EMIR/MiFID) e NUNCA devem ser lidos como \"empresas por país\".",
  },
};

/**
 * The eight indicators this file used to fabricate, and where the evidence for
 * each one actually lives now. Published so a consumer that remembers the old
 * ids reads the verdict instead of hitting a silent absence.
 */
const RETIRED = [
  {
    id: "compute_pflops", verdict: "retired",
    reason_es: "Ninguna fuente publica FLOPs instalados por país. El valor anterior estaba inventado para los 25 países.",
    reason_en: "No source publishes installed FLOPs per country. The previous value was fabricated for all 25 countries.",
    reason_pt: "Nenhuma fonte publica FLOPs instalados por país. O valor anterior era inventado para os 25 países.",
    replaced_by: ["epoch_ai_compute_clusters", "epoch_h100_equivalents", "epoch_frontier_ai_datacenters"],
  },
  {
    id: "dc_announcements_12mo", verdict: "retired",
    reason_es: "Contar anuncios no tiene fuente ni método defendible. La cota inferior honesta serían las instalaciones MAPEADAS en OpenStreetMap, que no pudieron cosecharse en esta ronda.",
    reason_en: "Announcement counting has no source and no defensible method. The honest lower bound would be OpenStreetMap-MAPPED facilities, which could not be harvested this round.",
    reason_pt: "Contar anúncios não tem fonte nem método defensável. O limite inferior honesto seriam as instalações MAPEADAS no OpenStreetMap, que não puderam ser colhidas nesta rodada.",
    replaced_by: ["epoch_frontier_ai_datacenters"],
  },
  {
    id: "ai_talent_stock", verdict: "retired",
    reason_es: "El proxy \"autores de arXiv + LinkedIn\" es irreproducible: arXiv no tiene campo de afiliación y LinkedIn no tiene API.",
    reason_en: "The \"arXiv authors + LinkedIn\" proxy is unreproducible: arXiv has no affiliation field and LinkedIn has no API.",
    reason_pt: "O proxy \"autores do arXiv + LinkedIn\" é irreproduzível: o arXiv não tem campo de afiliação e o LinkedIn não tem API.",
    replaced_by: ["github_developers", "openalex_frontier_ai_works", "openaire_ai_publications", "orcid_records_higher_education"],
  },
  {
    id: "semi_imports_musd", verdict: "replaced",
    reason_es: "El concepto sobrevive; los valores anteriores venían de la misma tabla escrita a mano pese a declararse citados. Ahora salen de CEPII BACI, que cubre los 25 países.",
    reason_en: "The concept survives; the previous values came from the same hand-written table despite claiming to be cited. They now come from CEPII BACI, which covers all 25 countries.",
    reason_pt: "O conceito sobrevive; os valores anteriores vinham da mesma tabela escrita à mão apesar de se declararem citados. Agora saem do CEPII BACI, que cobre os 25 países.",
    replaced_by: ["baci_ic_imports_musd", "baci_semi_devices_imports_musd", "baci_computers_imports_musd", "baci_ic_trade_balance_musd"],
  },
  {
    id: "pub_ai_deployments", verdict: "retired",
    reason_es: "No existe registro de despliegues de IA en el sector público en ninguna parte. Las fuentes de compra pública miden contratación y aún no están ingeridas.",
    reason_en: "No registry of public-sector AI deployments exists anywhere. Procurement sources measure contracting and are not yet ingested.",
    reason_pt: "Não existe registro de implantações de IA no setor público em lugar algum. As fontes de compras públicas medem contratação e ainda não foram ingeridas.",
    replaced_by: [],
  },
  {
    id: "renewable_mw", verdict: "kept",
    reason_es: "El único de los ocho con base real. La celda de Trinidad y Tobago era una estimación declarada y fue eliminada: Ember no publica serie de capacidad para ese país.",
    reason_en: "The only one of the eight with a real basis. The Trinidad and Tobago cell was a declared estimate and is gone: Ember publishes no capacity series for that country.",
    reason_pt: "O único dos oito com base real. A célula de Trinidad e Tobago era uma estimativa declarada e foi eliminada: a Ember não publica série de capacidade para esse país.",
    replaced_by: ["ember_renewables_capacity_gw", "irena_re_capacity_mw", "gppd_clean_firm_capacity_mw"],
  },
  {
    id: "cable_tbps", verdict: "retired",
    reason_es: "El nivel gratuito de TeleGeography NO TIENE campo de capacidad: los Tbps son su producto pago. Todo valor en circulación para estos países es inventado. Lo que existe son conteos de puntos de amarre, que nunca deben leerse como capacidad.",
    reason_en: "TeleGeography's free tier HAS NO capacity field: Tbps is their paid product. Every value in circulation for these countries is invented. What exists is landing-point counts, which must never be read as capacity.",
    reason_pt: "O nível gratuito da TeleGeography NÃO TEM campo de capacidade: os Tbps são seu produto pago. Todo valor em circulação para esses países é inventado. O que existe são contagens de pontos de amarração, que nunca devem ser lidas como capacidade.",
    replaced_by: [],
  },
  {
    id: "cloud_regions", verdict: "retired-pending-licence",
    reason_es: "Las tres fuentes probadas (AWS, Azure, GCP) son de solo cita: sus valores pueden referenciarse pero no hornearse. La tabla anterior además contaba regiones de Oracle, que ninguna de las tres cubre. El titular honesto no es el conteo: tres países alojan alguna región de hyperscaler en operación.",
    reason_en: "All three probed sources (AWS, Azure, GCP) are cite-only: their values may be referenced but not baked. The old table also counted Oracle regions, which none of the three covers. The honest headline is not the count: three countries host any operating hyperscaler region.",
    reason_pt: "As três fontes testadas (AWS, Azure, GCP) são somente para citação: seus valores podem ser referenciados, mas não assados. A tabela anterior ainda contava regiões da Oracle, que nenhuma das três cobre. A manchete honesta não é a contagem: três países hospedam alguma região de hyperscaler em operação.",
    replaced_by: [],
  },
] as const;

// ─── Types ──────────────────────────────────────────────────────────────────

type Status = "sourced" | "sourced-zero" | "no-source";

export interface FrontierIndicator {
  id: string;
  domain: DomainId;
  label_es: string;
  label_en: string;
  label_pt: string;
  unit: string;
  unit_en: string;
  unit_pt: string;
  /** null ⇔ status "no-source". A real zero from the source is `0`. */
  value: number | null;
  value_display: string | null;
  value_display_en: string | null;
  status: Status;
  as_of: string | null;
  /** "cited" for every value; null when there is no value to have provenance for. */
  provenance: "cited" | null;
  trend_12mo: "rising" | "flat" | "falling" | "unknown";
  source_key: string;
  source_name: string;
  source_url: string | null;
  citation_id: string | null;
}

interface FrontierSourceCard {
  key: string;
  name: string;
  license: string;
  deep_link: string | null;
  counts_es: string;
  counts_en: string;
  counts_pt: string;
}

interface DomainSummary extends DomainMeta {
  id: DomainId;
  indicators: number;
  sourced: number;
  sourced_zero: number;
  no_source: number;
}

interface CountryFrontier {
  schema_version: number;
  iso3: string;
  iso2: string;
  name_es: string;
  generated_at: string;
  summary: { indicators: number; sourced: number; sourced_zero: number; no_source: number };
  domains: DomainSummary[];
  indicators: FrontierIndicator[];
  sources: FrontierSourceCard[];
  citations: unknown[];
}

// ─── Reading the corpus ─────────────────────────────────────────────────────

interface CacheIndicator {
  id: string;
  label?: string;
  unit?: string;
  value?: number | null;
  citation_id?: string;
  source?: string;
  source_url?: string;
  vintage_year?: number;
  series?: { year: number; value: number }[];
}

interface LicenceRecord {
  key: string;
  name: string;
  domain: string;
  license: { kind: string; redistribute: boolean };
  deep_link?: string;
  docs_url?: string;
}

interface ResolvedSource {
  prefix: string;
  key: string;
  name: string;
  domain: DomainId;
  license: string;
  deep_link: string | null;
}

async function resolveSources(): Promise<ResolvedSource[]> {
  const records: LicenceRecord[] = JSON.parse(await fs.readFile(FRONTIER_SOURCES, "utf8"));
  const byKey = new Map(records.map((r) => [r.key, r]));
  const out: ResolvedSource[] = [];

  for (const p of PREFIX_SOURCES) {
    const rec = byKey.get(p.source_key);
    if (!rec) {
      // Only a pre-wave platform source is allowed to have no frontier record,
      // and only with both overrides stated — never guess a licence.
      if (!p.domain_override || !p.license_override) {
        throw new Error(
          `[frontier] prefix "${p.prefix}" names source ${p.source_key}, which is not in ` +
            `state/frontier-sources.json and carries no domain_override/license_override.`,
        );
      }
      out.push({
        prefix: p.prefix, key: p.source_key, name: p.source_key,
        domain: p.domain_override, license: p.license_override, deep_link: null,
      });
      continue;
    }
    // THE LICENCE GATE. A cite-only source may be referenced, never baked.
    if (rec.license.redistribute === false) {
      throw new Error(
        `[frontier] LICENCE GATE: prefix "${p.prefix}" resolves to ${rec.key}, which is ` +
          `redistribute:false (${rec.license.kind}). Cite-only sources may only ever be a ` +
          `citation reference — remove the prefix from PREFIX_SOURCES.`,
      );
    }
    const domain = p.domain_override ?? DOMAIN_FROM_RECORD[rec.domain];
    if (!domain) throw new Error(`[frontier] ${rec.key}: unknown record domain "${rec.domain}"`);
    out.push({
      prefix: p.prefix, key: rec.key, name: rec.name, domain,
      license: rec.license.kind, deep_link: rec.deep_link ?? rec.docs_url ?? null,
    });
  }
  // Longest prefix first, exactly as inferSourceKey resolves.
  return out.sort((a, b) => b.prefix.length - a.prefix.length);
}

/** `rising`/`falling`/`flat` from the series itself; `unknown` for a one-point snapshot. */
function trendOf(series: { year: number; value: number }[] | undefined): FrontierIndicator["trend_12mo"] {
  if (!series || series.length < 2) return "unknown";
  const last = series[series.length - 1];
  const prev = series[series.length - 2];
  if (prev.value === last.value) return "flat";
  if (prev.value === 0) return last.value > 0 ? "rising" : "falling";
  const change = (last.value - prev.value) / Math.abs(prev.value);
  if (change > 0.02) return "rising";
  if (change < -0.02) return "falling";
  return "flat";
}

function formatValue(value: number, unit: string, locale: string): string {
  const digits = Number.isInteger(value) ? 0 : Math.abs(value) >= 100 ? 1 : 2;
  const n = value.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return unit ? `${n} ${unit}` : n;
}

// ─── Bake ───────────────────────────────────────────────────────────────────

interface Observation {
  value: number;
  citation_id: string;
  source_url: string | null;
  as_of: string | null;
  trend: FrontierIndicator["trend_12mo"];
}

interface IndicatorMeta {
  id: string;
  domain: DomainId;
  source: ResolvedSource;
  /**
   * The source name AS THE CITATION SPELLS IT. `state/frontier-sources.json`
   * writes research prose ("Epoch AI — GPU Clusters / AI Supercomputers"); the
   * ingest already normalised the same name to house style for the citation
   * record. Reading it back from parameter-cache keeps the tile and the chip
   * identical and keeps em-dashes out of user-visible copy.
   */
  source_name: string;
  label_es: string;
  label_en: string;
  label_pt: string;
  unit: string;
  unit_en: string;
  unit_pt: string;
  /** iso3 (incl. "LATAM") → the observation actually present in parameter-cache. */
  byGeo: Map<string, Observation>;
}

async function main() {
  const sources = await resolveSources();
  const i18n: Record<string, { label_en?: string; label_pt?: string; unit_en?: string; unit_pt?: string }> =
    JSON.parse(await fs.readFile(path.join(__dirname, "metrics-i18n.json"), "utf8"));

  const matchPrefix = (citationId: string): ResolvedSource | null =>
    sources.find((s) => citationId.startsWith(s.prefix)) ?? null;

  const metas = new Map<string, IndicatorMeta>();
  const citations = new Map<string, any>();
  const geoLabels = new Map<string, string>();

  const files = (await fs.readdir(PCACHE)).filter((f) => f.endsWith(".json")).sort();
  if (!files.length) throw new Error(`[frontier] parameter-cache is empty at ${PCACHE}`);

  for (const f of files) {
    const env = JSON.parse(await fs.readFile(path.join(PCACHE, f), "utf8"));
    const iso: string = env.geography_iso;
    if (env.payload?.geography_label) geoLabels.set(iso, env.payload.geography_label);
    const cellCitations = new Map<string, any>(
      ((env.payload?.citations ?? []) as any[]).filter((c) => c?.id).map((c) => [c.id, c]),
    );

    for (const ind of (env.payload?.indicators ?? []) as CacheIndicator[]) {
      // Membership is the explicit roster, not "any id whose citation prefix
      // matches PREFIX_SOURCES" — otherwise a sibling lane's github-*/openalex-*
      // indicators silently join the frontier corpus.
      if (!FRONTIER_INDICATOR_IDS.has(ind.id)) continue;
      const cid = ind.citation_id;
      if (!cid) continue;
      const src = matchPrefix(cid);
      if (!src) continue;
      // A row with no numeric value is not an observation. It is never a zero.
      if (typeof ind.value !== "number" || !Number.isFinite(ind.value)) continue;

      let meta = metas.get(ind.id);
      if (!meta) {
        const t = i18n[ind.id] ?? {};
        meta = {
          id: ind.id,
          domain: src.domain,
          source: src,
          source_name: ind.source ?? src.name,
          label_es: ind.label ?? ind.id,
          label_en: t.label_en ?? ind.label ?? ind.id,
          label_pt: t.label_pt ?? ind.label ?? ind.id,
          unit: ind.unit ?? "",
          unit_en: t.unit_en ?? ind.unit ?? "",
          unit_pt: t.unit_pt ?? ind.unit ?? "",
          byGeo: new Map(),
        };
        metas.set(ind.id, meta);
      }

      const existing = meta.byGeo.get(iso);
      if (existing) {
        if (existing.value !== ind.value) {
          console.warn(
            `  [frontier] ${ind.id} · ${iso}: two parameter-cache cells disagree ` +
              `(${existing.value} vs ${ind.value}) — keeping the first`,
          );
        }
        // Still register the citation if this cell has it — an earlier pillar
        // cell may have written the observation without a local citation row.
        const rec = cellCitations.get(cid);
        if (rec && !citations.has(cid)) {
          const url = frontierDeepLink(cid, rec.url ?? null);
          citations.set(cid, url && url !== rec.url ? { ...rec, url } : rec);
        }
        continue;
      }

      const resolvedUrl = frontierDeepLink(cid, ind.source_url ?? null);
      meta.byGeo.set(iso, {
        value: ind.value,
        citation_id: cid,
        source_url: resolvedUrl,
        as_of: ind.vintage_year != null ? String(ind.vintage_year) : null,
        trend: trendOf(ind.series),
      });
      const rec = cellCitations.get(cid);
      if (rec && !citations.has(cid)) {
        const url = frontierDeepLink(cid, rec.url ?? null);
        citations.set(cid, url && url !== rec.url ? { ...rec, url } : rec);
      }
    }
  }

  // Backfill any observation whose pillar cell lacked a local citation row
  // from the global registry (same id, registry deep-link for url).
  const missingIds = new Set<string>();
  for (const meta of metas.values()) {
    for (const obs of meta.byGeo.values()) {
      if (!citations.has(obs.citation_id)) missingIds.add(obs.citation_id);
    }
  }
  if (missingIds.size) {
    const globalCites = JSON.parse(
      await fs.readFile(path.join(ROOT, "public", "data", "citations.json"), "utf8"),
    ) as Array<Record<string, unknown>>;
    const byId = new Map(globalCites.map((c) => [String(c.id), c]));
    for (const id of missingIds) {
      const rec = byId.get(id);
      if (!rec) continue;
      const url = frontierDeepLink(id, typeof rec.url === "string" ? rec.url : null);
      citations.set(id, url && url !== rec.url ? { ...rec, url } : rec);
    }
  }

  // Every observation must carry a citation record we can republish.
  for (const meta of metas.values()) {
    for (const [iso, obs] of meta.byGeo) {
      if (!citations.has(obs.citation_id)) {
        throw new Error(
          `[frontier] ${meta.id} · ${iso} cites ${obs.citation_id}, which has no record in the ` +
            `parameter-cache cell it came from. A value without a resolvable citation is not publishable.`,
        );
      }
    }
  }

  // The roster: domain order, then most-covered indicator first, then id.
  const roster = [...metas.values()].sort((a, b) => {
    const d = DOMAIN_ORDER.indexOf(a.domain) - DOMAIN_ORDER.indexOf(b.domain);
    if (d !== 0) return d;
    const cov = b.byGeo.size - a.byGeo.size;
    if (cov !== 0) return cov;
    return a.id.localeCompare(b.id);
  });

  const usedSourceKeys = new Set(roster.map((m) => m.source.key));
  const citedNames = new Map(roster.map((m) => [m.source.key, m.source_name]));
  const sourceCards: FrontierSourceCard[] = sources
    .filter((s) => usedSourceKeys.has(s.key))
    .map((s) => {
      const framing = SOURCE_FRAMING[s.key];
      if (!framing) {
        throw new Error(
          `[frontier] ${s.key} produces values but has no SOURCE_FRAMING entry. ` +
            `Every value must say what it actually counts (spec §7.5).`,
        );
      }
      return {
        key: s.key, name: citedNames.get(s.key) ?? s.name, license: s.license, deep_link: s.deep_link,
        counts_es: framing.es, counts_en: framing.en, counts_pt: framing.pt,
      };
    })
    .sort((a, b) => a.key.localeCompare(b.key));

  await fs.mkdir(OUT_DIR, { recursive: true });
  const generated_at = new Date().toISOString();

  const rowsFor = (iso: string): FrontierIndicator[] =>
    roster.map((m) => {
      const obs = m.byGeo.get(iso);
      const status: Status = !obs ? "no-source" : obs.value === 0 ? "sourced-zero" : "sourced";
      return {
        id: m.id,
        domain: m.domain,
        label_es: m.label_es,
        label_en: m.label_en,
        label_pt: m.label_pt,
        unit: m.unit,
        unit_en: m.unit_en,
        unit_pt: m.unit_pt,
        value: obs ? obs.value : null,
        value_display: obs ? formatValue(obs.value, m.unit, "es-AR") : null,
        value_display_en: obs ? formatValue(obs.value, m.unit_en, "en-US") : null,
        status,
        as_of: obs?.as_of ?? null,
        provenance: obs ? "cited" : null,
        trend_12mo: obs ? obs.trend : "unknown",
        source_key: m.source.key,
        source_name: m.source_name,
        source_url: obs?.source_url ?? null,
        citation_id: obs?.citation_id ?? null,
      };
    });

  const summarise = (rows: FrontierIndicator[]) => ({
    indicators: rows.length,
    sourced: rows.filter((r) => r.status === "sourced").length,
    sourced_zero: rows.filter((r) => r.status === "sourced-zero").length,
    no_source: rows.filter((r) => r.status === "no-source").length,
  });

  const domainsFor = (rows: FrontierIndicator[]): DomainSummary[] =>
    DOMAIN_ORDER.map((id) => {
      const inDomain = rows.filter((r) => r.domain === id);
      return { id, ...DOMAINS[id], ...summarise(inDomain) };
    });

  const ranking: {
    iso3: string; name_es: string;
    indicators: number; sourced: number; sourced_zero: number; no_source: number;
    by_domain: Record<string, number>;
  }[] = [];

  for (const iso3 of ISO3_COUNTRIES) {
    const rows = rowsFor(iso3);
    const used = new Set(rows.map((r) => r.citation_id).filter(Boolean) as string[]);
    const doc: CountryFrontier = {
      schema_version: SCHEMA_VERSION,
      iso3,
      iso2: ISO3_TO_ISO2[iso3],
      name_es: geoLabels.get(iso3) ?? iso3,
      generated_at,
      summary: summarise(rows),
      domains: domainsFor(rows),
      indicators: rows,
      sources: sourceCards,
      citations: [...used].sort().map((id) => citations.get(id)),
    };
    await fs.writeFile(path.join(OUT_DIR, `${iso3}.json`), JSON.stringify(doc, null, 2));

    const s = doc.summary;
    ranking.push({
      iso3, name_es: doc.name_es,
      indicators: s.indicators, sourced: s.sourced, sourced_zero: s.sourced_zero, no_source: s.no_source,
      by_domain: Object.fromEntries(doc.domains.map((d) => [d.id, d.sourced + d.sourced_zero])),
    });
  }

  // Regional roll-up: the LATAM parameter-cache aggregate, on the same roster.
  const regionalRows = rowsFor("LATAM");
  const regionalCites = new Set(regionalRows.map((r) => r.citation_id).filter(Boolean) as string[]);

  const idx = {
    schema_version: SCHEMA_VERSION,
    generated_at,
    countries: ranking.length,
    indicators_per_country: roster.length,
    /**
     * Coverage, NOT capability. The ranking below says how much of the frontier
     * corpus resolves to a fetched value for each country. A country high on the
     * list is well observed, which is not the same as well equipped — a large
     * share of the fetched values are zeros the source itself reports.
     */
    ranking_means_es: "Cobertura observada, no capacidad: cuántos indicadores de frontera devuelven un valor obtenido de la fuente para este país. Muchos de esos valores son ceros reales.",
    ranking_means_en: "Observed coverage, not capability: how many frontier indicators return a value fetched from the source for this country. Many of those values are real zeros.",
    ranking_means_pt: "Cobertura observada, não capacidade: quantos indicadores de fronteira devolvem um valor obtido da fonte para este país. Muitos desses valores são zeros reais.",
    domains: domainsFor(regionalRows).map((d) => {
      const inDomain = roster.filter((m) => m.domain === d.id);
      return {
        ...d,
        // Countries (of the 25) with at least one fetched value in this domain.
        countries_with_value: ISO3_COUNTRIES.filter((iso) => inDomain.some((m) => m.byGeo.has(iso))).length,
      };
    }),
    regional: {
      geography: "LATAM",
      summary: summarise(regionalRows),
      indicators: regionalRows,
      citations: [...regionalCites].sort().map((id) => citations.get(id)),
    },
    countries_by_sourced_values_desc: [...ranking].sort(
      (a, b) => b.sourced + b.sourced_zero - (a.sourced + a.sourced_zero) || a.iso3.localeCompare(b.iso3),
    ),
    sources: sourceCards,
    retired: RETIRED,
  };
  await fs.writeFile(path.join(OUT_DIR, "_index.json"), JSON.stringify(idx, null, 2));

  const totalSourced = ranking.reduce((a, r) => a + r.sourced + r.sourced_zero, 0);
  const totalZero = ranking.reduce((a, r) => a + r.sourced_zero, 0);
  console.log(
    `[frontier] wrote ${ranking.length} country files · ${roster.length} indicators each ` +
      `across ${new Set(roster.map((m) => m.domain)).size} domains → public/data/frontier-indicators/`,
  );
  console.log(
    `[frontier] ${totalSourced} cited values (${totalZero} of them a zero the source reports) · ` +
      `${ranking.length * roster.length - totalSourced} rows with no source · ` +
      `${citations.size} distinct citations · 0 synthesised`,
  );
  return { written: ranking.length, indicators: roster.length, values: totalSourced };
}

if (import.meta.main) {
  main().catch((e) => { console.error("[frontier] failed:", e); process.exit(1); });
}

export { main as bakeFrontierIndicators };
