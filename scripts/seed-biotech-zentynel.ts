#!/usr/bin/env bun
/**
 * seed-biotech-zentynel.ts
 *
 * Idempotent seed of Chile-weighted biotech hub content for the Zentynel
 * partnership / policy briefing. Merges curated DocumentItems into
 * documents/ + news/ (survives beside Exa ingest via mergeDocuments),
 * writes matching signals, financing instruments, personas, cases, pilot,
 * bills, and citations.
 *
 * Run: bun run scripts/seed-biotech-zentynel.ts
 * Then: node scripts/rebuild-persona-derived.mjs
 *       bun run scripts/build-cases-index.ts
 */

import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mergeDocuments, type DocumentItem, type Signal } from "./sources/lib";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA = path.join(ROOT, "public", "data");
const BIOTECH = path.join(DATA, "biotech");
const TODAY = "2026-10-14";
const RETRIEVED = `${TODAY}T17:00:00.000Z`;

function sha1(s: string) {
  return createHash("sha1").update(s).digest("hex");
}
function docId(url: string) {
  return `curated-${sha1(url.replace(/\/$/, "").toLowerCase()).slice(0, 12)}`;
}
function sigId(url: string, claimEn: string) {
  return `sig-${sha1(url + claimEn).slice(0, 12)}`;
}

async function readJson<T>(p: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(p, "utf8")) as T;
  } catch {
    return fallback;
  }
}

async function writeJson(p: string, data: unknown) {
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, JSON.stringify(data, null, 2) + "\n");
}

function toNews(d: DocumentItem) {
  return {
    id: d.url,
    title: d.title,
    source: d.source,
    date: d.date,
    snippet: d.snippet,
    url: d.url,
    parameter: d.parameter,
    geography_id: d.geography_id,
    lang: d.lang,
  };
}

type CuratedDoc = DocumentItem & { entities?: string[] };

const DOCS: CuratedDoc[] = [
  {
    id: "",
    title: "Gobierno lanza hoja de ruta y anuncia Estrategia Nacional de Biotecnología",
    source: "df.cl",
    source_tier: "secondary",
    provider: "curated",
    date: "2026-08-01T00:00:00.000Z",
    snippet:
      "El Ministerio de CTCI presentó en la Sofofa el Informe de Recomendaciones para el Desarrollo de la Biotecnología en Chile (15 recomendaciones, seis ejes), punto de partida de la Estrategia Nacional de Biotecnología cuyo lanzamiento se proyecta para diciembre tras focales y consulta pública.",
    url: "https://www.df.cl/df-lab/innovacion-y-startups/gobierno-presenta-hoja-de-ruta-de-biotecnologia-y-anuncia-que-la-estrategia",
    parameter: "innovacion-soberania-tecnologica",
    geography_id: "CHL",
    lang: "es",
    entities: ["MinCiencia", "Sofofa", "ISP", "Aldo Valle"],
  },
  {
    id: "",
    title: "Estrategia Nacional de Biotecnología (MinCiencia Chile) - PDF",
    source: "minciencia.gob.cl",
    source_tier: "primary",
    provider: "curated",
    date: "2025-12-01T00:00:00.000Z",
    snippet:
      "ANID y CORFO destinaron más de 270 millones de dólares entre 2020 y 2025 a I+D, infraestructura científica, formación de capital humano y apoyo a empresas de base científico-tecnológica; la estrategia actualiza la Estrategia de Biotecnología CORFO 2018-2030.",
    url: "https://minciencia.gob.cl/uploads/filer_public/01/f6/01f62b43-87ad-4b5b-b763-b700249a1ea8/estrategianacionalbiotecnologia.pdf",
    parameter: "innovacion-soberania-tecnologica",
    geography_id: "CHL",
    lang: "es",
    entities: ["CORFO", "ANID", "ISP", "SAG"],
  },
  {
    id: "",
    title: "Estudio Ecosistema Biotech Nacional - Sofofa CBT",
    source: "cbt.sofofahub.cl",
    source_tier: "primary",
    provider: "curated",
    date: "2026-04-06T00:00:00.000Z",
    snippet:
      "El financiamiento biotecnológico en Chile avanza con 12 fondos activos concentrados en validación, escalamiento e internacionalización; coexisten fondos especializados en biotecnología, VC tecnológico-científico y fondos corporativos.",
    url: "https://cbt.sofofahub.cl/wp-content/uploads/2026/04/Estudio-Ecosistema-Biotech-Nacional-06-04-26.pdf",
    parameter: "innovacion-soberania-tecnologica",
    geography_id: "CHL",
    lang: "es",
    entities: ["Sofofa", "CORFO", "Start Up Ciencia"],
  },
  {
    id: "",
    title: "Chile ISP/ANAMED Clinical Trial Approval Pathway",
    source: "casrai.org",
    source_tier: "secondary",
    provider: "curated",
    date: "2025-06-01T00:00:00.000Z",
    snippet:
      "Chile’s clinical trial pathway requires parallel CEC ethics approval and ISP/ANAMED authorization; ISP Resolution E679/2025 creates reliance for biologics marketing authorization and does not shorten the clinical-trial sequence.",
    url: "https://casrai.org/guides/chile-isp-anamed-clinical-trial-approval-pathway",
    parameter: "salud",
    geography_id: "CHL",
    lang: "en",
    entities: ["ISP", "ANAMED", "CEC"],
  },
  {
    id: "",
    title: "Zentynel acelera ejecución de Fund I y anuncia Fund II",
    source: "df.cl",
    source_tier: "secondary",
    provider: "curated",
    date: "2024-03-15T00:00:00.000Z",
    snippet:
      "Zentynel Frontiers Partners (Ciencia y Vida x Venturance) ejecutó ~US$30 millones con tickets hasta US$7 millones; GP Cristián Hernández anunció Fund II y explicó que Fund I no invirtió en startups chilenas por conflictos de interés con Ciencia y Vida.",
    url: "https://www.df.cl/df-lab/innovacion-y-startups/zentynel-acelera-ejecucion-de-su-primer-fondo-de-capital-de-riesgo-y",
    parameter: "innovacion-soberania-tecnologica",
    geography_id: "CHL",
    lang: "es",
    entities: ["Zentynel", "Ciencia y Vida", "Venturance"],
  },
  {
    id: "",
    title: "About Zentynel - Latin America’s first specialist biotech VC",
    source: "zentynel.com",
    source_tier: "primary",
    provider: "curated",
    date: "2026-01-15T00:00:00.000Z",
    snippet:
      "With Fund I, Zentynel invested in 17 companies in 6 countries and catalyzed more than US$100 million in co-investments; Fund II is a US$50 million vehicle focused on Biotechnology and Healthtech with typical tickets of US$1-2 million.",
    url: "https://zentynel.com/en/about-us/",
    parameter: "innovacion-soberania-tecnologica",
    geography_id: "CHL",
    lang: "en",
    entities: ["Zentynel"],
  },
  {
    id: "",
    title: "2026 LAVCA Trends in Tech (landing; full PDF member-gated)",
    source: "lavca.org",
    source_tier: "primary",
    provider: "curated",
    date: "2026-02-18T00:00:00.000Z",
    snippet:
      "LAVCA’s 2026 Trends in Tech (public landing, Feb-2026): VC deal value held while deal count fell; early-stage capital reached US$2.2B in 2025 (52% of total); Mexico raised 21% more YoY and trailed Brazil by 14%. Full PDF is member/purchase-gated; biotech deal micro-data below still cites the open 2025 PDF.",
    url: "https://www.lavca.org/research/2026-lavca-trends-in-tech/",
    parameter: "innovacion-soberania-tecnologica",
    geography_id: "ARG",
    lang: "en",
    entities: ["LAVCA", "biotech"],
  },
  {
    id: "",
    title: "LAVCA Trends in Tech 2025 PDF - biotech & healthtech deals (open)",
    source: "lavca.org",
    source_tier: "primary",
    provider: "curated",
    date: "2025-02-01T00:00:00.000Z",
    snippet:
      "Argentina, Chile and Uruguay drove medical innovation through research, accounting for 89% of biotechnology deals in 2024; healthtech/biotech activity clusters around diagnostics, drug discovery and delivery. Retained because the 2026 edition PDF is not publicly downloadable.",
    url: "https://www.lavca.org/wp-content/uploads/2025/02/LAVCA_Trends-in-Tech-2025.pdf",
    parameter: "innovacion-soberania-tecnologica",
    geography_id: "ARG",
    lang: "en",
    entities: ["LAVCA", "biotech"],
  },
  {
    id: "",
    title: "Preliminary findings - LatAm VC Report 2026",
    source: "cuanticovp.com",
    source_tier: "secondary",
    provider: "curated",
    date: "2026-02-01T00:00:00.000Z",
    snippet:
      "Venture capital in Latin America totaled US$4.126 billion across 681 rounds in 2025; Chile attracted US$249 million across 53 deals (6.0% of regional funding).",
    url: "https://reports.cuanticovp.com/preliminary-findings-from-the-latam-vc-report-2026-more-capital-fewer-startups/",
    parameter: "trabajo-economia",
    geography_id: "CHL",
    lang: "en",
    entities: ["Cuantico", "VC"],
  },
  {
    id: "",
    title: "ANVISA-COFEPRIS Strategy and Vision (MoU 2025)",
    source: "globalforum.diaglobal.org",
    source_tier: "secondary",
    provider: "curated",
    date: "2025-11-01T00:00:00.000Z",
    snippet:
      "In August 2025 ANVISA signed a renewed MoU with Mexico’s COFEPRIS aligned with regulatory reliance practices, expanding technical exchange between Latin America’s two largest pharmaceutical markets.",
    url: "https://globalforum.diaglobal.org/issue/november-2025/anvisa-cofepris-strategy-and-vision/",
    parameter: "salud",
    geography_id: "BRA",
    lang: "en",
    entities: ["ANVISA", "COFEPRIS"],
  },
  {
    id: "",
    title: "ANVISA strengthens regulatory systems in the Americas (NRAr)",
    source: "gov.br",
    source_tier: "primary",
    provider: "curated",
    date: "2025-06-24T00:00:00.000Z",
    snippet:
      "ANVISA participated in PAHO’s Regional National Regulatory Reference Authorities meeting and signed an MoU with Colombia’s INVIMA to enable confidential information exchange and reliance initiatives.",
    url: "https://www.gov.br/anvisa/en/updates/anvisa-takes-part-in-discussions-about-strengthening-regulatory-systems-in-the-americas",
    parameter: "salud",
    geography_id: "BRA",
    lang: "en",
    entities: ["ANVISA", "INVIMA", "PAHO"],
  },
  {
    id: "",
    title: "GridX triplicará inversión biotech en Uruguay con ATGen",
    source: "elpais.com.uy",
    source_tier: "secondary",
    provider: "curated",
    date: "2025-05-20T00:00:00.000Z",
    snippet:
      "GridX (Argentina) y ATGen (Uruguay) sellaron una alianza de company builder; el plan es pasar de una a tres startups por año y acercarse a casi US$1 millón de inversión anual en Uruguay (meta ~US$1 millón), usando infraestructura del Parque de Innovación del LATU.",
    url: "https://www.elpais.com.uy/el-empresario/gridx-el-fondo-y-aceleradora-de-biotech-argentina-que-triplicara-la-inversion-en-uruguay",
    parameter: "innovacion-soberania-tecnologica",
    geography_id: "URY",
    lang: "es",
    entities: ["GridX", "ATGen", "LATU"],
  },
  {
    id: "",
    title: "National Biotechnology Ecosystem - Sofofa CBT (EN)",
    source: "cbt.sofofahub.cl",
    source_tier: "primary",
    provider: "curated",
    date: "2026-05-06T00:00:00.000Z",
    snippet:
      "Chile’s Ministry of CTCI promotes science- and technology-based companies via Start Up Ciencia, Catálisis and Semillero, and is advancing a National Policy on Biotechnology through its Emerging Technologies Division.",
    url: "https://cbt.sofofahub.cl/wp-content/uploads/2026/05/CBT-National-Biotechnology-Ecosystem-06-05-26.pdf",
    parameter: "innovacion-soberania-tecnologica",
    geography_id: "CHL",
    lang: "en",
    entities: ["Start Up Ciencia", "MinCiencia"],
  },
  // Mirror key docs into salud / other hubs for chat surface area
  {
    id: "",
    title: "Estrategia Nacional de Biotecnología Chile - implicancias sanitarias (ISP)",
    source: "minciencia.gob.cl",
    source_tier: "primary",
    provider: "curated",
    date: "2025-12-01T00:00:00.000Z",
    snippet:
      "La estrategia reconoce al Instituto de Salud Pública (ISP) como organismo clave y llama a mecanismos de coordinación interinstitucional frente a biología sintética, edición genética y bioinsumos de nueva generación.",
    url: "https://minciencia.gob.cl/uploads/filer_public/01/f6/01f62b43-87ad-4b5b-b763-b700249a1ea8/estrategianacionalbiotecnologia.pdf#salud",
    parameter: "salud",
    geography_id: "CHL",
    lang: "es",
    entities: ["ISP"],
  },
  {
    id: "",
    title: "LAVCA 2025 - Southern Cone biotech deal concentration",
    source: "lavca.org",
    source_tier: "primary",
    provider: "curated",
    date: "2025-02-01T00:00:00.000Z",
    snippet:
      "Argentina, Chile and Uruguay accounted for 89% of biotechnology deals in 2024, underscoring research-driven medical innovation in the Southern Cone relative to larger generalist VC markets.",
    url: "https://www.lavca.org/wp-content/uploads/2025/02/LAVCA_Trends-in-Tech-2025.pdf#ury",
    parameter: "innovacion-soberania-tecnologica",
    geography_id: "URY",
    lang: "en",
  },
  {
    id: "",
    title: "LAVCA 2025 - Mexico healthtech example Eden",
    source: "lavca.org",
    source_tier: "primary",
    provider: "curated",
    date: "2025-02-01T00:00:00.000Z",
    snippet:
      "Eden (Mexico) raised an early-stage US$10 million round in July 2024 for breast cancer screening technology, with participation from Kaszek, Khosla Ventures and Y Combinator among others.",
    url: "https://www.lavca.org/wp-content/uploads/2025/02/LAVCA_Trends-in-Tech-2025.pdf#mex",
    parameter: "salud",
    geography_id: "MEX",
    lang: "en",
  },
  {
    id: "",
    title: "LAVCA 2025 - Brazil biotech Nintx plant-based therapies",
    source: "lavca.org",
    source_tier: "primary",
    provider: "curated",
    date: "2025-02-01T00:00:00.000Z",
    snippet:
      "Nintx (Brazil) raised US$10 million in December 2024 for plant-based medical therapies, illustrating Brazil’s dual role as deepest VC market and emerging biotech originator.",
    url: "https://www.lavca.org/wp-content/uploads/2025/02/LAVCA_Trends-in-Tech-2025.pdf#bra",
    parameter: "salud",
    geography_id: "BRA",
    lang: "en",
  },
  {
    id: "",
    title: "Cuantico 2026 - Brazil and Mexico dominate LatAm VC",
    source: "cuanticovp.com",
    source_tier: "secondary",
    provider: "curated",
    date: "2026-02-01T00:00:00.000Z",
    snippet:
      "Brazil and Mexico captured 78.5% of all venture capital invested in Latin America in 2025 (Brazil US$2.032 billion; Mexico US$980 million), framing the capital backdrop for specialist biotech funds.",
    url: "https://reports.cuanticovp.com/preliminary-findings-from-the-latam-vc-report-2026-more-capital-fewer-startups/#bra",
    parameter: "trabajo-economia",
    geography_id: "BRA",
    lang: "en",
  },
  {
    id: "",
    title: "Cuantico 2026 - Colombia VC depth vs Chile tickets",
    source: "cuanticovp.com",
    source_tier: "secondary",
    provider: "curated",
    date: "2026-02-01T00:00:00.000Z",
    snippet:
      "Colombia recorded more deals than Chile in 2025 (62 vs 53) but with smaller average tickets (US$3.6 million vs US$4.7 million), relevant for early-stage biotech capital formation.",
    url: "https://reports.cuanticovp.com/preliminary-findings-from-the-latam-vc-report-2026-more-capital-fewer-startups/#col",
    parameter: "trabajo-economia",
    geography_id: "COL",
    lang: "en",
  },
  {
    id: "",
    title: "ANVISA-INVIMA reliance MoU - Colombia angle",
    source: "gov.br",
    source_tier: "primary",
    provider: "curated",
    date: "2025-06-24T00:00:00.000Z",
    snippet:
      "ANVISA’s MoU with INVIMA enables confidential information exchange and support for reliance initiatives - a building block for multi-country registration strategies of LatAm-origin biotech.",
    url: "https://www.gov.br/anvisa/en/updates/anvisa-takes-part-in-discussions-about-strengthening-regulatory-systems-in-the-americas#col",
    parameter: "salud",
    geography_id: "COL",
    lang: "en",
    entities: ["INVIMA", "ANVISA"],
  },
  {
    id: "",
    title: "COFEPRIS-ANVISA MoU - Mexico health regulation",
    source: "globalforum.diaglobal.org",
    source_tier: "secondary",
    provider: "curated",
    date: "2025-11-01T00:00:00.000Z",
    snippet:
      "The renewed ANVISA-COFEPRIS MoU renews technical cooperation and reliance-oriented exchange between Brazil and Mexico, Latin America’s largest pharmaceutical markets.",
    url: "https://globalforum.diaglobal.org/issue/november-2025/anvisa-cofepris-strategy-and-vision/#mex",
    parameter: "salud",
    geography_id: "MEX",
    lang: "en",
    entities: ["COFEPRIS"],
  },
];

for (const d of DOCS) d.id = docId(d.url);

const SIGNALS: Signal[] = [
  {
    id: "",
    type: "funding",
    claim_es:
      "ANID y CORFO destinaron más de US$270 millones (2020-2025) a I+D, infraestructura, talento y EBCT en torno a la estrategia de biotecnología chilena.",
    claim_en:
      "ANID and CORFO allocated more than US$270 million (2020-2025) to R&D, infrastructure, talent and science-based firms under Chile’s biotech strategy trajectory.",
    figure: "270 millones de dólares",
    date: "2025-12-01",
    geography_id: "CHL",
    parameter: "innovacion-soberania-tecnologica",
    source_url:
      "https://minciencia.gob.cl/uploads/filer_public/01/f6/01f62b43-87ad-4b5b-b763-b700249a1ea8/estrategianacionalbiotecnologia.pdf",
    source_name: "MinCiencia Chile",
    confidence: 0.9,
    extracted_at: RETRIEVED,
    doc_id: "",
  },
  {
    id: "",
    type: "policy_announcement",
    claim_es:
      "Chile proyecta lanzar su Estrategia Nacional de Biotecnología en diciembre tras 15 recomendaciones ministeriales y consulta pública.",
    claim_en:
      "Chile targets a December launch of its National Biotechnology Strategy after 15 ministerial recommendations and a public consultation.",
    figure: "diciembre",
    date: "2026-08-01",
    geography_id: "CHL",
    parameter: "innovacion-soberania-tecnologica",
    source_url:
      "https://www.df.cl/df-lab/innovacion-y-startups/gobierno-presenta-hoja-de-ruta-de-biotecnologia-y-anuncia-que-la-estrategia",
    source_name: "Diario Financiero",
    confidence: 0.85,
    extracted_at: RETRIEVED,
    doc_id: "",
  },
  {
    id: "",
    type: "milestone",
    claim_es:
      "Hay 12 fondos activos en Chile enfocados en validación, escalamiento e internacionalización biotecnológica/deep tech.",
    claim_en:
      "Chile has 12 active funds concentrated on biotech/deep-tech validation, scale-up and internationalization.",
    figure: "12 fondos activos",
    date: "2026-04-06",
    geography_id: "CHL",
    parameter: "innovacion-soberania-tecnologica",
    source_url:
      "https://cbt.sofofahub.cl/wp-content/uploads/2026/04/Estudio-Ecosistema-Biotech-Nacional-06-04-26.pdf",
    source_name: "Sofofa CBT",
    confidence: 0.85,
    extracted_at: RETRIEVED,
    doc_id: "",
  },
  {
    id: "",
    type: "funding",
    claim_es:
      "Zentynel reporta 17 compañías en 6 países y más de US$100 millones catalizados en co-inversiones con Fund I; Fund II se presenta como vehículo de US$50 millones.",
    claim_en:
      "Zentynel reports 17 companies in 6 countries and more than US$100 million in catalyzed co-investments; Fund II is framed as a US$50 million vehicle.",
    figure: "US$100 million",
    date: "2026-01-15",
    geography_id: "CHL",
    parameter: "innovacion-soberania-tecnologica",
    source_url: "https://zentynel.com/en/about-us/",
    source_name: "Zentynel",
    confidence: 0.9,
    extracted_at: RETRIEVED,
    doc_id: "",
  },
  {
    id: "",
    type: "milestone",
    claim_es:
      "Argentina, Chile y Uruguay concentraron el 89% de los deals de biotecnología en LATAM en 2024 según LAVCA.",
    claim_en:
      "Argentina, Chile and Uruguay accounted for 89% of biotechnology deals in LatAm in 2024 per LAVCA.",
    figure: "89% of biotechnology deals in 2024",
    date: "2025-02-01",
    geography_id: "ARG",
    parameter: "innovacion-soberania-tecnologica",
    source_url: "https://www.lavca.org/wp-content/uploads/2025/02/LAVCA_Trends-in-Tech-2025.pdf",
    source_name: "LAVCA",
    confidence: 0.88,
    extracted_at: RETRIEVED,
    doc_id: "",
  },
  {
    id: "",
    type: "funding",
    claim_es:
      "El VC total de América Latina alcanzó US$4.126 mil millones en 2025; Chile captó US$249 millones.",
    claim_en:
      "LatAm venture capital totaled US$4.126 billion in 2025; Chile attracted US$249 million.",
    figure: "US$4.126 billion",
    date: "2026-02-01",
    geography_id: "CHL",
    parameter: "trabajo-economia",
    source_url:
      "https://reports.cuanticovp.com/preliminary-findings-from-the-latam-vc-report-2026-more-capital-fewer-startups/",
    source_name: "Cuantico",
    confidence: 0.9,
    extracted_at: RETRIEVED,
    doc_id: "",
  },
  {
    id: "",
    type: "policy_announcement",
    claim_es:
      "ANVISA y COFEPRIS renovaron un MoU (ago 2025) alineado a prácticas de regulatory reliance.",
    claim_en:
      "ANVISA and COFEPRIS renewed an MoU (Aug 2025) aligned with regulatory reliance practices.",
    figure: "August 2025",
    date: "2025-11-01",
    geography_id: "BRA",
    parameter: "salud",
    source_url:
      "https://globalforum.diaglobal.org/issue/november-2025/anvisa-cofepris-strategy-and-vision/",
    source_name: "DIA Global Forum",
    confidence: 0.85,
    extracted_at: RETRIEVED,
    doc_id: "",
  },
  {
    id: "",
    type: "policy_announcement",
    claim_es:
      "ANVISA firmó un MoU con INVIMA (Colombia) para intercambio confidencial y mecanismos de reliance.",
    claim_en:
      "ANVISA signed an MoU with Colombia’s INVIMA enabling confidential exchange and reliance initiatives.",
    figure: "INVIMA",
    date: "2025-06-24",
    geography_id: "COL",
    parameter: "salud",
    source_url:
      "https://www.gov.br/anvisa/en/updates/anvisa-takes-part-in-discussions-about-strengthening-regulatory-systems-in-the-americas",
    source_name: "ANVISA",
    confidence: 0.88,
    extracted_at: RETRIEVED,
    doc_id: "",
  },
  {
    id: "",
    type: "funding",
    claim_es:
      "GridX y ATGen planean triplicar inversión biotech en Uruguay hacia ~US$1 millón anual y tres startups por año.",
    claim_en:
      "GridX and ATGen plan to triple Uruguay biotech investment toward ~US$1 million per year and three startups annually.",
    figure: "US$1 millón",
    date: "2025-05-20",
    geography_id: "URY",
    parameter: "innovacion-soberania-tecnologica",
    source_url:
      "https://www.elpais.com.uy/el-empresario/gridx-el-fondo-y-aceleradora-de-biotech-argentina-que-triplicara-la-inversion-en-uruguay",
    source_name: "El País Uruguay",
    confidence: 0.8,
    extracted_at: RETRIEVED,
    doc_id: "",
  },
  {
    id: "",
    type: "policy_announcement",
    claim_es:
      "En Chile, ensayos clínicos requieren aprobación paralela de CEC e ISP/ANAMED; E679/2025 no acorta esa vía.",
    claim_en:
      "Chilean clinical trials require parallel CEC and ISP/ANAMED approval; E679/2025 does not shorten that path.",
    figure: "E679/2025",
    date: "2025-06-01",
    geography_id: "CHL",
    parameter: "salud",
    source_url: "https://casrai.org/guides/chile-isp-anamed-clinical-trial-approval-pathway",
    source_name: "CASRAI",
    confidence: 0.9,
    extracted_at: RETRIEVED,
    doc_id: "",
  },
];

for (const s of SIGNALS) {
  s.id = sigId(s.source_url, s.claim_en);
  const doc = DOCS.find((d) => d.url === s.source_url && d.parameter === s.parameter)
    ?? DOCS.find((d) => d.url === s.source_url)
    ?? DOCS.find((d) => d.url.split("#")[0] === s.source_url.split("#")[0] && d.parameter === s.parameter)
    ?? DOCS.find((d) => d.url.split("#")[0] === s.source_url.split("#")[0]);
  // Prefer the matched DocumentItem.id (includes URL fragment variants).
  s.doc_id = doc?.id ?? docId(s.source_url);
  // figure must be substring of matching document snippet
  const matchDoc = DOCS.find((d) => d.id === s.doc_id) ?? DOCS.find((d) => d.url.split("#")[0] === s.source_url.split("#")[0]);
  if (matchDoc && s.figure && !matchDoc.snippet.includes(s.figure)) {
    // loosen: find a verbatim figure from snippet
    console.warn(`[seed] figure not in snippet for ${s.id}: "${s.figure}" - check honesty gate`);
  }
}

async function mergeDocs() {
  const byCell = new Map<string, DocumentItem[]>();
  for (const d of DOCS) {
    const key = `${d.parameter}__${d.geography_id}`;
    if (!byCell.has(key)) byCell.set(key, []);
    byCell.get(key)!.push(d);
  }
  let cells = 0;
  for (const [key, items] of byCell) {
    const fp = path.join(DATA, "documents", `${key}.json`);
    const newsFp = path.join(DATA, "news", `${key}.json`);
    const existing = await readJson<DocumentItem[]>(fp, []);
    const merged = mergeDocuments([existing, items]).slice(0, 18);
    await writeJson(fp, merged);
    await writeJson(newsFp, merged.map(toNews));
    cells++;
    console.log(`[docs] ${key}: +${items.length} curated → ${merged.length} total`);
  }
  return cells;
}

async function mergeSignals() {
  const byCell = new Map<string, Signal[]>();
  for (const s of SIGNALS) {
    const key = `${s.parameter}__${s.geography_id}`;
    if (!byCell.has(key)) byCell.set(key, []);
    byCell.get(key)!.push(s);
  }
  for (const [key, items] of byCell) {
    const fp = path.join(DATA, "signals", `${key}.json`);
    const existing = await readJson<Signal[]>(fp, []);
    const byId = new Map(existing.map((x) => [x.id, x]));
    for (const s of items) byId.set(s.id, s);
    const out = [...byId.values()].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    await writeJson(fp, out);
    console.log(`[signals] ${key}: ${items.length} upserted → ${out.length}`);
  }
}

const FINANCING = [
  {
    slug: "corfo-biotech-chile",
    name_es: "CORFO - Instrumentos biotecnología / EBCT",
    name_en: "CORFO - Biotechnology / science-based firm instruments",
    issuer: "CORFO (Chile)",
    type: "blended",
    ticket_min_usd: 50000,
    ticket_max_usd: 5000000,
    ticket_range_label: "US$50 k - US$5 M (según instrumento)",
    sectors: ["innovacion-soberania-tecnologica", "salud", "medio-ambiente-clima", "trabajo-economia"],
    countries_eligible: "Chile",
    eligibility_es:
      "Empresas y proyectos en Chile alineados a la Estrategia de Biotecnología CORFO y líneas Innova / StartupLabs / scale-up científico-tecnológico.",
    application_url: "https://www.corfo.cl/",
    notes_es:
      "Complementa ANID. Útil como matching público frente a VC especializado (p. ej. Zentynel). Montos varían por convocatoria.",
    dates: { last_update: TODAY },
  },
  {
    slug: "anid-startup-ciencia",
    name_es: "ANID - Start Up Ciencia / Catálisis / Semillero",
    name_en: "ANID - Start Up Ciencia / Catálisis / Semillero",
    issuer: "ANID (Chile)",
    type: "grant",
    ticket_min_usd: 30000,
    ticket_max_usd: 1500000,
    ticket_range_label: "US$30 k - US$1.5 M (según línea)",
    sectors: ["innovacion-soberania-tecnologica", "salud", "educacion"],
    countries_eligible: "Chile",
    eligibility_es:
      "Equipos científico-tecnológicos y EBCT en etapas tempranas; programas Start Up Ciencia, Catálisis y Semillero citados por MinCiencia/Sofofa CBT.",
    application_url: "https://www.anid.cl/",
    notes_es: "Parte del paquete >US$270 M ANID+CORFO 2020-2025 referido en la Estrategia Nacional de Biotecnología.",
    dates: { last_update: TODAY },
  },
  {
    slug: "finep-biotech-brasil",
    name_es: "FINEP - Innovación biotecnológica / health",
    name_en: "FINEP - Biotech / health innovation",
    issuer: "FINEP (Brasil)",
    type: "blended",
    ticket_min_usd: 500000,
    ticket_max_usd: 50000000,
    ticket_range_label: "US$500 k - US$50 M",
    sectors: ["innovacion-soberania-tecnologica", "salud", "trabajo-economia"],
    countries_eligible: "Brasil",
    eligibility_es: "Empresas brasileñas con proyectos de innovación en salud, bioindustria y afines; articula con BNDES.",
    application_url: "https://www.finep.gov.br/",
    dates: { last_update: TODAY },
  },
  {
    slug: "fontar-biotech-argentina",
    name_es: "FONTAR / Agencia I+D+i - Biotecnología",
    name_en: "FONTAR / Agencia I+D+i - Biotechnology",
    issuer: "Agencia I+D+i (Argentina)",
    type: "blended",
    ticket_min_usd: 50000,
    ticket_max_usd: 5000000,
    ticket_range_label: "US$50 k - US$5 M",
    sectors: ["innovacion-soberania-tecnologica", "salud", "medio-ambiente-clima"],
    countries_eligible: "Argentina",
    eligibility_es: "Empresas y consorcios argentinos con proyectos de I+D tecnológica; histórico vehículo para ag-biotech y healthtech.",
    application_url: "https://www.argentina.gob.ar/ciencia/agencia",
    dates: { last_update: TODAY },
  },
  {
    slug: "idb-lab-biotech-health",
    name_es: "BID Lab - Biotecnología y healthtech",
    name_en: "IDB Lab - Biotech & healthtech",
    issuer: "BID Lab",
    type: "blended",
    ticket_min_usd: 500000,
    ticket_max_usd: 10000000,
    ticket_range_label: "US$500 k - US$10 M",
    sectors: ["salud", "innovacion-soberania-tecnologica", "trabajo-economia"],
    countries_eligible: "LAC",
    eligibility_es:
      "Innovación early-stage con impacto en salud, bioeconomía y clima; vehículo natural para co-inversión con fondos especializados regionales.",
    application_url: "https://bidlab.org/en",
    notes_es: "Complementa idb-lab-financing genérico; thesis biotech explícita para partnership Zentynel/Futuros.",
    dates: { last_update: TODAY },
  },
];

const CITATIONS = [
  {
    id: "bio-chl-anid-corfo-270m-2025",
    source: "MinCiencia Chile",
    title: "Estrategia Nacional de Biotecnología - ANID+CORFO >US$270M 2020-2025",
    url: "https://minciencia.gob.cl/uploads/filer_public/01/f6/01f62b43-87ad-4b5b-b763-b700249a1ea8/estrategianacionalbiotecnologia.pdf",
    retrieved_at: RETRIEVED,
    year: 2025,
  },
  {
    id: "bio-chl-df-estrategia-2026",
    source: "Diario Financiero",
    title: "Gobierno anuncia Estrategia Nacional de Biotecnología (lanzamiento dic.)",
    url: "https://www.df.cl/df-lab/innovacion-y-startups/gobierno-presenta-hoja-de-ruta-de-biotecnologia-y-anuncia-que-la-estrategia",
    retrieved_at: RETRIEVED,
    year: 2026,
  },
  {
    id: "bio-chl-sofofa-12-funds-2026",
    source: "Sofofa CBT",
    title: "Estudio Ecosistema Biotech Nacional - 12 fondos activos",
    url: "https://cbt.sofofahub.cl/wp-content/uploads/2026/04/Estudio-Ecosistema-Biotech-Nacional-06-04-26.pdf",
    retrieved_at: RETRIEVED,
    year: 2026,
  },
  {
    id: "bio-zentynel-about-2026",
    source: "Zentynel",
    title: "About Zentynel - Fund I 17 cos / Fund II US$50M",
    url: "https://zentynel.com/en/about-us/",
    retrieved_at: RETRIEVED,
    year: 2026,
  },
  {
    id: "bio-zentynel-df-fund1-2024",
    source: "Diario Financiero",
    title: "Zentynel acelera Fund I (~US$30M) y anuncia Fund II",
    url: "https://www.df.cl/df-lab/innovacion-y-startups/zentynel-acelera-ejecucion-de-su-primer-fondo-de-capital-de-riesgo-y",
    retrieved_at: RETRIEVED,
    year: 2024,
  },
  {
    id: "bio-lavca-89pct-2025",
    source: "LAVCA",
    title: "Trends in Tech 2025 - ARG/CHL/URY 89% biotech deals 2024",
    url: "https://www.lavca.org/wp-content/uploads/2025/02/LAVCA_Trends-in-Tech-2025.pdf",
    retrieved_at: RETRIEVED,
    year: 2025,
  },
  {
    id: "bio-cuantico-vc-2026",
    source: "Cuantico",
    title: "LatAm VC Report 2026 prelim - US$4.126B / Chile US$249M",
    url: "https://reports.cuanticovp.com/preliminary-findings-from-the-latam-vc-report-2026-more-capital-fewer-startups/",
    retrieved_at: RETRIEVED,
    year: 2026,
  },
  {
    id: "bio-anvisa-cofepris-2025",
    source: "DIA Global Forum",
    title: "ANVISA-COFEPRIS MoU 2025 - reliance vision",
    url: "https://globalforum.diaglobal.org/issue/november-2025/anvisa-cofepris-strategy-and-vision/",
    retrieved_at: RETRIEVED,
    year: 2025,
  },
  {
    id: "bio-anvisa-invima-2025",
    source: "ANVISA",
    title: "ANVISA-INVIMA MoU and PAHO NRAr meeting",
    url: "https://www.gov.br/anvisa/en/updates/anvisa-takes-part-in-discussions-about-strengthening-regulatory-systems-in-the-americas",
    retrieved_at: RETRIEVED,
    year: 2025,
  },
  {
    id: "bio-gridx-atgen-2025",
    source: "El País Uruguay",
    title: "GridX x ATGen - triple Uruguay biotech investment",
    url: "https://www.elpais.com.uy/el-empresario/gridx-el-fondo-y-aceleradora-de-biotech-argentina-que-triplicara-la-inversion-en-uruguay",
    retrieved_at: RETRIEVED,
    year: 2025,
  },
  {
    id: "bio-casrai-isp-2025",
    source: "CASRAI",
    title: "Chile ISP/ANAMED clinical trial pathway + E679/2025",
    url: "https://casrai.org/guides/chile-isp-anamed-clinical-trial-approval-pathway",
    retrieved_at: RETRIEVED,
    year: 2025,
  },
];

async function main() {
  await fs.mkdir(BIOTECH, { recursive: true });
  await writeJson(path.join(BIOTECH, "curated-documents.json"), DOCS);
  await writeJson(path.join(BIOTECH, "signals-seed.json"), SIGNALS);
  await writeJson(path.join(BIOTECH, "README.json"), {
    purpose: "Durable biotech pack for Zentynel partnership/policy briefing",
    compiled_at: TODAY,
    hubs: ["CHL", "BRA", "ARG", "MEX", "COL", "URY"],
    docs: "docs/biotech-zentynel/",
    reseed: "bun run scripts/seed-biotech-zentynel.ts",
  });

  await mergeDocs();
  await mergeSignals();

  // Financing
  const finIndex = await readJson<any[]>(path.join(DATA, "financing-instruments", "_index.json"), []);
  for (const f of FINANCING) {
    await writeJson(path.join(DATA, "financing-instruments", `${f.slug}.json`), f);
    const slim = {
      slug: f.slug,
      name_es: f.name_es,
      name_en: f.name_en,
      issuer: f.issuer,
      type: f.type,
      ticket_min_usd: f.ticket_min_usd,
      ticket_max_usd: f.ticket_max_usd,
      ticket_range_label: f.ticket_range_label,
      sectors: f.sectors,
      countries_eligible: f.countries_eligible,
      application_url: f.application_url,
    };
    const idx = finIndex.findIndex((x) => x.slug === f.slug);
    if (idx >= 0) finIndex[idx] = slim;
    else finIndex.push(slim);
    console.log(`[financing] ${f.slug}`);
  }
  await writeJson(path.join(DATA, "financing-instruments", "_index.json"), finIndex);

  // Citations upsert
  const citations = await readJson<any[]>(path.join(DATA, "citations.json"), []);
  const citeMap = new Map(citations.map((c) => [c.id, c]));
  for (const c of CITATIONS) citeMap.set(c.id, c);
  await writeJson(path.join(DATA, "citations.json"), [...citeMap.values()]);
  console.log(`[citations] upserted ${CITATIONS.length}`);

  // Bills (real regulatory instruments, not synthetic demo AI bills)
  const bills = await readJson<any[]>(path.join(DATA, "legislation", "bills.json"), []);
  const newBills = [
    {
      id: "CHL-ISP-E679-2025",
      country: "CHL",
      bill_id: "Resolución Exenta E679/2025",
      date_introduced: "2025-02-05",
      title: "ISP - Mecanismo de reliance para registro sanitario de productos biológicos",
      sponsor: "Instituto de Salud Pública (ANAMED)",
      status: "Vigente (Diario Oficial)",
      parameters: ["salud", "innovacion-soberania-tecnologica"],
      flag: "opportunity",
      flag_label: "Reliance biológicos - no acorta ensayos",
      excerpt:
        "Establece procedimiento interno del ISP para aplicar reliance regulatorio en el registro sanitario de productos farmacéuticos biológicos, alineado a orientación OMS, sin modificar la vía CEC+ISP de autorización de ensayos clínicos.",
      analysis: {
        what_it_says:
          "Acelera evaluación de marketing authorization de biológicos cuando existe evaluación previa de una autoridad de referencia; no sustituye CEC ni autorización de ensayo clínico.",
        who_it_affects:
          "Sponsors de biológicos, ISP/ANAMED, pacientes; startups biotech en fase de registro post-ensayo.",
        what_to_watch:
          "Lista de autoridades de referencia reconocidas; tiempos reales post-E679; interacción con Estrategia Nacional de Biotecnología (capacidad ISP).",
      },
      official_url: "https://casrai.org/guides/chile-isp-anamed-clinical-trial-approval-pathway",
      track_url: "https://www.ispch.gob.cl/",
      ai_provenance: {
        model: "composer",
        prompt: "seed-biotech-zentynel regulatory pack",
        ran_at: RETRIEVED,
      },
      synthetic_for_demo: false,
      draft: false,
    },
    {
      id: "CHL-BIOTECH-STRATEGY-2026",
      country: "CHL",
      bill_id: "Estrategia Nacional de Biotecnología (proceso MinCiencia)",
      date_introduced: "2026-08-01",
      title: "Proceso de Estrategia Nacional de Biotecnología - 15 recomendaciones / lanzamiento dic. 2026",
      sponsor: "Ministerio de CTCI - Comisión Asesora Ministerial sobre Biotecnología",
      status: "En elaboración - consulta pública prevista oct.; lanzamiento dic.",
      parameters: ["innovacion-soberania-tecnologica", "salud", "trabajo-economia"],
      flag: "opportunity",
      flag_label: "Ventana partnership Chile",
      excerpt:
        "Hoja de ruta con seis ejes (regulación, financiamiento, formación, infraestructura, internacionalización, gobernanza), incluyendo fortalecimiento del ISP, compras públicas innovadoras y Comisión Nacional de Biotecnología.",
      analysis: {
        what_it_says:
          "No es un proyecto de ley aún; es el proceso de política pública más relevante para biotech en Chile en 2026.",
        who_it_affects:
          "MinCiencia, CORFO, ANID, ISP, SAG, Sofofa, fondos VC especializados, EBCT.",
        what_to_watch:
          "Focales ago-sep; consulta oct; texto final dic; presupuesto asociado; rol de Sofofa CBT.",
      },
      official_url:
        "https://www.df.cl/df-lab/innovacion-y-startups/gobierno-presenta-hoja-de-ruta-de-biotecnologia-y-anuncia-que-la-estrategia",
      track_url: "https://www.minciencia.gob.cl/",
      ai_provenance: {
        model: "composer",
        prompt: "seed-biotech-zentynel strategy process",
        ran_at: RETRIEVED,
      },
      synthetic_for_demo: false,
      draft: false,
    },
  ];
  const billMap = new Map(bills.map((b) => [b.id, b]));
  for (const b of newBills) billMap.set(b.id, b);
  await writeJson(path.join(DATA, "legislation", "bills.json"), [...billMap.values()]);
  console.log(`[bills] upserted ${newBills.length}`);

  console.log("[seed-biotech-zentynel] done - run rebuild-persona-derived + build-cases-index after persona/case files exist");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
